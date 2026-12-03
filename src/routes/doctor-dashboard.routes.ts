import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { authorize } from '../middleware/role.middleware';
import { Role } from '../types/role';
import { VitalsAiService } from '../services/vitals-ai.service';
import { validateRequest } from '../middleware/validate.middleware';
import { issuePrescriptionSchema } from '../validators/prescription.validator';
import { parsePaginationParams, buildPaginatedResponse } from '../validators/pagination.validator';
import { doctorController } from '../controllers/doctor.controller';
import { doctorPayoutService } from '../services/doctor-payout.service';
import { doctorScheduleService } from '../services/doctor-schedule.service';

const router = Router();

// Protect all doctor dashboard routes
router.use(authenticate);
router.use(authorize(Role.DOCTOR));

// Doctor self-profile endpoints (supports /api/doctor/me and /api/doctors/me)
router.get('/', (req, res, next) => doctorController.getMyProfile(req, res, next));
router.get('/profile', (req, res, next) => doctorController.getMyProfile(req, res, next));
router.patch('/profile', (req, res, next) => doctorController.updateMyProfile(req, res, next));
router.put('/profile', (req, res, next) => doctorController.updateMyProfile(req, res, next));

/**
 * GET /api/doctor/me/payout-settings
 * Retrieve doctor's custom UPI VPA, Bank account, Hospital/Clinic name, and payout mode
 */
router.get('/payout-settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const settings = await doctorPayoutService.getDoctorPayoutSettings(doctorUserId);
    res.status(200).json({
      success: true,
      data: settings,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/doctor/me/payout-settings
 * Update doctor's custom UPI VPA, Bank account, Hospital/Clinic name, fee, and payout mode
 */
router.put('/payout-settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const updated = await doctorPayoutService.updateDoctorPayoutSettings(doctorUserId, req.body || {});
    res.status(200).json({
      success: true,
      message: 'Doctor payout and hospital billing settings saved successfully',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/doctor/me/withdraw
 * Initiate instantaneous payout dispatch via IMPS/UPI to doctor's configured account
 */
router.post('/withdraw', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const amount = typeof req.body?.amount === 'number' ? req.body.amount : undefined;
    const result = await doctorPayoutService.processWithdrawal(doctorUserId, amount);
    res.status(200).json({
      success: true,
      message: 'Payout settlement initiated successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/doctor/me/schedule
 * Fetch doctor's weekly operational hours, slot duration, buffer, blocked dates & custom date slots
 */
router.get('/schedule', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const schedule = await doctorScheduleService.getDoctorSchedule(doctorUserId);
    res.status(200).json({
      success: true,
      data: schedule,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/doctor/me/schedule
 * Persist doctor-configured weekly shifts, slot duration, buffer, vacation mode & custom slots
 */
router.put('/schedule', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const updated = await doctorScheduleService.updateDoctorSchedule(doctorUserId, req.body || {});
    res.status(200).json({
      success: true,
      message: 'Schedule saved and synced with patient booking calendar',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/doctor/me/schedule/custom-slot
 * Add an explicit custom date and time slot decided by the doctor
 */
router.post('/schedule/custom-slot', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const { date, time } = req.body || {};
    const updated = await doctorScheduleService.addOrUpdateCustomDateSlot(
      doctorUserId,
      String(date || ''),
      String(time || '')
    );
    res.status(200).json({
      success: true,
      message: `Custom slot ${time} on ${date} opened for patients`,
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Helper to get all valid doctor IDs (both User.id and DoctorProfile.id)
 */
async function getDoctorIds(doctorUserId: string): Promise<string[]> {
  const doctorProfile = await prisma.doctorProfile.findUnique({
    where: { userId: doctorUserId },
  });
  const ids = [doctorUserId];
  if (doctorProfile) {
    ids.push(doctorProfile.id);
  }
  return ids;
}

/**
 * GET /api/doctor/me/dashboard-stats
 * Quick summary stats for the doctor's practice
 */
router.get('/dashboard-stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const [
      todayAppointments,
      pendingRequests,
      completedConsultations,
      uniquePatientGroups,
      doctorProfile,
      paidPayments,
      todayPaidPayments,
      reviewStats,
      prescriptionCount,
    ] = await Promise.all([
      // Count today's active appointments directly in DB
      prisma.appointment.count({
        where: {
          doctorId: { in: doctorIds },
          date: todayStr,
          status: { not: 'CANCELLED' },
        },
      }),
      // Count pending requests directly in DB
      prisma.appointment.count({
        where: {
          doctorId: { in: doctorIds },
          status: 'PENDING',
        },
      }),
      // Count completed consultations directly in DB
      prisma.appointment.count({
        where: {
          doctorId: { in: doctorIds },
          status: 'COMPLETED',
        },
      }),
      // Distinct patients counted via DB groupBy
      prisma.appointment.groupBy({
        by: ['userId'],
        where: {
          doctorId: { in: doctorIds },
        },
      }),
      // Doctor profile with select (only needed fields)
      prisma.doctorProfile.findUnique({
        where: { userId: doctorUserId },
        select: {
          consultationFee: true,
          specialization: true,
          verificationStatus: true,
          consultationModes: true,
          city: true,
          bio: true,
          experienceYears: true,
          medicalLicenseNumber: true,
        },
      }),
      // Total revenue from paid appointments
      prisma.payment.aggregate({
        _sum: { amount: true },
        where: {
          status: 'SUCCESS',
          appointment: {
            doctorId: { in: doctorIds },
            status: { not: 'CANCELLED' },
          },
        },
      }),
      // Today's revenue
      prisma.payment.aggregate({
        _sum: { amount: true },
        where: {
          status: 'SUCCESS',
          appointment: {
            doctorId: { in: doctorIds },
            date: todayStr,
            status: { not: 'CANCELLED' },
          },
        },
      }),
      // Doctor rating summary
      prisma.review.aggregate({
        _avg: { rating: true },
        _count: { id: true },
        where: {
          doctorId: { in: doctorIds },
        },
      }),
      // Total prescriptions issued
      prisma.prescription.count({
        where: {
          doctorId: { in: doctorIds },
        },
      }),
    ]);

    const fee = doctorProfile?.consultationFee || 500;
    const totalRevenue = paidPayments._sum.amount ?? completedConsultations * fee;
    const todayRevenue = todayPaidPayments._sum.amount ?? 0;

    const hasPayoutMeta = doctorPayoutService.isPayoutConfigured(doctorProfile?.bio);
    const qrCheck = await doctorPayoutService.getDoctorCustomQr(doctorIds);
    const hasCustomQr = Boolean(qrCheck.qrImage);
    const payoutSettings = doctorPayoutService.parsePayoutConfig(
      doctorProfile?.bio,
      fee,
      doctorProfile?.city || 'New Delhi'
    );
    const hasConfiguredVpa =
      doctorPayoutService.hasCustomPayoutConfig(doctorProfile?.bio) && Boolean(payoutSettings.payoutUpiId);

    res.status(200).json({
      success: true,
      data: {
        todayAppointments,
        totalPatients: uniquePatientGroups.length,
        pendingRequests,
        completedConsultations,
        consultationFee: fee,
        specialization: doctorProfile?.specialization || 'General Practice',
        verificationStatus: doctorProfile?.verificationStatus || 'PENDING',
        consultationModes: doctorProfile?.consultationModes || ['VIDEO'],
        city: doctorProfile?.city || null,
        bio: doctorPayoutService.getCleanBio(doctorProfile?.bio) || '',
        experienceYears: doctorProfile?.experienceYears || 0,
        medicalLicenseNumber: doctorProfile?.medicalLicenseNumber || '',
        totalRevenue,
        todayRevenue,
        averageRating: reviewStats._avg.rating ? Number(reviewStats._avg.rating.toFixed(2)) : 0,
        totalReviews: reviewStats._count.id || 0,
        prescriptionsIssued: prescriptionCount,
        payoutConfigured: hasPayoutMeta || hasCustomQr,
        hasCustomQr,
        payoutUpiId: hasConfiguredVpa ? payoutSettings.payoutUpiId : '',
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/doctor/me/earnings
 * Detailed earnings analytics for 1d, 7d, 1m, 1y
 */
router.get('/earnings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);
    const period = (String(req.query.period || '7d')).toLowerCase(); // '1d' | '7d' | '1m' | '1y'

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: doctorUserId },
    });
    const fee = doctorProfile?.consultationFee || 500;

    // Fetch real payments and appointments for this doctor
    const [payments, appointments] = await Promise.all([
      prisma.payment.findMany({
        where: {
          status: 'SUCCESS',
          appointment: {
            doctorId: { in: doctorIds },
            status: { not: 'CANCELLED' },
          },
        },
        include: {
          appointment: {
            include: {
              user: { select: { name: true, email: true } },
            },
          },
          user: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.appointment.findMany({
        where: {
          doctorId: { in: doctorIds },
          status: { not: 'CANCELLED' },
        },
        include: {
          user: { select: { name: true, email: true } },
          payment: true,
        },
        orderBy: [{ date: 'desc' }, { time: 'desc' }],
      }),
    ]);

    const now = new Date();
    const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const msInDay = 24 * 60 * 60 * 1000;

    // Filter real payments by period
    const filteredPayments = payments.filter((p) => {
      const pDate = new Date(p.createdAt);
      const diffMs = now.getTime() - pDate.getTime();
      if (period === '1d') {
        const pDay = pDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        return pDay === todayStr || diffMs <= msInDay;
      } else if (period === '7d') {
        return diffMs <= 7 * msInDay;
      } else if (period === '1m') {
        return diffMs <= 30 * msInDay;
      } else if (period === '1y') {
        return diffMs <= 365 * msInDay;
      }
      return true;
    });

    const filteredAppts = appointments.filter((a) => {
      const apptDate = a.scheduledAt || new Date(a.date);
      const diffMs = now.getTime() - apptDate.getTime();
      if (period === '1d') {
        return a.date === todayStr || diffMs <= msInDay;
      } else if (period === '7d') {
        return diffMs <= 7 * msInDay;
      } else if (period === '1m') {
        return diffMs <= 30 * msInDay;
      } else if (period === '1y') {
        return diffMs <= 365 * msInDay;
      }
      return true;
    });

    // 100% Real gross calculation strictly from PostgreSQL verified payments (never fake baseline data)
    const payoutSettings = doctorPayoutService.parsePayoutConfig(
      doctorProfile?.bio,
      fee,
      doctorProfile?.city || 'New Delhi'
    );
    const grossEarnings = filteredPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
    const consultationCount = filteredPayments.length > 0 ? filteredPayments.length : filteredAppts.length;
    const platformFeePercent = payoutSettings.payoutMode === 'DIRECT_UPI' ? 0 : 5;
    const netEarnings = Math.round(grossEarnings * (1 - platformFeePercent / 100));
    const avgFee = consultationCount > 0 ? Math.round(grossEarnings / consultationCount) : fee;
    const pendingPayout = netEarnings;

    let chartData: Array<{ label: string; amount: number; visits: number }> = [];

    if (period === '1d') {
      const hours = ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00'];
      chartData = hours.map((h) => {
        const slotHour = parseInt(h.split(':')[0], 10);
        const matched = filteredPayments.filter((p) => {
          const pHour = new Date(p.createdAt).getHours();
          return Math.abs(pHour - slotHour) <= 1;
        });
        const amt = matched.reduce((sum, p) => sum + (p.amount || 0), 0);
        return { label: h, amount: amt, visits: matched.length };
      });
    } else if (period === '7d') {
      const dayKeys = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      chartData = days.map((d) => {
        const matched = filteredPayments.filter((p) => {
          const pDay = dayKeys[new Date(p.createdAt).getDay()];
          return pDay === d;
        });
        const amt = matched.reduce((sum, p) => sum + (p.amount || 0), 0);
        return { label: d, amount: amt, visits: matched.length };
      });
    } else if (period === '1m') {
      const weeks = ['Week 1', 'Week 2', 'Week 3', 'Week 4'];
      chartData = weeks.map((w, idx) => {
        const minAge = idx * 7 * msInDay;
        const maxAge = (idx + 1) * 7 * msInDay;
        const matched = filteredPayments.filter((p) => {
          const age = now.getTime() - new Date(p.createdAt).getTime();
          return age >= minAge && age < maxAge;
        });
        return {
          label: w,
          amount: matched.reduce((s, p) => s + (p.amount || 0), 0),
          visits: matched.length,
        };
      });
    } else if (period === '1y') {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      chartData = months.map((m, mIdx) => {
        const matched = filteredPayments.filter((p) => new Date(p.createdAt).getMonth() === mIdx);
        return {
          label: m,
          amount: matched.reduce((s, p) => s + (p.amount || 0), 0),
          visits: matched.length,
        };
      });
    }

    // Real channel split derived from appointments tied to verified payments
    const videoAmt = filteredPayments
      .filter((p) => !p.appointment?.roomName?.startsWith('IN_PERSON'))
      .reduce((s, p) => s + (p.amount || 0), 0);
    const clinicAmt = filteredPayments
      .filter((p) => p.appointment?.roomName?.startsWith('IN_PERSON'))
      .reduce((s, p) => s + (p.amount || 0), 0);
    const followupAmt = 0;
    const totalSplit = Math.max(1, videoAmt + clinicAmt + followupAmt);

    const breakdown = {
      video: { percent: grossEarnings > 0 ? Math.round((videoAmt / totalSplit) * 100) : 0, amount: videoAmt },
      clinic: { percent: grossEarnings > 0 ? Math.round((clinicAmt / totalSplit) * 100) : 0, amount: clinicAmt },
      followup: { percent: 0, amount: followupAmt },
    };

    // 100% Real transactions list from database (empty [] when zero payments exist)
    const recentTransactions = payments.slice(0, 20).map((p) => ({
      id: p.razorpayPaymentId || `TXN-${p.id.slice(-6).toUpperCase()}`,
      patientName: p.user?.name || p.appointment?.user?.name || 'Patient',
      amount: Math.round(p.amount),
      date: new Date(p.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }),
      time: new Date(p.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
      method: p.razorpayPaymentId?.toLowerCase().includes('utr')
        ? `UPI Scanner / Direct (${p.razorpayPaymentId.replace(/^UPIPAY_UTR_/, 'UTR: ')})`
        : p.razorpayPaymentId?.toLowerCase().includes('upipay') || p.razorpayPaymentId?.toLowerCase().includes('upi')
        ? 'UPIPay · Direct UPI'
        : p.razorpayPaymentId?.toLowerCase().includes('card')
        ? 'Debit/Credit Card'
        : 'Net Banking / Online',
      status: 'SETTLED',
      consultationType: p.appointment?.roomName?.startsWith('IN_PERSON') ? 'Clinic Visit' : 'HD Video Consult',
    }));

    res.status(200).json({
      success: true,
      data: {
        period,
        grossEarnings,
        netEarnings,
        consultationCount,
        avgFee,
        pendingPayout,
        platformFeePercent,
        chartData,
        breakdown,
        recentTransactions,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/doctor/me/appointments
 * Scoped appointments for the authenticated doctor
 */
router.get('/appointments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);
    const { limit, page, cursor, skip } = parsePaginationParams(req.query);
    const whereClause = { doctorId: { in: doctorIds } };

    const [total, appointments] = await Promise.all([
      prisma.appointment.count({ where: whereClause }),
      prisma.appointment.findMany({
        where: whereClause,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            role: true,
            phone: true,
            phoneVerified: true,
            age: true,
            gender: true,
            profileCompletedAt: true,
            noShowCount: true,
            createdAt: true,
          },
        },
        doctor: {
          select: {
            id: true,
            specialization: true,
            consultationFee: true,
            city: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        prescription: true,
        review: true,
        payment: {
          select: {
            status: true,
            amount: true,
          },
        },
      },
      orderBy: [{ date: 'desc' }, { time: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
      take: limit + 1,
    }),
  ]);

    // Query platform-wide completed appointment counts, latest vitals & pre-visit intake notes for appointments
    const patientIds = Array.from(new Set(appointments.map((a) => a.userId)));
    const appointmentIds = appointments.map((a) => a.id);
    const [completedCounts, latestVitalRows, intakeMessages] = await Promise.all([
      prisma.appointment.groupBy({
        by: ['userId'],
        where: {
          userId: { in: patientIds },
          status: 'COMPLETED',
        },
        _count: { id: true },
      }),
      patientIds.length > 0
        ? prisma.vitalLog.findMany({
            where: { userId: { in: patientIds } },
            orderBy: { recordedAt: 'desc' },
            distinct: ['userId'],
            select: {
              userId: true,
              systolicBp: true,
              diastolicBp: true,
              bloodGlucose: true,
              heartRate: true,
              spO2: true,
              temperature: true,
              notes: true,
              recordedAt: true,
            },
          })
        : Promise.resolve([]),
      appointmentIds.length > 0
        ? prisma.message.findMany({
            where: {
              appointmentId: { in: appointmentIds },
              content: { startsWith: '[Pre-Visit Symptom Note]:' },
            },
            orderBy: { createdAt: 'asc' },
            select: {
              appointmentId: true,
              content: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const completedMap = new Map<string, number>();
    completedCounts.forEach((c) => completedMap.set(c.userId, c._count.id));
    const vitalsMap = new Map<string, any>();
    latestVitalRows.forEach((v) => vitalsMap.set(v.userId, v));
    const intakeMap = new Map<string, string>();
    intakeMessages.forEach((m) => {
      if (!intakeMap.has(m.appointmentId)) {
        intakeMap.set(m.appointmentId, m.content.replace('[Pre-Visit Symptom Note]:', '').trim());
      }
    });

    const mapped = appointments.map((appt) => {
      const u = appt.user;
      const createdAt = u?.createdAt ? new Date(u.createdAt) : new Date();
      const accountAgeInDays = Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24)));
      const completedCount = completedMap.get(appt.userId) || 0;
      const isProfileComplete = Boolean(
        (u as any)?.profileCompletedAt ||
        (u?.name && (u as any)?.age && (u as any)?.gender)
      );

      const trustCard = {
        phoneVerified: Boolean((u as any)?.phoneVerified),
        profileCompleted: isProfileComplete,
        accountAgeInDays,
        memberSinceMonths: Math.max(1, Math.round(accountAgeInDays / 30)),
        totalPastAppointments: completedCount,
        noShowCount: (u as any)?.noShowCount || 0,
      };

      const v = vitalsMap.get(appt.userId) || null;
      const latestVitals = v
        ? {
            bloodPressure: v.systolicBp && v.diastolicBp ? `${v.systolicBp}/${v.diastolicBp}` : null,
            systolicBp: v.systolicBp ?? null,
            diastolicBp: v.diastolicBp ?? null,
            heartRate: v.heartRate ?? null,
            spO2: v.spO2 ?? null,
            temperature: v.temperature ?? null,
            bloodGlucose: v.bloodGlucose ?? null,
            notes: v.notes ?? null,
            recordedAt: v.recordedAt,
          }
        : null;

      const intakeNote = intakeMap.get(appt.id) || null;

      return {
        id: appt.id,
        patientId: appt.userId,
        patientName: appt.user?.name || 'Unknown Patient',
        patientEmail: appt.user?.email || '',
        patientAvatarUrl: (appt.user as any)?.avatarUrl || null,
        patientPhone: (appt.user as any)?.phone || null,
        patientAge: (appt.user as any)?.age || null,
        patientGender: (appt.user as any)?.gender || null,
        date: appt.date,
        time: appt.time,
        type: appt.roomName?.startsWith('IN_PERSON') ? 'In-Person OPD' : 'Video Consult',
        status: appt.status,
        roomName: appt.roomName || `curalink-room-${appt.id.slice(0, 8)}`,
        roomUrl: appt.roomUrl || `/consultation/${appt.id}`,
        symptoms: intakeNote || latestVitals?.notes || null,
        notes: intakeNote,
        prescription: appt.prescription,
        hasPrescription: Boolean(appt.prescription),
        review: appt.review,
        paymentStatus: appt.payment?.status || 'PENDING',
        fee: appt.payment?.amount || (appt.doctor as any)?.consultationFee || 500,
        createdAt: appt.createdAt,
        doctor: appt.doctor,
        user: appt.user,
        trustCard,
        latestVitals,
      };
    });

    res.status(200).json({
      success: true,
      ...buildPaginatedResponse(mapped, total, limit, page),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/doctor/me/appointments
 * Quick schedule a walk-in or follow-up patient appointment
 */
router.post('/appointments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const { patientName, patientEmail, patientPhone, age, gender, date, time, notes } = req.body;

    if (!patientName || !date || !time) {
      res.status(400).json({
        success: false,
        message: 'Patient name, date, and time are required',
      });
      return;
    }

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: doctorUserId },
      select: { consultationFee: true },
    });
    const fee = doctorProfile?.consultationFee || 500;

    const cleanEmail =
      (patientEmail && String(patientEmail).trim().toLowerCase()) ||
      `${String(patientName).toLowerCase().replace(/[^a-z0-9]/g, '.')}.${Date.now().toString().slice(-4)}@patient.curalink.in`;

    let patient = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!patient) {
      patient = await prisma.user.create({
        data: {
          name: String(patientName).trim(),
          email: cleanEmail,
          role: 'PATIENT',
          phone: patientPhone ? String(patientPhone).trim() : null,
          phoneVerified: Boolean(patientPhone),
          emailVerified: true,
          age: age ? Number(age) : null,
          gender: gender ? String(gender) : null,
          profileCompletedAt: new Date(),
        },
      });
    }

    const shortCode = crypto.randomBytes(3).toString('hex');
    const appointment = await prisma.appointment.create({
      data: {
        userId: patient.id,
        doctorId: doctorUserId,
        date: String(date),
        time: String(time),
        durationMinutes: 30,
        timezone: 'Asia/Kolkata',
        status: 'CONFIRMED',
        roomName: `curalink-consult-${shortCode}`,
        roomUrl: `/consultation/pending`,
      },
    });

    await prisma.appointment.update({
      where: { id: appointment.id },
      data: { roomUrl: `/consultation/${appointment.id}` },
    });

    await prisma.payment.create({
      data: {
        appointmentId: appointment.id,
        userId: patient.id,
        amount: fee,
        currency: 'INR',
        status: 'SUCCESS',
        razorpayOrderId: `walkin_${shortCode}`,
      },
    });

    if (notes && String(notes).trim()) {
      await prisma.vitalLog.create({
        data: {
          userId: patient.id,
          notes: String(notes).trim(),
          recordedAt: new Date(),
        },
      });
    }

    res.status(201).json({
      success: true,
      message: 'Patient appointment scheduled successfully',
      data: {
        id: appointment.id,
        patientId: patient.id,
        patientName: patient.name,
        date: appointment.date,
        time: appointment.time,
        status: appointment.status,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/doctor/me/appointments/:id
 * Update appointment status: accept (CONFIRMED), reject (CANCELLED), complete (COMPLETED)
 */
router.patch('/appointments/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    let { status } = req.body;
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);

    if (!status) {
      res.status(400).json({ success: false, message: 'Status is required' });
      return;
    }

    const upper = String(status).toUpperCase();
    if (upper === 'ACCEPT' || upper === 'ACCEPTED' || upper === 'CONFIRMED') {
      status = 'CONFIRMED';
    } else if (upper === 'REJECT' || upper === 'REJECTED' || upper === 'CANCEL' || upper === 'CANCELLED') {
      status = 'CANCELLED';
    } else if (upper === 'COMPLETE' || upper === 'COMPLETED') {
      status = 'COMPLETED';
    } else {
      status = upper;
    }

    const appointment = await prisma.appointment.findFirst({
      where: {
        id,
        doctorId: { in: doctorIds },
      },
    });

    if (!appointment) {
      res.status(404).json({ success: false, message: 'Appointment not found or not assigned to you' });
      return;
    }

    const updated = await prisma.appointment.update({
      where: { id },
      data: {
        status,
        roomName: appointment.roomName || `curalink-room-${id.slice(0, 8)}`,
        roomUrl: appointment.roomUrl || `/consultation/${id}`,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    // Dispatch status change emails (CONFIRMED / CANCELLED)
    if (status === 'CONFIRMED' || status === 'CANCELLED') {
      const { emailService } = await import('../services/email/email.service');
      emailService.sendAppointmentStatusEmail(id, status, req.body.reason).catch((err) =>
        console.error('[DoctorDashboard] Failed to dispatch appointment status email:', err?.message || err)
      );
    }

    res.status(200).json({
      success: true,
      message: `Appointment updated to ${status}`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/doctor/me/patients
 * Patients who have consulted with or booked this doctor
 */
router.get('/patients', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);
    const { limit, page, cursor, skip } = parsePaginationParams(req.query);

    // 1. Database-level aggregation: Group appointments by patient userId and count visits in DB
    const patientVisitGroups = await prisma.appointment.groupBy({
      by: ['userId'],
      where: {
        doctorId: { in: doctorIds },
      },
      _count: { id: true },
      _max: { date: true },
      orderBy: {
        _max: { date: 'desc' },
      },
    });

    const total = patientVisitGroups.length;
    const pagedGroups = patientVisitGroups.slice(skip, skip + limit);
    const pagedUserIds = pagedGroups.map((g) => g.userId);

    if (pagedUserIds.length === 0) {
      res.status(200).json({
        success: true,
        data: [],
        total,
        nextCursor: null,
      });
      return;
    }

    // 2. Optimized queries with select instead of include for only the paginated slice
    const [users, latestAppointments, completedCounts] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: pagedUserIds } },
        select: {
          id: true,
          name: true,
          email: true,
          avatarUrl: true,
          phone: true,
          phoneVerified: true,
          age: true,
          gender: true,
          profileCompletedAt: true,
          noShowCount: true,
          createdAt: true,
        },
      }),
      prisma.appointment.findMany({
        where: {
          doctorId: { in: doctorIds },
          userId: { in: pagedUserIds },
        },
        orderBy: [{ date: 'desc' }, { time: 'desc' }],
        distinct: ['userId'],
        select: {
          id: true,
          userId: true,
          date: true,
          time: true,
          status: true,
          prescription: {
            select: {
              diagnosis: true,
            },
          },
        },
      }),
      prisma.appointment.groupBy({
        by: ['userId'],
        where: {
          userId: { in: pagedUserIds },
          status: 'COMPLETED',
        },
        _count: { id: true },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const apptMap = new Map(latestAppointments.map((a) => [a.userId, a]));
    const completedMap = new Map(completedCounts.map((c) => [c.userId, c._count.id]));

    const patients = pagedGroups.map((group) => {
      const u = userMap.get(group.userId);
      const appt = apptMap.get(group.userId);
      const completedCount = completedMap.get(group.userId) || 0;
      const diag = appt?.prescription?.diagnosis || 'General Clinical Consultation';

      let risk: 'Low' | 'Moderate' | 'High' = 'Low';
      const diagLower = diag.toLowerCase();
      if (
        diagLower.includes('cardio') ||
        diagLower.includes('chest') ||
        diagLower.includes('severe') ||
        diagLower.includes('hyper')
      ) {
        risk = 'High';
      } else if (
        diagLower.includes('headache') ||
        diagLower.includes('fever') ||
        diagLower.includes('infection') ||
        diagLower.includes('derma')
      ) {
        risk = 'Moderate';
      }

      const createdAt = u?.createdAt ? new Date(u.createdAt) : new Date();
      const accountAgeInDays = Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24)));
      const isProfileComplete = Boolean(
        u?.profileCompletedAt || (u?.name && u?.age && u?.gender)
      );

      const trustCard = {
        phoneVerified: Boolean(u?.phoneVerified),
        profileCompleted: isProfileComplete,
        accountAgeInDays,
        memberSinceMonths: Math.max(1, Math.round(accountAgeInDays / 30)),
        totalPastAppointments: completedCount,
        noShowCount: u?.noShowCount || 0,
      };

      return {
        id: group.userId,
        name: u?.name || 'Unknown Patient',
        email: u?.email || '',
        avatarUrl: u?.avatarUrl || null,
        phone: u?.phone || null,
        age: u?.age || null,
        gender: u?.gender || null,
        joinedDate: u?.createdAt,
        lastVisit: appt ? `${appt.date} at ${appt.time}` : 'N/A',
        lastVisitDate: appt?.date || '',
        lastStatus: appt?.status || 'COMPLETED',
        primaryCondition: diag,
        riskLevel: risk,
        totalVisits: group._count.id,
        latestAppointmentId: appt?.id || '',
        trustCard,
      };
    });

    const hasMore = page * limit < total;
    const nextCursor = hasMore && patients.length > 0 ? patients[patients.length - 1].id : null;

    res.status(200).json({
      success: true,
      data: patients,
      total,
      nextCursor,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/doctor/me/patients/:id
 * Single patient details: vitals history, past consultations, prescriptions
 */
router.get('/patients/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = String(req.params.id);
    const doctorUserId = req.user!.id;
    const doctorIds = await getDoctorIds(doctorUserId);

    const patient = await prisma.user.findUnique({
      where: { id: patientId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        phoneVerified: true,
        age: true,
        gender: true,
        profileCompletedAt: true,
        noShowCount: true,
        createdAt: true,
      },
    });

    if (!patient) {
      res.status(404).json({ success: false, message: 'Patient not found' });
      return;
    }

    // Platform-wide completed appointment count for this patient
    const completedApptCount = await prisma.appointment.count({
      where: {
        userId: patientId,
        status: 'COMPLETED',
      },
    });

    const pCreatedAt = patient.createdAt ? new Date(patient.createdAt) : new Date();
    const pAccountAgeInDays = Math.max(0, Math.floor((Date.now() - pCreatedAt.getTime()) / (1000 * 60 * 60 * 24)));
    const isProfileComplete = Boolean(
      (patient as any).profileCompletedAt ||
      (patient.name && (patient as any).age && (patient as any).gender)
    );

    const trustCard = {
      phoneVerified: Boolean((patient as any).phoneVerified),
      profileCompleted: isProfileComplete,
      accountAgeInDays: pAccountAgeInDays,
      memberSinceMonths: Math.max(1, Math.round(pAccountAgeInDays / 30)),
      totalPastAppointments: completedApptCount,
      noShowCount: (patient as any).noShowCount || 0,
    };

    const appointments = await prisma.appointment.findMany({
      where: {
        userId: patientId,
        doctorId: { in: doctorIds },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        doctor: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        prescription: true,
        review: true,
        payment: true,
      },
      orderBy: [{ date: 'desc' }, { time: 'desc' }],
    });

    if (appointments.length === 0) {
      res.status(403).json({
        success: false,
        message: 'You are not authorized to access this patient profile because you have no clinical consultations with them.',
      });
      return;
    }

    const prescriptions = await prisma.prescription.findMany({
      where: {
        patientId,
        doctorId: { in: doctorIds },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Query real vitals from database
    const realVitalLogs = await (prisma as any).vitalLog.findMany({
      where: { userId: patientId },
      orderBy: { recordedAt: 'desc' },
      take: 45,
    });

    let vitalsHistory: any[] = [];
    let aiHealthReport = null;

    if (realVitalLogs.length > 0) {
      vitalsHistory = realVitalLogs.map((log: any) => {
        const d = new Date(log.recordedAt);
        return {
          id: log.id,
          date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          isoDate: d.toISOString(),
          timestamp: d.getTime(),
          bloodPressure: log.systolicBp && log.diastolicBp ? `${log.systolicBp}/${log.diastolicBp} mmHg` : null,
          systolicBp: log.systolicBp ?? null,
          diastolicBp: log.diastolicBp ?? null,
          bloodGlucose: log.bloodGlucose != null ? `${log.bloodGlucose} mg/dL` : null,
          rawGlucose: log.bloodGlucose ?? null,
          glucoseType: log.glucoseType || null,
          heartRate: log.heartRate != null ? `${log.heartRate} bpm` : null,
          temperature: log.temperature != null ? `${log.temperature} °F` : null,
          spO2: log.spO2 != null ? `${log.spO2}%` : null,
          weight: log.weight != null ? `${log.weight} kg` : null,
          rawWeight: log.weight ?? null,
        };
      });
      aiHealthReport = VitalsAiService.analyzeVitals(realVitalLogs);
    } else {
      vitalsHistory = [];
      aiHealthReport = null;
    }

    res.status(200).json({
      success: true,
      data: {
        patient: {
          ...patient,
          phone: (patient as any).phone || null,
          age: (patient as any).age || null,
          gender: (patient as any).gender || 'Not specified',
          bloodGroup: (patient as any).bloodGroup || null,
          emergencyContact: (patient as any).emergencyContact || null,
          trustCard,
        },
        consultations: appointments,
        prescriptions,
        vitalsHistory,
        aiVitalsInsights: aiHealthReport,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/doctor/me/prescriptions
 * Issue a digital prescription
 */
router.post(
  '/prescriptions',
  validateRequest({ body: issuePrescriptionSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const doctorUserId = req.user!.id;
      const { patientId, appointmentId, diagnosis, medications, notes } = req.body;

      const doctorIds = await getDoctorIds(doctorUserId);

    // Check appointment and verify ownership & state
    let appointment;
    if (appointmentId) {
      appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
      });
      if (!appointment) {
        res.status(404).json({ success: false, message: 'Appointment not found' });
        return;
      }
    } else {
      appointment = await prisma.appointment.findFirst({
        where: {
          userId: patientId,
          doctorId: { in: doctorIds },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!appointment) {
        res.status(400).json({ success: false, message: 'Appointment ID is required to associate prescription' });
        return;
      }
    }

    // Ownership check: Verify the appointment belongs to the calling doctor
    if (!doctorIds.includes(appointment.doctorId)) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: You are not authorized to issue prescriptions for an appointment not assigned to you',
      });
      return;
    }

    // Verify patient matches the appointment
    if (appointment.userId !== patientId) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: Patient ID does not match the appointment patient',
      });
      return;
    }

    // State check: Verify the appointment is in a valid state (not CANCELLED)
    if (appointment.status?.toUpperCase() === 'CANCELLED') {
      res.status(403).json({
        success: false,
        message: 'Forbidden: Cannot issue a prescription for a cancelled appointment',
      });
      return;
    }

    const validApptId = appointment.id;

    const prescriptionId = `rx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const medsJson = typeof medications === 'string' ? medications : JSON.stringify(medications);

    const prescription = await prisma.prescription.upsert({
      where: { appointmentId: validApptId },
      update: {
        diagnosis: String(diagnosis).trim(),
        medications: medsJson,
        notes: notes ? String(notes).trim() : null,
      },
      create: {
        id: prescriptionId,
        appointmentId: validApptId,
        patientId,
        doctorId: doctorUserId,
        diagnosis: String(diagnosis).trim(),
        medications: medsJson,
        notes: notes ? String(notes).trim() : null,
      },
    });

    // Update appointment status to COMPLETED once prescription is issued
    await prisma.appointment.update({
      where: { id: validApptId },
      data: { status: 'COMPLETED' },
    }).catch(() => null);

    res.status(201).json({
      success: true,
      message: 'Prescription issued successfully',
      data: prescription,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/doctor/me/patients/:id/ai-brief
 * Generates a real pre-visit AI clinical brief using the patient's actual Postgres vitals, prescriptions, and visits.
 */
router.post('/patients/:id/ai-brief', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorUserId = req.user!.id;
    const patientId = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id || '');
    const doctorIds = await getDoctorIds(doctorUserId);

    const [patient, appointments, prescriptions, vitalLogs] = await Promise.all([
      prisma.user.findUnique({
        where: { id: patientId },
        select: { id: true, name: true, age: true, gender: true },
      }),
      prisma.appointment.findMany({
        where: { userId: patientId, doctorId: { in: doctorIds } },
        orderBy: [{ date: 'desc' }, { time: 'desc' }],
        take: 10,
      }),
      prisma.prescription.findMany({
        where: { patientId, doctorId: { in: doctorIds } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      (prisma as any).vitalLog.findMany({
        where: { userId: patientId },
        orderBy: { recordedAt: 'desc' },
        take: 15,
      }),
    ]);

    if (!patient || appointments.length === 0) {
      res.status(403).json({
        success: false,
        message: 'Patient chart not accessible to this clinician.',
      });
      return;
    }

    const vitalsAnalysis = vitalLogs.length > 0 ? VitalsAiService.analyzeVitals(vitalLogs) : null;
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (geminiKey) {
      try {
        const genAI = new GoogleGenerativeAI(geminiKey);
        const modelName = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        });

        const clinicalContext = {
          patient: { age: patient.age, gender: patient.gender },
          recentVisits: appointments.map((a) => ({ date: a.date, status: a.status, type: a.roomName })),
          pastDiagnoses: prescriptions.map((p) => ({ diagnosis: p.diagnosis, notes: p.notes, date: p.createdAt })),
          latestVitals: vitalLogs.slice(0, 5),
          vitalsTrajectory: vitalsAnalysis ? { trajectory: vitalsAnalysis.overallTrajectory, alerts: vitalsAnalysis.alerts } : null,
        };

        const prompt = `You are a physician assistant AI generating a concise pre-visit chart brief STRICTLY from the real database records provided below. Do NOT invent metrics not present in the JSON.
Return JSON:
{
  "clinicalSummary": "2-3 sentence objective overview of patient history and current status",
  "riskDrivers": ["bullet points from real vitals/history, empty array if none"],
  "suggestedWorkup": ["concise clinical follow-up questions or lab checks to consider"],
  "followUpFocus": "Primary focus for this consultation"
}
Patient Record JSON:\n${JSON.stringify(clinicalContext)}`;

        const result = await model.generateContent(prompt);
        const raw = result.response.text().trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
        const parsed = JSON.parse(raw);

        res.status(200).json({
          success: true,
          data: {
            source: 'GEMINI_CLINICAL_AI',
            clinicalSummary: parsed.clinicalSummary || vitalsAnalysis?.summaryText || 'Chart reviewed.',
            riskDrivers: Array.isArray(parsed.riskDrivers) ? parsed.riskDrivers : [],
            suggestedWorkup: Array.isArray(parsed.suggestedWorkup) ? parsed.suggestedWorkup : [],
            followUpFocus: parsed.followUpFocus || 'Review symptom progression and medication adherence.',
            dataPoints: {
              vitalsLogged: vitalLogs.length,
              prescriptionsCount: prescriptions.length,
              visitsCount: appointments.length,
            },
          },
        });
        return;
      } catch (aiErr) {
        console.warn('[Doctor AI Brief] Falling back to deterministic VitalsAiService:', aiErr);
      }
    }

    // Deterministic clinical brief purely from verified PostgreSQL rows
    res.status(200).json({
      success: true,
      data: {
        source: 'VITALS_TREND_ENGINE',
        clinicalSummary:
          vitalsAnalysis?.summaryText ||
          `${patient.name} has ${appointments.length} recorded visit(s) and ${prescriptions.length} prior prescription(s). ${
            vitalLogs.length === 0 ? 'No home vital logs recorded yet.' : ''
          }`.trim(),
        riskDrivers: vitalsAnalysis?.alerts?.map((a) => `${a.title}: ${a.message}`) || [],
        suggestedWorkup: prescriptions[0]
          ? [`Review response to prior regimen for ${prescriptions[0].diagnosis}`]
          : ['Record baseline blood pressure, heart rate, and SpO2 during visit'],
        followUpFocus:
          vitalsAnalysis?.overallTrajectory === 'DETERIORATING'
            ? 'Prioritize vital deterioration assessment and medication adjustment.'
            : 'Assess current complaints and confirm ongoing care plan.',
        dataPoints: {
          vitalsLogged: vitalLogs.length,
          prescriptionsCount: prescriptions.length,
          visitsCount: appointments.length,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
