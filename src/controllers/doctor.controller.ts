import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { doctorVerificationService } from '../services/doctor-verification.service';
import { doctorScheduleService } from '../services/doctor-schedule.service';
import { submitVerificationSchema, updateVerificationStatusSchema, updateDoctorProfileSchema } from '../validators/doctor.validator';
import { auditService, AuditAction } from '../services/audit.service';
import {
  DEFAULT_APP_TIMEZONE,
  isValidIanaTimezone,
} from '../utils/timezone';

export class DoctorController {
  async submitVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedInput = submitVerificationSchema.parse(req.body);
      const userId = req.user!.id;

      const profile = await doctorVerificationService.submitVerification(userId, validatedInput);

      await auditService.logAction(
        AuditAction.CREATE,
        userId,
        'DoctorVerificationSubmit',
        profile.id,
        req.ip,
        req.headers['user-agent']
      );

      res.status(200).json({
        success: true,
        message: 'Medical license verification submitted. Pending admin review.',
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  }

  async setVerificationStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doctorId = String(req.params.doctorId);
      const { status } = updateVerificationStatusSchema.parse(req.body);
      const adminId = req.user!.id;

      const profile = await doctorVerificationService.setVerificationStatus(doctorId, status);

      await auditService.logAction(
        AuditAction.UPDATE,
        adminId,
        'DoctorVerificationStatusUpdate',
        doctorId,
        req.ip,
        req.headers['user-agent'],
        { status }
      );

      res.status(200).json({
        success: true,
        message: `Doctor verification status updated to ${status}`,
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  }

  async getVerifiedDoctors(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { city, specialty, consultationMode, page, limit } = req.query;
      const parsedPage = typeof page === 'string' && !isNaN(parseInt(page, 10)) ? parseInt(page, 10) : undefined;
      const parsedLimit = typeof limit === 'string' && !isNaN(parseInt(limit, 10)) ? parseInt(limit, 10) : undefined;

      const doctors = await doctorVerificationService.getVerifiedDoctors({
        city: typeof city === 'string' ? city : undefined,
        specialty: typeof specialty === 'string' ? specialty : undefined,
        consultationMode: typeof consultationMode === 'string' ? consultationMode : undefined,
        page: parsedPage,
        limit: parsedLimit,
      });
      res.status(200).json({
        success: true,
        data: doctors,
      });
    } catch (error) {
      next(error);
    }
  }

  async updateMyProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;
      const validated = updateDoctorProfileSchema.parse(req.body);
      const profile = await doctorVerificationService.updateDoctorProfile(userId, validated);

      res.status(200).json({
        success: true,
        message: 'Doctor profile updated successfully',
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  }

  async getDoctorById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const doctorId = Array.isArray(id) ? id[0] : (id as string);
      const doctor = await doctorVerificationService.getDoctorById(doctorId);

      if (!doctor) {
        res.status(404).json({
          success: false,
          message: 'Doctor not found',
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: doctor,
      });
    } catch (error) {
      next(error);
    }
  }

  async getMyProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;
      const profile = await doctorVerificationService.getDoctorProfile(userId);

      res.status(200).json({
        success: true,
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  }

  async getDoctorAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      const targetTimezone =
        typeof req.query.timezone === 'string' && isValidIanaTimezone(req.query.timezone)
          ? req.query.timezone
          : DEFAULT_APP_TIMEZONE;
      const date =
        typeof req.query.date === 'string' && req.query.date.trim()
          ? req.query.date.trim()
          : new Date().toLocaleDateString('en-CA', { timeZone: targetTimezone });

      // Find doctor profile to resolve user ID
      const doctorProfile = await prisma.doctorProfile.findFirst({
        where: {
          OR: [{ userId: id }, { id }],
        },
      });

      if (!doctorProfile) {
        res.status(404).json({ success: false, message: 'Doctor not found' });
        return;
      }

      const doctorUserId = doctorProfile.userId;

      const availability = await doctorScheduleService.getAvailableSlotsForDate(
        doctorUserId,
        date,
        targetTimezone
      );

      res.status(200).json({
        success: true,
        data: {
          doctorId: doctorUserId,
          date,
          timezone: targetTimezone,
          slots: availability.availableSlots,
          allSlots: availability.allSlots,
          bookedSlots: availability.bookedSlots,
          slotDurationMinutes: availability.slotDurationMinutes,
          isBlockedOrClosed: availability.isBlockedOrClosed,
          vacationMode: availability.vacationMode,
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const doctorController = new DoctorController();

