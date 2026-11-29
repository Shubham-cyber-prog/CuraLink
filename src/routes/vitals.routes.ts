import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { aiLimiter } from '../middleware/rate-limit.middleware';
import { VitalsAiService } from '../services/vitals-ai.service';
import {
  extractVitalsFromImage,
  extractVitalsFromAudio,
  parseVitalsFromVoiceInput,
} from '../services/vitals-capture.service';
import { Role } from '../types/role';
import { validateRequest } from '../middleware/validate.middleware';
import { createVitalLogSchema } from '../validators/vitals.validator';
import { parsePaginationParams, buildPaginatedResponse } from '../validators/pagination.validator';

const router = Router();

// Protect all vitals routes with authentication
router.use(authenticate);

/**
 * POST /api/vitals
 * Log new patient vital reading
 */
router.post(
  '/',
  validateRequest({ body: createVitalLogSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const {
        systolicBp,
        diastolicBp,
        bloodGlucose,
        glucoseType = 'FASTING',
        weight,
        heartRate,
        spO2,
        temperature,
        notes,
        recordedAt,
      } = req.body;

      const newLog = await (prisma as any).vitalLog.create({
        data: {
          userId,
          systolicBp: systolicBp != null ? Number(systolicBp) : null,
          diastolicBp: diastolicBp != null ? Number(diastolicBp) : null,
          bloodGlucose: bloodGlucose != null ? Number(bloodGlucose) : null,
          glucoseType,
          weight: weight != null ? Number(weight) : null,
          heartRate: heartRate != null ? Number(heartRate) : null,
          spO2: spO2 != null ? Number(spO2) : null,
          temperature: temperature != null ? Number(temperature) : null,
          notes: notes || null,
          recordedAt: recordedAt ? new Date(recordedAt) : new Date(),
        },
      });

    // Run AI analysis on recent logs to provide immediate trend feedback
    const recentLogs = await (prisma as any).vitalLog.findMany({
      where: { userId },
      orderBy: { recordedAt: 'asc' },
      take: 60,
    });

    const aiReport = VitalsAiService.analyzeVitals(recentLogs);

    res.status(201).json({
      success: true,
      message: 'Vital record saved successfully.',
      data: {
        vital: newLog,
        aiFeedback: {
          overallTrajectory: aiReport.overallTrajectory,
          activeAlerts: aiReport.alerts,
          summaryText: aiReport.summaryText,
          summaryTextHindi: aiReport.summaryTextHindi,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/vitals
 * Get chronological vital logs for current user
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { days } = req.query;
    const { limit, page, cursor, skip } = parsePaginationParams(req.query);

    let dateFilter: any = {};
    if (days && days !== 'all') {
      const numDays = parseInt(String(days)) || 30;
      const cutoff = new Date(Date.now() - numDays * 24 * 60 * 60 * 1000);
      dateFilter = { recordedAt: { gte: cutoff } };
    }

    const where = {
      userId,
      ...dateFilter,
    };

    const [total, vitals] = await Promise.all([
      (prisma as any).vitalLog.count({ where }),
      (prisma as any).vitalLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
        take: limit + 1,
      }),
    ]);

    res.status(200).json({
      success: true,
      ...buildPaginatedResponse(vitals, total, limit, page),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/vitals/trends
 * Formatted time-series dataset ready for SVG/Canvas graphing
 */
/**
 * POST /api/vitals/extract-from-image
 * Extract vital readings from a photo of a home medical device (BP cuff, glucometer,
 * pulse oximeter, thermometer, scale, or smartwatch screen) using Gemini Multimodal Vision.
 */
router.post('/extract-from-image', aiLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { imageBase64, mimeType } = req.body || {};
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide an imageBase64 string of your monitor display.',
      });
    }

    const result = await extractVitalsFromImage(
      imageBase64,
      typeof mimeType === 'string' ? mimeType : undefined
    );

    if ('error' in result) {
      return res.status(result.status).json({
        success: false,
        message: result.error,
      });
    }

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/vitals/parse-voice
 * Parse natural English or Hinglish spoken vitals text into structured readings.
 */
router.post('/parse-voice', aiLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { transcript } = req.body || {};
    if (typeof transcript !== 'string' || !transcript.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please speak or enter vitals text to parse.',
      });
    }

    if (transcript.length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Transcript is too long (max 1000 characters).',
      });
    }

    const result = await parseVitalsFromVoiceInput(transcript);
    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/vitals/extract-from-audio
 * Transcribe & extract vitals directly from spoken audio recordings (works on any browser/mobile).
 */
router.post('/extract-from-audio', aiLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { audioBase64, mimeType } = req.body || {};
    if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please record an audio clip of your readings first.',
      });
    }

    const result = await extractVitalsFromAudio(
      audioBase64,
      typeof mimeType === 'string' ? mimeType : undefined
    );

    if ('error' in result) {
      return res.status(result.status).json({
        success: false,
        message: result.error,
      });
    }

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/trends', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { days = '30' } = req.query;
    const parsedPagination = parsePaginationParams(req.query);
    const limit = req.query.limit
      ? parsedPagination.limit
      : Math.min(200, Math.max(parsedPagination.limit, 100));
    const { page, cursor } = parsedPagination;
    const skip = req.query.limit ? parsedPagination.skip : (page - 1) * limit;

    let dateFilter: any = {};
    if (days !== 'all') {
      const numDays = parseInt(String(days)) || 30;
      const cutoff = new Date(Date.now() - numDays * 24 * 60 * 60 * 1000);
      dateFilter = { recordedAt: { gte: cutoff } };
    }

    const where = {
      userId,
      ...dateFilter,
    };

    const [total, rawLogs] = await Promise.all([
      (prisma as any).vitalLog.count({ where }),
      (prisma as any).vitalLog.findMany({
        where,
        orderBy: { recordedAt: 'asc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
        take: limit + 1,
      }),
    ]);

    // Format for charting
    const trendPoints = rawLogs.map((log: any) => {
      const d = new Date(log.recordedAt);
      const dateLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return {
        id: log.id,
        date: dateLabel,
        isoDate: d.toISOString(),
        timestamp: d.getTime(),
        bloodGlucose: log.bloodGlucose,
        glucoseType: log.glucoseType,
        systolicBp: log.systolicBp,
        diastolicBp: log.diastolicBp,
        weight: log.weight,
        heartRate: log.heartRate,
        spO2: log.spO2,
        temperature: log.temperature,
        notes: log.notes,
      };
    });

    const aiReport = VitalsAiService.analyzeVitals(rawLogs);
    const paginated = buildPaginatedResponse(trendPoints, total, limit, page);

    res.status(200).json({
      success: true,
      data: paginated.data,
      total: paginated.total,
      nextCursor: paginated.nextCursor,
      timeSeries: paginated.data,
      insights: aiReport,
      overallTrajectory: aiReport.overallTrajectory,
      alerts: aiReport.alerts,
      summaryText: aiReport.summaryText,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/vitals/ai-insights
 * Detailed AI deterioration report and active clinical alerts
 */
router.get('/ai-insights', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;

    const logs = await (prisma as any).vitalLog.findMany({
      where: { userId },
      orderBy: { recordedAt: 'asc' },
      take: 90,
    });

    const aiReport = VitalsAiService.analyzeVitals(logs);

    res.status(200).json({
      success: true,
      data: aiReport,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/vitals/patient/:patientId
 * Doctor endpoint: retrieve a patient's longitudinal vital trends and AI alerts
 */
router.get('/patient/:patientId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = String(req.params.patientId);
    const requestingUser = req.user!;
    if (requestingUser.role === Role.PATIENT && requestingUser.id !== patientId) {
      res.status(403).json({ success: false, message: 'You are not authorized to view another patient\'s vitals.' });
      return;
    }

    if (requestingUser.role === Role.DOCTOR) {
      const doctorProfile = await prisma.doctorProfile.findUnique({
        where: { userId: requestingUser.id },
      });
      const doctorIds = [requestingUser.id];
      if (doctorProfile) doctorIds.push(doctorProfile.id);

      const hasConsultation = await prisma.appointment.findFirst({
        where: {
          userId: patientId,
          doctorId: { in: doctorIds },
        },
      });

      if (!hasConsultation) {
        res.status(403).json({
          success: false,
          message: 'You are not authorized to access this patient\'s vitals because you have no clinical consultations with them.',
        });
        return;
      }
    }

    const { days = '30' } = req.query;

    let dateFilter: any = {};
    if (days !== 'all') {
      const numDays = parseInt(String(days)) || 30;
      const cutoff = new Date(Date.now() - numDays * 24 * 60 * 60 * 1000);
      dateFilter = { recordedAt: { gte: cutoff } };
    }

    const logs = await (prisma as any).vitalLog.findMany({
      where: {
        userId: patientId,
        ...dateFilter,
      },
      orderBy: { recordedAt: 'asc' },
    });

    const aiReport = VitalsAiService.analyzeVitals(logs);

    const trendPoints = logs.map((log: any) => {
      const d = new Date(log.recordedAt);
      return {
        id: log.id,
        date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        isoDate: d.toISOString(),
        timestamp: d.getTime(),
        bloodGlucose: log.bloodGlucose,
        systolicBp: log.systolicBp,
        diastolicBp: log.diastolicBp,
        weight: log.weight,
        heartRate: log.heartRate,
        spO2: log.spO2,
      };
    });

    res.status(200).json({
      success: true,
      data: {
        timeSeries: trendPoints,
        insights: aiReport,
        totalLogs: logs.length,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/vitals/:id
 * Remove an errant vital entry with ownership verification
 */
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const requestingUser = req.user!;

    const existingLog = await (prisma as any).vitalLog.findUnique({ where: { id } });
    if (!existingLog) {
      res.status(404).json({ success: false, message: 'Vital entry not found' });
      return;
    }

    if (existingLog.userId !== requestingUser.id && requestingUser.role !== Role.ADMIN) {
      res.status(403).json({ success: false, message: 'You are not authorized to delete this vital entry.' });
      return;
    }

    await (prisma as any).vitalLog.delete({ where: { id } });
    res.status(200).json({ success: true, message: 'Vital entry deleted' });
  } catch (error) {
    next(error);
  }
});

export default router;
