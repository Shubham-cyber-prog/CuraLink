import { Request, Response, NextFunction } from 'express';
import { consultationService } from '../services/consultation.service';
import { signalingService } from '../services/signaling.service';
import { broadcastToRoom } from '../lib/consultation-ws';
import { UnauthorizedError, ForbiddenError } from '../utils/errors';

export class ConsultationController {
  async getRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const appointmentId = String(req.params.appointmentId);
      const userRole = req.user.role;

      const roomData = await consultationService.getOrCreateConsultationRoom(
        req.user.id,
        userRole,
        appointmentId
      );

      res.status(200).json({
        success: true,
        message: 'Consultation room retrieved successfully',
        data: roomData,
      });
    } catch (error) {
      next(error);
    }
  }

  async getPresence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const appointmentId = String(req.params.appointmentId);
      const access = await signalingService.checkRoomAccess(appointmentId, req.user.id, req.user.role);
      if (!access.allowed) {
        throw new ForbiddenError('Not authorized to check room presence');
      }

      const peers = signalingService.getPeers(appointmentId);
      res.status(200).json({
        success: true,
        data: {
          appointmentId,
          peers,
          participantCount: peers.length,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async postSignal(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const appointmentId = String(req.params.appointmentId);
      const access = await signalingService.checkRoomAccess(appointmentId, req.user.id, req.user.role);
      if (!access.allowed) {
        throw new ForbiddenError('Not authorized to signal in this room');
      }

      const { peerId, type, targetPeerId, payload, micOn, cameraOn, isScreenSharing } = req.body || {};
      if (!peerId || typeof peerId !== 'string') {
        res.status(400).json({ success: false, message: 'peerId is required' });
        return;
      }

      const role: 'DOCTOR' | 'PATIENT' | 'ADMIN' = access.isDoctor
        ? 'DOCTOR'
        : access.isPatient
        ? 'PATIENT'
        : 'ADMIN';

      if (type === 'join' || type === 'heartbeat' || type === 'media-state') {
        const presence = signalingService.upsertPeer(appointmentId, {
          peerId,
          userId: req.user.id,
          name: access.displayName,
          role,
          micOn: typeof micOn === 'boolean' ? micOn : true,
          cameraOn: typeof cameraOn === 'boolean' ? cameraOn : true,
          isScreenSharing: Boolean(isScreenSharing),
        });

        if (type === 'join') {
          broadcastToRoom(appointmentId, { type: 'peer-joined', peer: presence }, { excludePeerId: peerId });
        } else if (type === 'media-state') {
          broadcastToRoom(
            appointmentId,
            {
              type: 'media-state',
              peerId,
              micOn: presence.micOn,
              cameraOn: presence.cameraOn,
              isScreenSharing: presence.isScreenSharing,
            },
            { excludePeerId: peerId }
          );
        }

        res.status(200).json({
          success: true,
          data: {
            peers: signalingService.getPeers(appointmentId, peerId),
            signals: signalingService.drainSignals(appointmentId, peerId),
          },
        });
        return;
      }

      if (type === 'leave') {
        signalingService.removePeer(appointmentId, peerId);
        broadcastToRoom(appointmentId, { type: 'peer-left', peerId });
        res.status(200).json({ success: true });
        return;
      }

      signalingService.touchPeer(appointmentId, peerId);
      signalingService.enqueueSignal(appointmentId, {
        targetPeerId: typeof targetPeerId === 'string' ? targetPeerId : undefined,
        type: String(type || 'signal'),
        fromPeerId: peerId,
        fromUserId: req.user.id,
        fromName: access.displayName,
        fromRole: role,
        payload: payload || req.body,
      });

      broadcastToRoom(
        appointmentId,
        {
          type: String(type),
          peerId,
          fromPeerId: peerId,
          fromName: access.displayName,
          fromRole: role,
          ...(payload || {}),
        },
        {
          excludePeerId: peerId,
          targetPeerId: typeof targetPeerId === 'string' ? targetPeerId : undefined,
        }
      );

      res.status(200).json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  async getSignals(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const appointmentId = String(req.params.appointmentId);
      const peerId = String(req.query.peerId || '');
      const access = await signalingService.checkRoomAccess(appointmentId, req.user.id, req.user.role);
      if (!access.allowed) {
        throw new ForbiddenError('Not authorized to poll room signals');
      }

      if (peerId) {
        signalingService.touchPeer(appointmentId, peerId);
      }

      res.status(200).json({
        success: true,
        data: {
          peers: signalingService.getPeers(appointmentId, peerId || undefined),
          signals: peerId ? signalingService.drainSignals(appointmentId, peerId) : [],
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

      const appointmentId = String(req.params.appointmentId);
      const userRole = req.user.role;

      const updatedAppointment = await consultationService.completeConsultation(
        req.user.id,
        userRole,
        appointmentId
      );

      res.status(200).json({
        success: true,
        message: 'Consultation marked as completed',
        data: updatedAppointment,
      });
    } catch (error) {
      next(error);
    }
  }
}

export const consultationController = new ConsultationController();
