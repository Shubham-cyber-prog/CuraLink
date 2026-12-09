import prisma from '../lib/prisma';
import { AuditAction } from './audit.service';

export interface ConversationPreferencesState {
  muted: boolean;
  starred: boolean;
  blocked: boolean;
  blockedByMe: boolean;
  blockedByUserId: string | null;
  clearedAt: string | null;
}

const DEFAULT_PREFS: ConversationPreferencesState = {
  muted: false,
  starred: false,
  blocked: false,
  blockedByMe: false,
  blockedByUserId: null,
  clearedAt: null,
};

function safeParseJson(raw?: string | null): Record<string, any> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export class ChatPreferencesService {
  /**
   * Resolve muted, starred, clearedAt (per user) and blocked state (shared per appointmentId)
   * across a batch of appointmentIds using AuditLog without altering DB schema.
   */
  async getStatesForAppointments(
    appointmentIds: string[],
    viewerId: string
  ): Promise<Map<string, ConversationPreferencesState>> {
    const result = new Map<string, ConversationPreferencesState>();
    for (const id of appointmentIds) {
      result.set(id, { ...DEFAULT_PREFS });
    }

    if (appointmentIds.length === 0 || !prisma.auditLog?.findMany) {
      return result;
    }

    const [prefLogs, blockLogs] = await Promise.all([
      prisma.auditLog
        .findMany({
          where: {
            userId: viewerId,
            resource: 'CHAT_PREFERENCE',
            resourceId: { in: appointmentIds },
          },
          orderBy: { createdAt: 'asc' },
          take: 500,
        })
        .catch(() => []),
      prisma.auditLog
        .findMany({
          where: {
            resource: 'CHAT_BLOCK',
            resourceId: { in: appointmentIds },
          },
          orderBy: { createdAt: 'asc' },
          take: 500,
        })
        .catch(() => []),
    ]);

    for (const log of prefLogs) {
      const apptId = log.resourceId;
      if (!apptId) continue;
      const entry = result.get(apptId);
      if (!entry) continue;
      const meta = safeParseJson(log.metadata);
      if (typeof meta.muted === 'boolean') entry.muted = meta.muted;
      if (typeof meta.starred === 'boolean') entry.starred = meta.starred;
      if (typeof meta.clearedAt === 'string' && meta.clearedAt) {
        if (!entry.clearedAt || meta.clearedAt > entry.clearedAt) {
          entry.clearedAt = meta.clearedAt;
        }
      }
    }

    for (const log of blockLogs) {
      const apptId = log.resourceId;
      if (!apptId) continue;
      const entry = result.get(apptId);
      if (!entry) continue;
      const meta = safeParseJson(log.metadata);
      if (typeof meta.blocked === 'boolean') {
        entry.blocked = meta.blocked;
        entry.blockedByUserId = meta.blocked ? (meta.blockedBy || log.userId || null) : null;
        entry.blockedByMe = Boolean(entry.blocked && entry.blockedByUserId === viewerId);
      }
    }

    return result;
  }

  async getStateForAppointment(
    appointmentId: string,
    viewerId: string
  ): Promise<ConversationPreferencesState> {
    const map = await this.getStatesForAppointments([appointmentId], viewerId);
    return map.get(appointmentId) || { ...DEFAULT_PREFS };
  }

  async updateUserPreferences(
    appointmentId: string,
    viewerId: string,
    patch: { muted?: boolean; starred?: boolean }
  ): Promise<ConversationPreferencesState> {
    const current = await this.getStateForAppointment(appointmentId, viewerId);
    const nextMuted = typeof patch.muted === 'boolean' ? patch.muted : current.muted;
    const nextStarred = typeof patch.starred === 'boolean' ? patch.starred : current.starred;

    await prisma.auditLog.create({
      data: {
        userId: viewerId,
        action: AuditAction.UPDATE,
        resource: 'CHAT_PREFERENCE',
        resourceId: appointmentId,
        metadata: JSON.stringify({
          muted: nextMuted,
          starred: nextStarred,
          clearedAt: current.clearedAt,
        }),
      },
    });

    return {
      ...current,
      muted: nextMuted,
      starred: nextStarred,
    };
  }

  async clearChatForUser(
    appointmentId: string,
    viewerId: string
  ): Promise<ConversationPreferencesState> {
    const current = await this.getStateForAppointment(appointmentId, viewerId);
    const clearedAt = new Date().toISOString();

    await prisma.auditLog.create({
      data: {
        userId: viewerId,
        action: AuditAction.UPDATE,
        resource: 'CHAT_PREFERENCE',
        resourceId: appointmentId,
        metadata: JSON.stringify({
          muted: current.muted,
          starred: current.starred,
          clearedAt,
        }),
      },
    });

    return {
      ...current,
      clearedAt,
    };
  }

  async setBlockState(
    appointmentId: string,
    viewerId: string,
    blocked: boolean
  ): Promise<{ state: ConversationPreferencesState; error?: string }> {
    const current = await this.getStateForAppointment(appointmentId, viewerId);

    // Prevent a blocked user from unblocking themselves if the other party placed the block
    if (!blocked && current.blocked && current.blockedByUserId && current.blockedByUserId !== viewerId) {
      return {
        state: current,
        error: 'Only the participant who blocked this conversation can unblock it.',
      };
    }

    await prisma.auditLog.create({
      data: {
        userId: viewerId,
        action: AuditAction.UPDATE,
        resource: 'CHAT_BLOCK',
        resourceId: appointmentId,
        metadata: JSON.stringify({
          blocked,
          blockedBy: blocked ? viewerId : null,
          updatedAt: new Date().toISOString(),
        }),
      },
    });

    return {
      state: {
        ...current,
        blocked,
        blockedByUserId: blocked ? viewerId : null,
        blockedByMe: blocked,
      },
    };
  }
}

export const chatPreferencesService = new ChatPreferencesService();
