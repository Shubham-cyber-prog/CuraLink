import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { verifyToken } from '../utils/jwt';
import { Role } from '../types/role';

export interface PeerPresence {
  peerId: string;
  userId: string;
  name: string;
  role: 'DOCTOR' | 'PATIENT' | 'ADMIN';
  micOn: boolean;
  cameraOn: boolean;
  isScreenSharing: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface QueuedSignal {
  id: string;
  type: string;
  fromPeerId: string;
  fromUserId: string;
  fromName: string;
  fromRole: string;
  payload: any;
  createdAt: number;
}

export interface RoomTokenPayload {
  id: string;
  email: string;
  role: string;
  name?: string;
  appointmentId: string;
  purpose: 'consultation_ws';
}

const STALE_PEER_MS = 45_000;
const STALE_SIGNAL_MS = 60_000;

export class SignalingService {
  private rooms = new Map<string, Map<string, PeerPresence>>();
  private signalQueues = new Map<string, Map<string, QueuedSignal[]>>();

  generateRoomToken(input: {
    id: string;
    email: string;
    role: string;
    name?: string;
    appointmentId: string;
  }): string {
    return jwt.sign(
      {
        id: input.id,
        email: input.email,
        role: input.role,
        name: input.name,
        appointmentId: input.appointmentId,
        purpose: 'consultation_ws',
      },
      env.JWT_SECRET,
      { expiresIn: '4h' }
    );
  }

  verifyRoomToken(token: string): {
    id: string;
    email: string;
    role: string;
    name?: string;
    appointmentId?: string;
  } {
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as Partial<RoomTokenPayload>;
      if (decoded && decoded.id && decoded.role && decoded.purpose === 'consultation_ws') {
        return {
          id: decoded.id,
          email: decoded.email || '',
          role: decoded.role,
          name: decoded.name,
          appointmentId: decoded.appointmentId,
        };
      }
    } catch {
      // Fallback to standard access token check below
    }

    const accessDecoded = verifyToken(token);
    return {
      id: accessDecoded.id,
      email: accessDecoded.email,
      role: accessDecoded.role,
    };
  }

  async checkRoomAccess(
    appointmentId: string,
    userId: string,
    userRole: string
  ): Promise<{ allowed: boolean; isDoctor: boolean; isPatient: boolean; displayName: string }> {
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        user: { select: { id: true, name: true } },
        doctor: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!appointment) {
      return { allowed: false, isDoctor: false, isPatient: false, displayName: 'Guest' };
    }

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId },
    });
    const doctorIds = [userId];
    if (doctorProfile) doctorIds.push(doctorProfile.id);

    const isPatient = appointment.userId === userId;
    const isDoctor =
      doctorIds.includes(appointment.doctorId) ||
      Boolean(
        appointment.doctor &&
          (appointment.doctor.userId === userId || appointment.doctor.id === doctorProfile?.id)
      );
    const isAdmin = userRole === Role.ADMIN;

    if (!isPatient && !isDoctor && !isAdmin) {
      return { allowed: false, isDoctor: false, isPatient: false, displayName: 'Unauthorized' };
    }

    let displayName = 'Participant';
    if (isDoctor) {
      const rawName = appointment.doctor?.user?.name || 'Clinician';
      displayName = rawName.startsWith('Dr.') ? rawName : `Dr. ${rawName}`;
    } else if (isPatient) {
      displayName = appointment.user?.name || 'Patient';
    } else {
      displayName = 'Clinical Admin';
    }

    return { allowed: true, isDoctor, isPatient, displayName };
  }

  private pruneStalePeers(appointmentId: string): Map<string, PeerPresence> {
    let room = this.rooms.get(appointmentId);
    if (!room) {
      room = new Map<string, PeerPresence>();
      this.rooms.set(appointmentId, room);
      return room;
    }

    const now = Date.now();
    for (const [peerId, peer] of room.entries()) {
      if (now - peer.lastSeenAt > STALE_PEER_MS) {
        room.delete(peerId);
      }
    }
    return room;
  }

  upsertPeer(
    appointmentId: string,
    peer: Omit<PeerPresence, 'joinedAt' | 'lastSeenAt'> & { joinedAt?: number }
  ): PeerPresence {
    const room = this.pruneStalePeers(appointmentId);
    const existing = room.get(peer.peerId);
    const now = Date.now();
    const record: PeerPresence = {
      ...peer,
      joinedAt: existing?.joinedAt ?? peer.joinedAt ?? now,
      lastSeenAt: now,
    };
    room.set(peer.peerId, record);
    return record;
  }

  updatePeerMedia(
    appointmentId: string,
    peerId: string,
    media: { micOn?: boolean; cameraOn?: boolean; isScreenSharing?: boolean }
  ): PeerPresence | null {
    const room = this.rooms.get(appointmentId);
    if (!room) return null;
    const peer = room.get(peerId);
    if (!peer) return null;

    if (typeof media.micOn === 'boolean') peer.micOn = media.micOn;
    if (typeof media.cameraOn === 'boolean') peer.cameraOn = media.cameraOn;
    if (typeof media.isScreenSharing === 'boolean') peer.isScreenSharing = media.isScreenSharing;
    peer.lastSeenAt = Date.now();
    room.set(peerId, peer);
    return peer;
  }

  touchPeer(appointmentId: string, peerId: string): void {
    const room = this.rooms.get(appointmentId);
    const peer = room?.get(peerId);
    if (peer) {
      peer.lastSeenAt = Date.now();
    }
  }

  removePeer(appointmentId: string, peerId: string): void {
    const room = this.rooms.get(appointmentId);
    if (room) {
      room.delete(peerId);
      if (room.size === 0) {
        this.rooms.delete(appointmentId);
        this.signalQueues.delete(appointmentId);
      }
    }
    const queueMap = this.signalQueues.get(appointmentId);
    queueMap?.delete(peerId);
  }

  getPeers(appointmentId: string, excludePeerId?: string): PeerPresence[] {
    const room = this.pruneStalePeers(appointmentId);
    const list: PeerPresence[] = [];
    for (const peer of room.values()) {
      if (!excludePeerId || peer.peerId !== excludePeerId) {
        list.push(peer);
      }
    }
    return list;
  }

  enqueueSignal(
    appointmentId: string,
    input: {
      targetPeerId?: string;
      type: string;
      fromPeerId: string;
      fromUserId: string;
      fromName: string;
      fromRole: string;
      payload: any;
    }
  ): void {
    const peers = this.getPeers(appointmentId, input.fromPeerId);
    let roomQueues = this.signalQueues.get(appointmentId);
    if (!roomQueues) {
      roomQueues = new Map<string, QueuedSignal[]>();
      this.signalQueues.set(appointmentId, roomQueues);
    }

    const envelope: QueuedSignal = {
      id: crypto.randomBytes(6).toString('hex'),
      type: input.type,
      fromPeerId: input.fromPeerId,
      fromUserId: input.fromUserId,
      fromName: input.fromName,
      fromRole: input.fromRole,
      payload: input.payload,
      createdAt: Date.now(),
    };

    const targets = input.targetPeerId
      ? peers.filter((p) => p.peerId === input.targetPeerId)
      : peers;

    for (const target of targets) {
      const q = roomQueues.get(target.peerId) || [];
      const cutoff = Date.now() - STALE_SIGNAL_MS;
      const pruned = q.filter((item) => item.createdAt >= cutoff);
      pruned.push(envelope);
      roomQueues.set(target.peerId, pruned);
    }
  }

  drainSignals(appointmentId: string, peerId: string): QueuedSignal[] {
    const roomQueues = this.signalQueues.get(appointmentId);
    if (!roomQueues) return [];
    const signals = roomQueues.get(peerId) || [];
    roomQueues.set(peerId, []);
    return signals;
  }
}

export const signalingService = new SignalingService();
