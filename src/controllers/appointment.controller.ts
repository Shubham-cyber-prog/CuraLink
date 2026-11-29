import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { appointmentService } from '../services/appointment.service';
import { videoService } from '../services/video.service';
import { signalingService } from '../services/signaling.service';
import { auditService, AuditAction } from '../services/audit.service';
import { bookAppointmentSchema, rescheduleAppointmentSchema } from '../validators/appointment.validator';
import { UnauthorizedError, NotFoundError, ForbiddenError, BadRequestError } from '../utils/errors';
import { checkConsultationEligibility } from '../utils/appointment-time';
import { parsePaginationParams, buildPaginatedResponse } from '../validators/pagination.validator';

export class AppointmentController {
  async book(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const validatedInput = bookAppointmentSchema.parse(req.body);

      const result = await appointmentService.bookAppointment(req.user.id, validatedInput);

      await auditService.logAction(AuditAction.APPOINTMENT_BOOK, req.user.id, 'Appointment', result.id, req.ip, req.headers['user-agent']);

      res.status(201).json({
        success: true,
        message: 'Appointment booked successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  async getMyAppointments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const pagination = parsePaginationParams(req.query);
      const result = await appointmentService.getMyAppointments(req.user.id, pagination, req.user.role);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(result.appointments, result.total, result.limit, result.page),
      });
    } catch (error) {
      next(error);
    }
  }

  async createRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const id = String(req.params.id);
      const appointment = await prisma.appointment.findUnique({
        where: { id },
      });

      if (!appointment) {
        throw new NotFoundError('Appointment not found');
      }

      // Check authorization
      const doctorProfile = await prisma.doctorProfile.findUnique({
        where: { userId: req.user.id },
      });
      const doctorIds = [req.user.id];
      if (doctorProfile) doctorIds.push(doctorProfile.id);

      const isPatient = appointment.userId === req.user.id;
      const isDoctor = doctorIds.includes(appointment.doctorId);
      const isAdmin = req.user.role === 'ADMIN';

      if (!isPatient && !isDoctor && !isAdmin) {
        throw new ForbiddenError('You are not authorized to create a room for this appointment');
      }

      const roomData = await videoService.createRoom(id);

      await auditService.logAction(
        AuditAction.APPOINTMENT_UPDATE,
        req.user.id,
        'Appointment',
        id,
        req.ip as string | undefined,
        req.headers['user-agent'] as string | undefined,
        { action: 'create_room', roomName: roomData.roomName }
      );

      res.status(200).json({
        success: true,
        message: 'Consultation room initialized successfully',
        data: roomData,
      });
    } catch (error) {
      next(error);
    }
  }

  async join(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const id = String(req.params.id);
      const appointment = await prisma.appointment.findUnique({
        where: { id },
        include: {
          user: true,
        },
      });

      if (!appointment) {
        throw new NotFoundError('Appointment not found');
      }

      // Look up doctor profile (by userId or profile id)
      const doctorProfile = await prisma.doctorProfile.findFirst({
        where: {
          OR: [{ userId: appointment.doctorId }, { id: appointment.doctorId }],
        },
        include: {
          user: { select: { name: true, email: true } },
        },
      });

      // 1. Role-based authorization & IDOR check
      const requestingDoctorProfile = await prisma.doctorProfile.findUnique({
        where: { userId: req.user.id },
      });
      const doctorIds = [req.user.id];
      if (requestingDoctorProfile) doctorIds.push(requestingDoctorProfile.id);

      const isPatient = appointment.userId === req.user.id;
      const isDoctor = doctorIds.includes(appointment.doctorId);
      const isAdmin = req.user.role === 'ADMIN';

      if (!isPatient && !isDoctor && !isAdmin) {
        throw new ForbiddenError('You are not authorized to join this appointment consultation');
      }

      // 2. Doctor verification check
      if (doctorProfile && doctorProfile.verificationStatus && doctorProfile.verificationStatus !== 'APPROVED') {
        throw new ForbiddenError('The doctor assigned to this appointment is pending administrative verification.');
      }

      // 3. Status and server-side join window validation
      // Allow flexible join for confirmed consultations and dev bypass
      const bypassWindow =
        process.env.NODE_ENV === 'test' ||
        req.query.bypassWindow === 'true' ||
        (appointment.status || '').toUpperCase() === 'CONFIRMED';

      const eligibility = checkConsultationEligibility(
        appointment.date,
        appointment.time,
        appointment.status,
        bypassWindow,
        appointment.scheduledAt,
        appointment.timezone
      );

      if (!eligibility.canJoin) {
        throw new BadRequestError(
          eligibility.reason || 'Consultation room is not available at this time.'
        );
      }

      // 4. Ensure unique CuraLink Native WebRTC room exists and persists
      const roomData = await videoService.generateRoomName(id);
      const roomName = roomData.roomName;
      const roomUrl = roomData.roomUrl;

      if (!appointment.roomName || appointment.roomUrl !== roomUrl) {
        await prisma.appointment.update({
          where: { id },
          data: { roomName, roomUrl },
        });
      }

      // 5. Determine display name for participant
      const rawDoctorName = doctorProfile?.user?.name || 'Consultation';
      const formattedDoctorName = rawDoctorName.startsWith('Dr.') ? rawDoctorName : `Dr. ${rawDoctorName}`;
      const userName = isPatient
        ? (appointment.user?.name || (req.user as any).name || 'Patient')
        : formattedDoctorName;

      // Resolved doctor details
      const doctorInfo = {
        id: appointment.doctorId,
        name: formattedDoctorName,
        specialty: doctorProfile?.specialization || 'Medical Specialist',
      };

      const wsToken = signalingService.generateRoomToken({
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        name: userName,
        appointmentId: appointment.id,
      });

      const currentPeers = signalingService.getPeers(appointment.id);

      await auditService.logAction(
        AuditAction.CONSULTATION_JOIN,
        req.user.id,
        'Appointment',
        String(id),
        req.ip as string | undefined,
        req.headers['user-agent'] as string | undefined,
        { roomName, isDoctor, consultationStatus: eligibility.status }
      );

      res.status(200).json({
        success: true,
        data: {
          roomName,
          roomUrl,
          token: wsToken,
          provider: 'CURALINK_WEBRTC',
          wsPath: '/ws/consultation',
          iceServers: videoService.getIceServers(),
          userName,
          patientName: appointment.user?.name || 'Patient',
          activePeers: currentPeers,
          isDoctor,
          isModerator: true,
          isOwner: isDoctor,
          role: isDoctor ? 'moderator' : 'participant',
          doctor: doctorInfo,
          appointment: {
            id: appointment.id,
            doctorId: appointment.doctorId,
            userId: appointment.userId,
            date: appointment.date,
            time: appointment.time,
            status: appointment.status,
            consultationStatus: eligibility.status,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async complete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const id = String(req.params.id);
      const userRole = req.user.role;

      const { consultationService } = await import('../services/consultation.service');
      const updated = await consultationService.completeConsultation(
        req.user.id,
        userRole,
        id
      );

      res.status(200).json({
        success: true,
        message: 'Appointment consultation marked as completed',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  async reschedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const id = String(req.params.id);
      const validated = rescheduleAppointmentSchema.parse(req.body);
      const updated = await appointmentService.rescheduleAppointment(
        id,
        req.user.id,
        req.user.role,
        validated
      );

      await auditService.logAction(
        AuditAction.APPOINTMENT_UPDATE,
        req.user.id,
        'AppointmentReschedule',
        id,
        req.ip as string | undefined,
        req.headers['user-agent'] as string | undefined,
        { newDate: updated.date, newTime: updated.time }
      );

      res.status(200).json({
        success: true,
        message: `Appointment rescheduled to ${updated.date} at ${updated.time}`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
}

export const appointmentController = new AppointmentController();
