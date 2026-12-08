import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { doctorVerificationService } from '../services/doctor-verification.service';
import { dataPrivacyService } from '../services/data-privacy.service';
import { auditService, AuditAction } from '../services/audit.service';
import { updateVerificationStatusSchema } from '../validators/doctor.validator';
import { parsePaginationParams, buildPaginatedResponse } from '../validators/pagination.validator';
import { parseContactMetadata } from '../routes/contact.routes';

export class AdminController {
  async getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const [
        totalUsers,
        patientCount,
        doctorCount,
        verifiedDoctors,
        pendingVerifications,
        totalAppointments,
        totalPrescriptions,
        pendingErasureRequests,
        totalAuditLogs,
      ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { role: 'PATIENT' } }),
        prisma.user.count({ where: { role: 'DOCTOR' } }),
        prisma.doctorProfile.count({ where: { verificationStatus: 'APPROVED' } }),
        prisma.doctorProfile.count({ where: { verificationStatus: 'PENDING' } }),
        prisma.appointment.count(),
        prisma.prescription.count(),
        prisma.dataErasureRequest.count({ where: { status: 'PENDING' } }),
        prisma.auditLog.count(),
      ]);

      res.status(200).json({
        success: true,
        data: {
          totalUsers,
          patientCount,
          doctorCount,
          verifiedDoctors,
          pendingVerifications,
          totalAppointments,
          totalPrescriptions,
          pendingErasureRequests,
          totalAuditLogs,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const role = typeof req.query.role === 'string' ? req.query.role.toUpperCase() : undefined;
      const whereClause = role ? { role } : {};
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, users] = await Promise.all([
        prisma.user.count({ where: whereClause }),
        prisma.user.findMany({
          where: whereClause,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            phone: true,
            phoneVerified: true,
            age: true,
            gender: true,
            createdAt: true,
            updatedAt: true,
            doctorProfile: {
              select: {
                id: true,
                specialization: true,
                medicalLicenseNumber: true,
                verificationStatus: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(users, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async getDoctors(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, doctors] = await Promise.all([
        prisma.doctorProfile.count(),
        prisma.doctorProfile.findMany({
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                createdAt: true,
              },
            },
          },
          orderBy: [{ verificationStatus: 'asc' }, { createdAt: 'desc' }],
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(doctors, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async setDoctorVerificationStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doctorId = String(req.params.doctorId);
      const { status } = updateVerificationStatusSchema.parse(req.body);
      const adminId = req.user!.id;

      const profile = await doctorVerificationService.setVerificationStatus(doctorId, status);

      await auditService.logAction(
        AuditAction.UPDATE,
        adminId,
        'AdminDoctorVerificationStatusUpdate',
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

  async getAppointments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, appointments] = await Promise.all([
        prisma.appointment.count(),
        prisma.appointment.findMany({
          select: {
            id: true,
            date: true,
            time: true,
            status: true,
            roomName: true,
            roomUrl: true,
            createdAt: true,
            user: {
              select: { id: true, name: true, email: true, phone: true },
            },
            doctor: {
              select: {
                id: true,
                specialization: true,
                medicalLicenseNumber: true,
                consultationFee: true,
                user: {
                  select: { id: true, name: true, email: true, phone: true },
                },
              },
            },
            payment: {
              select: { id: true, status: true, amount: true, razorpayPaymentId: true, createdAt: true },
            },
            prescription: {
              select: { id: true, diagnosis: true, medications: true, notes: true, createdAt: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(appointments, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, logs] = await Promise.all([
        prisma.auditLog.count(),
        prisma.auditLog.findMany({
          include: {
            user: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(logs, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async getErasureRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, requests] = await Promise.all([
        prisma.dataErasureRequest.count(),
        prisma.dataErasureRequest.findMany({
          include: {
            user: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(requests, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async processErasureRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId);
      const adminId = req.user!.id;

      const result = await dataPrivacyService.processErasureRequest(requestId, adminId);

      await auditService.logAction(
        AuditAction.UPDATE,
        adminId,
        'AdminDataErasureProcessed',
        requestId,
        req.ip,
        req.headers['user-agent']
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  async getFinances(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const range = (req.query.range as string) || 'all';
      let dateFilter: Date | undefined;
      const now = new Date();

      if (range === '1d') {
        dateFilter = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      } else if (range === '7d') {
        dateFilter = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      } else if (range === '30d') {
        dateFilter = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      } else if (range === '1y') {
        dateFilter = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
      }

      const whereClause = dateFilter ? { createdAt: { gte: dateFilter } } : {};

      const [payments, aggregate, counts] = await Promise.all([
        prisma.payment.findMany({
          where: whereClause,
          include: {
            user: {
              select: { id: true, name: true, email: true },
            },
            appointment: {
              select: {
                id: true,
                date: true,
                time: true,
                status: true,
                doctor: {
                  select: {
                    specialization: true,
                    user: {
                      select: { id: true, name: true, email: true },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.payment.aggregate({
          where: { ...whereClause, status: 'SUCCESS' },
          _sum: { amount: true },
          _avg: { amount: true },
          _count: true,
        }),
        prisma.payment.groupBy({
          by: ['status'],
          where: whereClause,
          _count: true,
        }),
      ]);

      const totalRevenue = aggregate._sum.amount || 0;
      const platformCommission = Math.round(totalRevenue * 0.15 * 100) / 100;
      const doctorPayouts = Math.round(totalRevenue * 0.85 * 100) / 100;

      const statusMap = counts.reduce((acc, curr) => {
        acc[curr.status] = curr._count;
        return acc;
      }, {} as Record<string, number>);

      // Aggregate per-doctor payouts ledger
      const doctorPayoutsMap: Record<
        string,
        {
          doctorId: string;
          doctorName: string;
          email: string;
          specialization: string;
          consultationsCount: number;
          grossRevenue: number;
          doctorPayout: number;
          status: string;
        }
      > = {};

      for (const p of payments) {
        if (p.status === 'SUCCESS' && p.appointment?.doctor) {
          const docId = p.appointment.doctor.user.email;
          if (!doctorPayoutsMap[docId]) {
            doctorPayoutsMap[docId] = {
              doctorId: docId,
              doctorName: p.appointment.doctor.user.name,
              email: p.appointment.doctor.user.email,
              specialization: p.appointment.doctor.specialization,
              consultationsCount: 0,
              grossRevenue: 0,
              doctorPayout: 0,
              status: 'READY_FOR_SETTLEMENT',
            };
          }
          doctorPayoutsMap[docId].consultationsCount += 1;
          doctorPayoutsMap[docId].grossRevenue += p.amount;
          doctorPayoutsMap[docId].doctorPayout = Math.round(doctorPayoutsMap[docId].grossRevenue * 0.85);
        }
      }

      res.status(200).json({
        success: true,
        data: {
          totalRevenue,
          platformCommission,
          doctorPayouts,
          totalTransactions: aggregate._count || 0,
          avgTransaction: Math.round((aggregate._avg.amount || 0) * 100) / 100,
          successfulCount: statusMap['SUCCESS'] || 0,
          pendingCount: statusMap['PENDING'] || 0,
          refundedCount: statusMap['REFUNDED'] || 0,
          recentTransactions: payments,
          doctorPayoutsSummary: Object.values(doctorPayoutsMap),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getPrescriptions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);

      const [total, prescriptions] = await Promise.all([
        prisma.prescription.count(),
        prisma.prescription.findMany({
          include: {
            patient: {
              select: { id: true, name: true, email: true, phone: true, age: true, gender: true },
            },
            appointment: {
              select: {
                id: true,
                date: true,
                time: true,
                status: true,
                roomName: true,
                doctor: {
                  select: {
                    id: true,
                    specialization: true,
                    medicalLicenseNumber: true,
                    user: {
                      select: { id: true, name: true, email: true, phone: true },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
          take: limit + 1,
        }),
      ]);

      res.status(200).json({
        success: true,
        ...buildPaginatedResponse(prescriptions, total, limit, page),
      });
    } catch (error) {
      next(error);
    }
  }

  async updateAppointmentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = String(req.params.appointmentId);
      const { status } = req.body;
      const adminId = req.user!.id;

      if (!['CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(status)) {
        res.status(400).json({ success: false, message: 'Invalid appointment status' });
        return;
      }

      const updated = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { status },
      });

      // If cancelled, automatically update payment to REFUNDED if was SUCCESS
      if (status === 'CANCELLED') {
        await prisma.payment.updateMany({
          where: { appointmentId, status: 'SUCCESS' },
          data: { status: 'REFUNDED' },
        });
      }

      await auditService.logAction(
        AuditAction.UPDATE,
        adminId,
        'AdminAppointmentStatusUpdated',
        appointmentId,
        req.ip,
        req.headers['user-agent'],
        { newStatus: status }
      );

      res.status(200).json({
        success: true,
        message: `Appointment status updated to ${status}`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  async deleteUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = String(req.params.userId);
      const adminId = req.user!.id;

      if (userId === adminId) {
        res.status(400).json({ success: false, message: 'Cannot delete your own admin account' });
        return;
      }

      await prisma.user.delete({
        where: { id: userId },
      });

      await auditService.logAction(
        AuditAction.DELETE,
        adminId,
        'AdminUserDeleted',
        userId,
        req.ip,
        req.headers['user-agent']
      );

      res.status(200).json({
        success: true,
        message: 'User account and associated records deleted cleanly',
      });
    } catch (error) {
      next(error);
    }
  }

  async getSystemHealth(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Test DB ping
      let dbStatus = 'CONNECTED';
      try {
        await prisma.$queryRaw`SELECT 1`;
      } catch {
        dbStatus = 'DISCONNECTED';
      }

      res.status(200).json({
        success: true,
        data: {
          database: dbStatus,
          geminiAI: process.env.GEMINI_API_KEY ? 'OPERATIONAL' : 'UNCONFIGURED',
          dailyVideo: process.env.DAILY_API_KEY ? 'OPERATIONAL' : 'UNCONFIGURED',
          emailService: (process.env.RESEND_API_KEY || process.env.EMAIL_API_KEY) ? 'OPERATIONAL' : 'UNCONFIGURED',
          serverUptimeSeconds: Math.floor(process.uptime()),
          nodeVersion: process.version,
          timestamp: new Date().toISOString(),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async getContactInquiries(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const records = await prisma.auditLog.findMany({
        where: { resource: 'CONTACT_INQUIRY' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      res.status(200).json({
        success: true,
        data: records.map(parseContactMetadata),
      });
    } catch (error) {
      next(error);
    }
  }
}

export const adminController = new AdminController();
