import prisma from '../lib/prisma';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { invalidateDoctorsCache } from '../lib/cache/doctors.cache';
import {
  zonedTimeToUtc,
  utcToZonedFormatted,
  DEFAULT_APP_TIMEZONE,
  isValidIanaTimezone,
} from '../utils/timezone';
import { doctorScheduleService } from './doctor-schedule.service';

export interface CreateAppointmentInput {
  doctorId: string;
  type?: 'VIDEO' | 'IN_PERSON';
  mode?: 'VIDEO' | 'IN_PERSON';
  date?: string;
  time?: string;
  scheduledAt?: string; // ISO 8601 UTC timestamp
  timezone?: string;
  durationMinutes?: number;
  note?: string;
}

export interface RescheduleAppointmentInput {
  date: string;
  time: string;
  timezone?: string;
  reason?: string;
}

export class AppointmentService {
  async bookAppointment(userId: string, input: CreateAppointmentInput) {
    const { doctorId } = input;

    // Prevent doctor booking themselves
    if (userId === doctorId) {
      throw new BadRequestError('Doctors cannot book an appointment with themselves.');
    }

    // Resolve Timezone, ScheduledAt, EndTime, and legacy Date/Time strings
    const appointmentTimezone =
      input.timezone && isValidIanaTimezone(input.timezone)
        ? input.timezone
        : DEFAULT_APP_TIMEZONE;

    const duration = input.durationMinutes || 30;

    let startUtc: Date;
    let endUtc: Date;
    let legacyDate: string;
    let legacyTime: string;

    if (input.scheduledAt) {
      startUtc = new Date(input.scheduledAt);
      if (isNaN(startUtc.getTime())) {
        throw new BadRequestError('Invalid scheduledAt timestamp format. Expected ISO 8601 UTC.');
      }
      endUtc = new Date(startUtc.getTime() + duration * 60 * 1000);
      const formatted = utcToZonedFormatted(startUtc, appointmentTimezone);
      legacyDate = formatted.date;
      legacyTime = formatted.time;
    } else if (input.date && input.time) {
      const parsedUtc = zonedTimeToUtc(input.date, input.time, appointmentTimezone);
      if (!parsedUtc) {
        throw new BadRequestError(
          `Invalid date (${input.date}) or time (${input.time}) for timezone ${appointmentTimezone}.`
        );
      }
      startUtc = parsedUtc;
      endUtc = new Date(startUtc.getTime() + duration * 60 * 1000);
      legacyDate = input.date;
      legacyTime = input.time;
    } else {
      throw new BadRequestError('Either scheduledAt (ISO UTC) or both date and time must be provided.');
    }

    // Check for past booking (pure UTC timestamp comparison)
    if (startUtc.getTime() < Date.now()) {
      throw new BadRequestError('Cannot book an appointment for a past date or time.');
    }

    // Verify doctor exists and is verified
    const doctorProfile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorId }, { id: doctorId }],
      },
    });

    if (!doctorProfile) {
      throw new BadRequestError('Doctor not found.');
    }

    if (doctorProfile.verificationStatus !== 'APPROVED') {
      throw new BadRequestError('This doctor is pending administrative verification and cannot accept bookings.');
    }

    const resolvedDoctorId = doctorProfile.userId;

    if (userId === resolvedDoctorId) {
      throw new BadRequestError('Doctors cannot book an appointment with themselves.');
    }

    // Enforce doctor's vacation mode, blocked dates, and explicitly customized schedule slots
    if (doctorProfile.bio && typeof doctorScheduleService.parseScheduleConfig === 'function') {
      const scheduleConfig = doctorScheduleService.parseScheduleConfig(doctorProfile.bio);
      if (scheduleConfig.vacationMode) {
        throw new BadRequestError('This doctor is currently in vacation mode and is not accepting new appointments.');
      }
      if (Array.isArray(scheduleConfig.blockedDates) && scheduleConfig.blockedDates.includes(legacyDate)) {
        throw new BadRequestError(`The selected date (${legacyDate}) is marked unavailable by the doctor.`);
      }
      if (!input.scheduledAt && doctorProfile.bio.includes('CURALINK_SCHEDULE_CONFIG')) {
        const configuredSlots = doctorScheduleService.generateConfiguredSlotsForDate(scheduleConfig, legacyDate);
        const matchesSlot = configuredSlots.some(
          (slot) => slot.toLowerCase() === legacyTime.toLowerCase()
        );
        if (!matchesSlot) {
          throw new BadRequestError('Selected time slot is outside the doctor\'s configured clinic hours.');
        }
      }
    }

    // Atomic transaction with PostgreSQL advisory lock for serialized doctor booking
    const appointment = await prisma.$transaction(async (tx) => {
      // 1. Concurrency control: Acquire transaction-level advisory lock on the doctor
      try {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('doctor_booking_' || ${resolvedDoctorId}::text))`;
      } catch {
        // Fallback for environments / unit test mocks without raw advisory locks
      }

      // 2. Prevent appointment flooding: max 3 active appointments per patient per day
      const MAX_DAILY_BOOKINGS = 3;
      const dailyBookingCount = await tx.appointment.count({
        where: {
          userId,
          date: legacyDate,
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
      });

      if (dailyBookingCount >= MAX_DAILY_BOOKINGS) {
        throw new BadRequestError(`You can book a maximum of ${MAX_DAILY_BOOKINGS} appointments per day. Please select a different date.`);
      }

      // 3. Mathematical interval overlap check: scheduledAt < requestedEnd AND endTime > requestedStart
      const doctorConflict = await tx.appointment.findFirst({
        where: {
          doctorId: resolvedDoctorId,
          status: { not: 'CANCELLED' },
          OR: [
            {
              scheduledAt: { lt: endUtc },
              endTime: { gt: startUtc },
            },
            {
              date: legacyDate,
              time: legacyTime,
            },
          ],
        },
      });

      if (doctorConflict && doctorConflict.status !== 'COMPLETED') {
        // If the conflict is the SAME patient's own in-progress PENDING booking for this doctor & slot, reuse it
        if (doctorConflict.userId === userId && doctorConflict.status === 'PENDING') {
          return doctorConflict;
        }

        // If it's a stale abandoned PENDING booking by someone else (> 15 mins), auto-cancel it
        const PENDING_TIMEOUT_MS = 15 * 60 * 1000;
        const isStalePending =
          doctorConflict.status === 'PENDING' &&
          doctorConflict.createdAt &&
          Date.now() - new Date(doctorConflict.createdAt).getTime() > PENDING_TIMEOUT_MS;

        if (isStalePending) {
          try {
            await tx.appointment.update({
              where: { id: doctorConflict.id },
              data: { status: 'CANCELLED' },
            });
          } catch {
            // Safe fallback
          }
        } else {
          throw new BadRequestError('This time slot is already booked with this doctor. Please select another slot.');
        }
      }

      // 4. Check if the user already has an overlapping appointment at this time
      const userConflict = await tx.appointment.findFirst({
        where: {
          userId,
          status: { not: 'CANCELLED' },
          OR: [
            {
              scheduledAt: { lt: endUtc },
              endTime: { gt: startUtc },
            },
            {
              date: legacyDate,
              time: legacyTime,
            },
          ],
        },
        include: {
          doctor: {
            include: {
              user: { select: { name: true } },
            },
          },
        },
      });

      if (userConflict && userConflict.status !== 'COMPLETED') {
        // If it's the patient's own PENDING booking with this doctor for this slot, return it seamlessly
        if (userConflict.doctorId === resolvedDoctorId && userConflict.status === 'PENDING') {
          return userConflict;
        }

        // If it's a stale abandoned PENDING booking (> 15 mins), auto-cancel it
        const PENDING_TIMEOUT_MS = 15 * 60 * 1000;
        const isStalePending =
          userConflict.status === 'PENDING' &&
          userConflict.createdAt &&
          Date.now() - new Date(userConflict.createdAt).getTime() > PENDING_TIMEOUT_MS;

        if (isStalePending) {
          try {
            await tx.appointment.update({
              where: { id: userConflict.id },
              data: { status: 'CANCELLED' },
            });
          } catch {
            // Safe fallback
          }
        } else {
          const docName = userConflict.doctor?.user?.name ? ` with Dr. ${userConflict.doctor.user.name}` : '';
          throw new BadRequestError(`You already have an appointment scheduled at this time${docName}. Please select another slot.`);
        }
      }

      // 5. Create appointment with UTC source of truth + backward-compatible string fields
      const isOfflineInPerson = input.type === 'IN_PERSON' || input.mode === 'IN_PERSON';
      const created = await tx.appointment.create({
        data: {
          userId,
          doctorId: resolvedDoctorId,
          date: legacyDate,
          time: legacyTime,
          scheduledAt: startUtc,
          endTime: endUtc,
          durationMinutes: duration,
          timezone: appointmentTimezone,
          status: 'PENDING',
          roomName: isOfflineInPerson ? `IN_PERSON:OPD-${Math.floor(1000 + Math.random() * 9000)}` : null,
        },
      });

      return created;
    });

    invalidateDoctorsCache();

    // Persist patient pre-visit intake symptom note into appointment thread safely (if provided)
    const trimmedNote = typeof input.note === 'string' ? input.note.trim() : '';
    if (trimmedNote.length > 0) {
      try {
        const messageRepo = (prisma as any).message;
        if (messageRepo && typeof messageRepo.create === 'function') {
          const existingIntake =
            typeof messageRepo.findFirst === 'function'
              ? await messageRepo.findFirst({
                  where: {
                    appointmentId: appointment.id,
                    content: { startsWith: '[Pre-Visit Symptom Note]:' },
                  },
                  select: { id: true },
                })
              : null;

          if (!existingIntake) {
            await messageRepo.create({
              data: {
                appointmentId: appointment.id,
                senderId: userId,
                receiverId: resolvedDoctorId,
                content: `[Pre-Visit Symptom Note]: ${trimmedNote.slice(0, 600)}`,
              },
            });
          }
        }
      } catch (err) {
        console.warn('[AppointmentService] Could not persist pre-visit symptom note:', err);
      }
    }

    // Asynchronously dispatch booking confirmation emails to patient and doctor
    try {
      const { emailService } = await import('./email/email.service');
      emailService.sendAppointmentBookedEmails(appointment.id).catch((err) => {
        console.error('[AppointmentService] Failed to dispatch booking emails:', err?.message || err);
      });
    } catch (err) {
      console.error('[AppointmentService] Error importing email service:', err);
    }

    return appointment;
  }

  /**
   * Reschedule an active PENDING or CONFIRMED appointment to a new live open doctor slot
   * without losing paid payment status or consultation room access.
   */
  async rescheduleAppointment(
    appointmentId: string,
    actorUserId: string,
    actorRole: string,
    input: RescheduleAppointmentInput
  ) {
    const existing = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        doctor: {
          select: { id: true, userId: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Appointment not found.');
    }

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: actorUserId },
      select: { id: true, userId: true },
    });
    const actorDoctorIds = [actorUserId];
    if (doctorProfile) actorDoctorIds.push(doctorProfile.id);

    const isPatientOwner = existing.userId === actorUserId;
    const isDoctorOwner =
      actorDoctorIds.includes(existing.doctorId) ||
      Boolean(existing.doctor && (existing.doctor.userId === actorUserId || existing.doctor.id === doctorProfile?.id));
    const isAdmin = String(actorRole).toUpperCase() === 'ADMIN';

    if (!isPatientOwner && !isDoctorOwner && !isAdmin) {
      throw new ForbiddenError('You are not authorized to reschedule this appointment.');
    }

    const currentStatus = (existing.status || 'PENDING').toUpperCase();
    if (currentStatus === 'CANCELLED' || currentStatus === 'COMPLETED') {
      throw new BadRequestError(`Cannot reschedule a ${currentStatus.toLowerCase()} appointment.`);
    }

    if (existing.date === input.date && existing.time.toLowerCase() === input.time.toLowerCase()) {
      throw new BadRequestError('Please choose a different date or time slot to reschedule.');
    }

    const resolvedDoctorUserId = existing.doctor?.userId || existing.doctorId;
    const appointmentTimezone =
      input.timezone && isValidIanaTimezone(input.timezone)
        ? input.timezone
        : existing.timezone || DEFAULT_APP_TIMEZONE;
    const duration = existing.durationMinutes || 30;

    const startUtc = zonedTimeToUtc(input.date, input.time, appointmentTimezone);
    if (!startUtc) {
      throw new BadRequestError(`Invalid date (${input.date}) or time (${input.time}) for ${appointmentTimezone}.`);
    }
    if (startUtc.getTime() < Date.now() + 5 * 60 * 1000) {
      throw new BadRequestError('Please pick a future consultation time at least 5 minutes from now.');
    }
    const endUtc = new Date(startUtc.getTime() + duration * 60 * 1000);

    // Check against doctor's configured shifts, vacation mode & blocked dates
    const availability = await doctorScheduleService.getAvailableSlotsForDate(
      resolvedDoctorUserId,
      input.date,
      appointmentTimezone
    );
    if (availability.vacationMode) {
      throw new BadRequestError('This doctor is currently in Vacation Mode and not accepting reschedules.');
    }
    if (availability.isBlockedOrClosed) {
      throw new BadRequestError('No clinic hours are open on the selected date. Please pick another date.');
    }
    if (
      availability.allSlots.length > 0 &&
      !availability.availableSlots.some((s) => s.toLowerCase() === input.time.toLowerCase())
    ) {
      throw new BadRequestError('Selected time slot is no longer available with this doctor.');
    }

    const oldDate = existing.date;
    const oldTime = existing.time;

    const updated = await prisma.$transaction(async (tx) => {
      try {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('doctor_booking_' || ${resolvedDoctorUserId}::text))`;
      } catch {
        // Fallback when raw advisory locks unavailable
      }

      const doctorConflict = await tx.appointment.findFirst({
        where: {
          id: { not: appointmentId },
          doctorId: resolvedDoctorUserId,
          status: { in: ['PENDING', 'CONFIRMED'] },
          OR: [
            { scheduledAt: { lt: endUtc }, endTime: { gt: startUtc } },
            { date: input.date, time: input.time },
          ],
        },
      });
      if (doctorConflict) {
        throw new BadRequestError('This new time slot is already booked with this doctor. Please select another slot.');
      }

      const patientConflict = await tx.appointment.findFirst({
        where: {
          id: { not: appointmentId },
          userId: existing.userId,
          status: { in: ['PENDING', 'CONFIRMED'] },
          OR: [
            { scheduledAt: { lt: endUtc }, endTime: { gt: startUtc } },
            { date: input.date, time: input.time },
          ],
        },
      });
      if (patientConflict) {
        throw new BadRequestError('You already have another active appointment scheduled at this time.');
      }

      return tx.appointment.update({
        where: { id: appointmentId },
        data: {
          date: input.date,
          time: input.time,
          scheduledAt: startUtc,
          endTime: endUtc,
          timezone: appointmentTimezone,
        },
      });
    });

    invalidateDoctorsCache();

    // Send real email notification & optionally record reason note in chat
    try {
      const { emailService } = await import('./email/email.service');
      emailService.sendAppointmentRescheduledEmail(appointmentId, oldDate, oldTime).catch((err) => {
        console.error('[AppointmentService] Failed to dispatch reschedule email:', err?.message || err);
      });
    } catch (err) {
      console.error('[AppointmentService] Error importing email service for reschedule:', err);
    }

    return updated;
  }

  async getMyAppointments(
    userId: string,
    options?: { limit?: number; page?: number; cursor?: string; skip?: number },
    role?: string
  ) {
    const limit = options?.limit ?? 20;
    const page = options?.page ?? 1;
    const cursor = options?.cursor;
    const skip = cursor ? 0 : (options?.skip ?? (page - 1) * limit);

    const whereClause =
      role === 'PATIENT'
        ? { userId }
        : { OR: [{ userId }, { doctorId: userId }] };

    const [total, appointments] = await Promise.all([
      prisma.appointment.count({ where: whereClause }),
      prisma.appointment.findMany({
        where: whereClause,
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
          doctor: {
            include: {
              user: {
                select: { id: true, name: true, email: true, avatarUrl: true },
              },
            },
          },
          payment: {
            select: { status: true, amount: true },
          },
          prescription: true,
          review: true,
        },
        orderBy: [
          { scheduledAt: 'asc' },
          { date: 'asc' },
          { time: 'asc' },
        ],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
        take: limit + 1,
      }),
    ]);
    const mapped = appointments.map((apt) => ({
      ...apt,
      type: apt.roomName?.startsWith('IN_PERSON') ? 'IN_PERSON' : 'VIDEO',
      opdToken: apt.roomName?.startsWith('IN_PERSON:') ? apt.roomName.replace('IN_PERSON:', '') : undefined,
      doctor: apt.doctor
        ? {
          id: apt.doctor.userId,
          profileId: apt.doctor.id,
          name: apt.doctor.user?.name || 'Dr. Medical Specialist',
          specialty: apt.doctor.specialization,
          specialization: apt.doctor.specialization,
          experienceYears: apt.doctor.experienceYears,
          consultationFee: apt.doctor.consultationFee,
          medicalLicenseNumber: apt.doctor.medicalLicenseNumber,
          city: apt.doctor.city,
          photoUrl: apt.doctor.user?.avatarUrl || null,
        }
        : null,
      patient: apt.user
        ? {
          id: apt.user.id,
          name: apt.user.name,
          email: apt.user.email,
        }
        : null,
    }));

    return {
      appointments: mapped,
      total,
      limit,
      page,
    };
  }
}

export const appointmentService = new AppointmentService();
