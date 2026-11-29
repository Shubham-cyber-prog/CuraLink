import crypto from 'crypto';
import prisma from '../lib/prisma';
import { NotFoundError } from '../utils/errors';

export interface VideoRoomResult {
  roomName: string;
  roomUrl: string;
  provider: 'CURALINK_WEBRTC';
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export class VideoService {
  private get appBaseUrl(): string {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  }

  /**
   * Standard low-latency ICE/STUN servers for encrypted peer-to-peer WebRTC connections.
   */
  getIceServers(): IceServerConfig[] {
    return [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ];
  }

  /**
   * Generates a unique, collision-resistant room name for CuraLink Native WebRTC Telehealth,
   * stores it on the Appointment record in the database, and returns the direct consultation URL.
   * No external login or third-party moderator gate required.
   */
  async generateRoomName(appointmentId: string): Promise<VideoRoomResult> {
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
    });

    if (!appointment) {
      throw new NotFoundError('Appointment not found');
    }

    const nativeRoomUrl = `${this.appBaseUrl}/consultation/${appointmentId}`;

    // Reuse existing roomName if already set and valid
    if (appointment.roomName && appointment.roomName.startsWith('curalink-')) {
      if (appointment.roomUrl !== nativeRoomUrl) {
        await prisma.appointment.update({
          where: { id: appointmentId },
          data: { roomUrl: nativeRoomUrl },
        });
      }
      return {
        roomName: appointment.roomName,
        roomUrl: nativeRoomUrl,
        provider: 'CURALINK_WEBRTC',
      };
    }

    // Generate unique, hard-to-guess room name (alphanumeric + hyphens)
    const cleanId = appointmentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const randomSuffix = crypto.randomBytes(6).toString('hex');
    const roomName = `curalink-${cleanId}-${randomSuffix}`;

    // Persist to Appointment in database
    await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        roomName,
        roomUrl: nativeRoomUrl,
      },
    });

    return {
      roomName,
      roomUrl: nativeRoomUrl,
      provider: 'CURALINK_WEBRTC',
    };
  }

  /**
   * Alias for generateRoomName to support existing callers
   */
  async createRoom(appointmentId: string): Promise<VideoRoomResult> {
    return this.generateRoomName(appointmentId);
  }
}

export const videoService = new VideoService();
