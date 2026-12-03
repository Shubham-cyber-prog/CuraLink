import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { signalingService, PeerPresence } from '../services/signaling.service';

interface ConnectedSocketPeer {
  ws: WebSocket;
  presence: PeerPresence;
  appointmentId: string;
  isAlive: boolean;
}

const roomSockets = new Map<string, Map<string, ConnectedSocketPeer>>();

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

function sendJson(ws: WebSocket, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

export function broadcastToRoom(
  appointmentId: string,
  payload: unknown,
  options?: { excludePeerId?: string; targetPeerId?: string }
): void {
  const peers = roomSockets.get(appointmentId);
  if (!peers) return;

  for (const [peerId, client] of peers.entries()) {
    if (options?.excludePeerId && peerId === options.excludePeerId) continue;
    if (options?.targetPeerId && peerId !== options.targetPeerId) continue;
    sendJson(client.ws, payload);
  }
}

/**
 * Forward a room signal via WebSocket to connected peers AND bridge to HTTP-fallback
 * signal queues for peers temporarily polling via REST so events like Hand Raise never drop.
 */
function dispatchRoomSignal(
  appointmentId: string,
  fromPeerId: string,
  fromPresence: PeerPresence,
  type: string,
  wsPayload: Record<string, unknown>,
  fallbackPayload: Record<string, unknown>,
  targetPeerId?: string
): void {
  broadcastToRoom(appointmentId, wsPayload, {
    excludePeerId: fromPeerId,
    targetPeerId,
  });

  const openWsPeers = roomSockets.get(appointmentId);
  const allPeers = signalingService.getPeers(appointmentId, fromPeerId);

  for (const peer of allPeers) {
    if (targetPeerId && peer.peerId !== targetPeerId) continue;
    const sockPeer = openWsPeers?.get(peer.peerId);
    if (sockPeer && sockPeer.ws.readyState === WebSocket.OPEN) {
      continue; // Already delivered over WebSocket
    }
    signalingService.enqueueSignal(appointmentId, {
      targetPeerId: peer.peerId,
      type,
      fromPeerId,
      fromUserId: fromPresence.userId,
      fromName: fromPresence.name,
      fromRole: fromPresence.role,
      payload: fallbackPayload,
    });
  }
}

export function initConsultationWebSocketServer(_server?: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', async (ws, req) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const appointmentId = reqUrl.searchParams.get('appointmentId') || '';
      const requestedPeerId = reqUrl.searchParams.get('peerId') || '';
      const queryToken = reqUrl.searchParams.get('token') || '';
      const micOn = reqUrl.searchParams.get('mic') !== 'false';
      const cameraOn = reqUrl.searchParams.get('cam') !== 'false';

      const cookies = parseCookies(req.headers.cookie);
      const token = queryToken || cookies['curalink_access'];

      if (!appointmentId || !token) {
        sendJson(ws, { type: 'error', message: 'Missing consultation room authorization.' });
        ws.close(4001, 'Unauthorized');
        return;
      }

      const decoded = signalingService.verifyRoomToken(token);
      if (decoded.appointmentId && decoded.appointmentId !== appointmentId) {
        sendJson(ws, { type: 'error', message: 'Room token mismatch.' });
        ws.close(4003, 'Forbidden');
        return;
      }

      const access = await signalingService.checkRoomAccess(appointmentId, decoded.id, decoded.role);
      if (!access.allowed) {
        sendJson(ws, { type: 'error', message: 'You are not authorized to access this consultation room.' });
        ws.close(4003, 'Forbidden');
        return;
      }

      const peerId =
        requestedPeerId && /^[a-zA-Z0-9_-]{4,64}$/.test(requestedPeerId)
          ? requestedPeerId
          : `${decoded.id}_${crypto.randomBytes(4).toString('hex')}`;

      const peerRole: 'DOCTOR' | 'PATIENT' | 'ADMIN' = access.isDoctor
        ? 'DOCTOR'
        : access.isPatient
        ? 'PATIENT'
        : 'ADMIN';

      const presence = signalingService.upsertPeer(appointmentId, {
        peerId,
        userId: decoded.id,
        name: decoded.name || access.displayName,
        role: peerRole,
        micOn,
        cameraOn,
        isScreenSharing: false,
      });

      let peersMap = roomSockets.get(appointmentId);
      if (!peersMap) {
        peersMap = new Map<string, ConnectedSocketPeer>();
        roomSockets.set(appointmentId, peersMap);
      }

      const clientRecord: ConnectedSocketPeer = {
        ws,
        presence,
        appointmentId,
        isAlive: true,
      };
      peersMap.set(peerId, clientRecord);

      // Send welcome + current remote peers to this newly joined participant
      const existingPeers = signalingService.getPeers(appointmentId, peerId);
      sendJson(ws, {
        type: 'welcome',
        peerId,
        self: presence,
        peers: existingPeers,
      });

      // Notify existing peers that this participant joined
      broadcastToRoom(
        appointmentId,
        {
          type: 'peer-joined',
          peer: presence,
        },
        { excludePeerId: peerId }
      );

      ws.on('pong', () => {
        clientRecord.isAlive = true;
        signalingService.touchPeer(appointmentId, peerId);
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg || typeof msg.type !== 'string') return;

          signalingService.touchPeer(appointmentId, peerId);

          if (msg.type === 'ping') {
            clientRecord.isAlive = true;
            sendJson(ws, { type: 'pong', ts: Date.now() });
            return;
          }

          if (msg.type === 'media-state') {
            const updated = signalingService.updatePeerMedia(appointmentId, peerId, {
              micOn: typeof msg.micOn === 'boolean' ? msg.micOn : undefined,
              cameraOn: typeof msg.cameraOn === 'boolean' ? msg.cameraOn : undefined,
              isScreenSharing: typeof msg.isScreenSharing === 'boolean' ? msg.isScreenSharing : undefined,
            });
            if (updated) {
              clientRecord.presence = updated;
              dispatchRoomSignal(
                appointmentId,
                peerId,
                presence,
                'media-state',
                {
                  type: 'media-state',
                  peerId,
                  micOn: updated.micOn,
                  cameraOn: updated.cameraOn,
                  isScreenSharing: updated.isScreenSharing,
                },
                {
                  peerId,
                  micOn: updated.micOn,
                  cameraOn: updated.cameraOn,
                  isScreenSharing: updated.isScreenSharing,
                }
              );
            }
            return;
          }

          if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice-candidate' || msg.type === 'renegotiate') {
            const target = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : undefined;
            dispatchRoomSignal(
              appointmentId,
              peerId,
              presence,
              msg.type,
              {
                type: msg.type,
                fromPeerId: peerId,
                fromName: presence.name,
                fromRole: presence.role,
                sdp: msg.sdp,
                candidate: msg.candidate,
              },
              {
                sdp: msg.sdp,
                candidate: msg.candidate,
              },
              target
            );
            return;
          }

          if (msg.type === 'chat' && typeof msg.content === 'string' && msg.content.trim()) {
            const chatId = msg.id || crypto.randomBytes(6).toString('hex');
            const trimmedContent = msg.content.trim().slice(0, 2000);
            const createdAt = msg.createdAt || new Date().toISOString();
            dispatchRoomSignal(
              appointmentId,
              peerId,
              presence,
              'chat',
              {
                type: 'chat',
                id: chatId,
                fromPeerId: peerId,
                fromUserId: presence.userId,
                fromName: presence.name,
                fromRole: presence.role,
                content: trimmedContent,
                createdAt,
              },
              {
                id: chatId,
                content: trimmedContent,
                createdAt,
              }
            );
            return;
          }

          if (msg.type === 'reaction' && typeof msg.reaction === 'string') {
            const reactionText = msg.reaction.slice(0, 64);
            const handRaised = typeof msg.handRaised === 'boolean' ? msg.handRaised : undefined;
            dispatchRoomSignal(
              appointmentId,
              peerId,
              presence,
              'reaction',
              {
                type: 'reaction',
                peerId,
                fromPeerId: peerId,
                fromName: presence.name,
                fromRole: presence.role,
                reaction: reactionText,
                handRaised,
              },
              {
                peerId,
                reaction: reactionText,
                handRaised,
              }
            );
          }
        } catch (err) {
          console.warn('[ConsultationWS] Ignored malformed message:', err);
        }
      });

      const cleanup = () => {
        const currentMap = roomSockets.get(appointmentId);
        if (currentMap) {
          currentMap.delete(peerId);
          if (currentMap.size === 0) {
            roomSockets.delete(appointmentId);
          }
        }
        signalingService.removePeer(appointmentId, peerId);
        broadcastToRoom(appointmentId, {
          type: 'peer-left',
          peerId,
        });
      };

      ws.on('close', cleanup);
      ws.on('error', cleanup);
    } catch (err: any) {
      console.warn('[ConsultationWS] Connection rejected:', err?.message || err);
      sendJson(ws, { type: 'error', message: 'Authentication failed for consultation room.' });
      ws.close(4001, 'Unauthorized');
    }
  });

  // Heartbeat keep-alive interval (prevents proxy idle disconnects on Render / Cloud)
  const heartbeat = setInterval(() => {
    for (const peersMap of roomSockets.values()) {
      for (const client of peersMap.values()) {
        if (!client.isAlive) {
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 25000);
  heartbeat.unref();

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
