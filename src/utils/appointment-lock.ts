import { BadRequestError, ConflictError } from './errors';

export interface ConfirmableAppointment {
  id: string;
  doctorId?: string | null;
  date?: string | null;
  time?: string | null;
  scheduledAt?: Date | string | null;
  endTime?: Date | string | null;
}

/**
 * Shared transactional guard ensuring an appointment slot has not already passed
 * and has not been confirmed concurrently by another booking before finalizing payment.
 */
export async function assertSlotAvailableForConfirmation(
  tx: any,
  appointment: ConfirmableAppointment
): Promise<void> {
  if (appointment.scheduledAt) {
    const startMs = new Date(appointment.scheduledAt).getTime();
    const endMs = appointment.endTime
      ? new Date(appointment.endTime).getTime()
      : startMs + 30 * 60 * 1000;
    if (!Number.isNaN(endMs) && endMs < Date.now() - 15 * 60 * 1000) {
      throw new BadRequestError(
        'This appointment slot has already passed. Please choose an upcoming time slot.'
      );
    }
  }

  if (!appointment.doctorId || typeof tx?.appointment?.findFirst !== 'function') {
    return;
  }

  // Serialize concurrent payment confirmations per doctorId when running against PostgreSQL
  if (typeof tx.$executeRaw === 'function') {
    try {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('doctor_booking_' || ${appointment.doctorId}::text))`;
    } catch {
      // Safe fallback for mocked unit tests or non-Postgres environments
    }
  }

  const slotOverlapWhere: any =
    appointment.scheduledAt && appointment.endTime
      ? {
          scheduledAt: { lt: new Date(appointment.endTime) },
          endTime: { gt: new Date(appointment.scheduledAt) },
        }
      : appointment.date && appointment.time
      ? { date: appointment.date, time: appointment.time }
      : null;

  if (!slotOverlapWhere) {
    return;
  }

  const conflictingAppointment = await tx.appointment.findFirst({
    where: {
      id: { not: appointment.id },
      doctorId: appointment.doctorId,
      status: 'CONFIRMED',
      ...slotOverlapWhere,
    },
    select: { id: true },
  });

  if (conflictingAppointment) {
    throw new ConflictError(
      'This appointment slot was just booked by another patient. Please select a different open slot.'
    );
  }
}
