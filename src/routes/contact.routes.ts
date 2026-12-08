import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { verifyToken } from '../utils/jwt';
import { AuditAction } from '../services/audit.service';
import { resendClient } from '../services/email/resend.client';

const router = Router();

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: any) => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) {
      return true;
    }
    if (process.env.LOAD_TEST_KEY && req.headers['x-load-test-key'] === process.env.LOAD_TEST_KEY) {
      return true;
    }
    return false;
  },
  message: {
    success: false,
    message: 'Too many contact submissions from this IP. Please wait 15 minutes and try again.',
  },
});

const CONTACT_CATEGORIES = [
  'GENERAL',
  'APPOINTMENT',
  'PAYMENT',
  'TECHNICAL',
  'DOCTOR_ONBOARDING',
  'PRIVACY',
] as const;

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name (at least 2 characters)').max(100),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address').max(160),
  phone: z
    .string()
    .trim()
    .max(25)
    .optional()
    .or(z.literal('')),
  category: z.enum(CONTACT_CATEGORIES).default('GENERAL'),
  subject: z.string().trim().min(3, 'Please enter a short subject').max(140),
  message: z.string().trim().min(10, 'Please describe your issue in at least 10 characters').max(2000),
  website: z.string().max(200).optional(), // Anti-spam honeypot
});

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveOptionalUserId(req: Request): string | null {
  try {
    const bearerHeader = req.headers.authorization;
    let token = bearerHeader?.startsWith('Bearer ') ? bearerHeader.split(' ')[1]?.trim() : undefined;
    if (!token) {
      token = req.cookies?.curalink_access;
    }
    if (!token) return null;
    const payload = verifyToken(token);
    return payload?.id || null;
  } catch {
    return null;
  }
}

export function parseContactMetadata(record: {
  id: string;
  resourceId: string | null;
  metadata: string | null;
  createdAt: Date;
}) {
  let meta: Record<string, any> = {};
  if (record.metadata) {
    try {
      meta = JSON.parse(record.metadata);
    } catch {
      meta = {};
    }
  }
  return {
    id: record.id,
    ticketId: meta.ticketId || record.resourceId || record.id,
    name: meta.name || '',
    email: meta.email || '',
    phone: meta.phone || null,
    category: meta.category || 'GENERAL',
    subject: meta.subject || 'Support Inquiry',
    message: meta.message || '',
    status: meta.status || 'OPEN',
    submittedAt: meta.submittedAt || record.createdAt.toISOString(),
  };
}

/**
 * POST /api/contact
 * Public + optional authenticated Contact Us / Support ticket submission.
 * Persists ticket in PostgreSQL (AuditLog) and dispatches real emails via ResendClient.
 */
router.post('/', contactLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Invalid contact inquiry fields';
      res.status(400).json({
        success: false,
        message: firstError,
        errors: parsed.error.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      });
      return;
    }

    const { name, email, phone, category, subject, message, website } = parsed.data;

    // Anti-spam honeypot triggered: return neutral acknowledgement without storing or emailing
    if (website && website.trim().length > 0) {
      res.status(200).json({
        success: true,
        message: 'Thank you. Your inquiry has been received.',
        data: {
          ticketId: `CL-SUP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          submittedAt: new Date().toISOString(),
        },
      });
      return;
    }

    const userId = resolveOptionalUserId(req);
    const ticketId = `CL-SUP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const submittedAt = new Date().toISOString();

    const metadata = {
      ticketId,
      name,
      email,
      phone: phone || null,
      category,
      subject,
      message,
      status: 'OPEN',
      submittedAt,
    };

    const savedLog = await prisma.auditLog.create({
      data: {
        userId,
        action: AuditAction.CREATE,
        resource: 'CONTACT_INQUIRY',
        resourceId: ticketId,
        ipAddress: req.ip || null,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
        metadata: JSON.stringify(metadata),
      },
    });

    const supportInbox =
      process.env.SUPPORT_EMAIL?.trim() ||
      process.env.RESEND_FALLBACK_EMAIL?.trim() ||
      'sn343555@gmail.com';

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safePhone = phone ? escapeHtml(phone) : 'Not provided';
    const safeCategory = escapeHtml(category);
    const safeSubject = escapeHtml(subject);
    const safeMessage = escapeHtml(message).replace(/\n/g, '<br/>');

    const [supportEmailRes, userConfirmRes] = await Promise.all([
      resendClient
        .sendEmail({
          to: supportInbox,
          subject: `[CuraLink Support ${ticketId}] (${category}) ${subject}`,
          eventType: 'CONTACT_INQUIRY_ADMIN',
          idempotencyKey: `contact_admin_${ticketId}`,
          metadata: { ticketId, category, fromEmail: email },
          html: `
            <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #E2E8F0;border-radius:12px;color:#0F172A;">
              <h2 style="margin:0 0 8px;color:#006D77;">New CuraLink Support Inquiry</h2>
              <p style="margin:0 0 16px;font-size:13px;color:#475569;">Ticket ID: <strong>${ticketId}</strong> &bull; Category: <strong>${safeCategory}</strong></p>
              <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px;">
                <tr><td style="padding:6px 0;color:#64748B;width:110px;">Name</td><td style="padding:6px 0;font-weight:600;">${safeName}</td></tr>
                <tr><td style="padding:6px 0;color:#64748B;">Email</td><td style="padding:6px 0;">${safeEmail}</td></tr>
                <tr><td style="padding:6px 0;color:#64748B;">Phone</td><td style="padding:6px 0;">${safePhone}</td></tr>
                <tr><td style="padding:6px 0;color:#64748B;">Subject</td><td style="padding:6px 0;font-weight:600;">${safeSubject}</td></tr>
              </table>
              <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:14px;font-size:14px;line-height:1.6;">
                ${safeMessage}
              </div>
            </div>
          `,
          text: `Ticket: ${ticketId}\nCategory: ${category}\nFrom: ${name} <${email}> (${phone || 'No phone'})\nSubject: ${subject}\n\n${message}`,
        })
        .catch((err) => ({ success: false, status: 'FAILED' as const, error: err?.message })),
      resendClient
        .sendEmail({
          to: email,
          subject: `[${ticketId}] We received your CuraLink support request`,
          eventType: 'CONTACT_INQUIRY_RECEIPT',
          recipientId: userId || undefined,
          idempotencyKey: `contact_receipt_${ticketId}`,
          metadata: { ticketId, category },
          html: `
            <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #E2E8F0;border-radius:12px;color:#0F172A;">
              <h2 style="margin:0 0 8px;color:#006D77;">Hi ${safeName}, we&apos;ve received your message</h2>
              <p style="font-size:14px;line-height:1.6;color:#334155;">
                Your support ticket <strong>${ticketId}</strong> (${safeCategory}) is logged with our care operations team. We typically respond within 24 business hours.
              </p>
              <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:14px;margin:16px 0;font-size:13px;color:#334155;">
                <strong>Subject:</strong> ${safeSubject}<br/><br/>
                ${safeMessage}
              </div>
              <p style="font-size:12px;color:#64748B;">If this is a medical emergency, please contact emergency services (112 / 108 in India) immediately.</p>
            </div>
          `,
          text: `Hi ${name},\n\nWe received your CuraLink support inquiry (${ticketId}).\nSubject: ${subject}\n\nOur team will get back to you soon.`,
        })
        .catch((err) => ({ success: false, status: 'FAILED' as const, error: err?.message })),
    ]);

    res.status(201).json({
      success: true,
      message: 'Your inquiry has been submitted. Save your ticket ID for reference.',
      data: {
        id: savedLog.id,
        ticketId,
        category,
        subject,
        status: 'OPEN',
        submittedAt,
        emailStatus: {
          supportNotified: Boolean(supportEmailRes?.success),
          userConfirmed: Boolean(userConfirmRes?.success),
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/contact/my-tickets
 * Returns authenticated user's own Contact Us / Support submissions.
 */
router.get('/my-tickets', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const records = await prisma.auditLog.findMany({
      where: {
        userId: req.user!.id,
        resource: 'CONTACT_INQUIRY',
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    res.status(200).json({
      success: true,
      data: records.map(parseContactMetadata),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
