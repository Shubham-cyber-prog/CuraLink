import jwt from 'jsonwebtoken';
import { WebSocketServer, WebSocket } from 'ws';
import prisma from './prisma';
import { env } from '../config/env';
import { verifyToken } from '../utils/jwt';
import { Role } from '../types/role';

interface MessagesWsUser {
  id: string;
  email: string;
  role: string;
}

interface AuthenticatedMessageSocket extends WebSocket {
  user?: MessagesWsUser;
  subscribedAppointments?: Set<string>;
  isAlive?: boolean;
}

const userSockets = new Map<string, Set<AuthenticatedMessageSocket>>();
let heartbeatInterval: NodeJS.Timeout | null = null;
let messagesWssInstance: WebSocketServer | null = null;

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function mintMessagesWsToken(user: MessagesWsUser): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      purpose: 'messages_ws',
    },
    env.JWT_SECRET,
    { expiresIn: '2h' }
  );
}

export function verifyMessagesWsToken(token: string): MessagesWsUser {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new Error('Missing token');
  }

  try {
    const decoded = jwt.verify(trimmed, env.JWT_SECRET) as Partial<MessagesWsUser> & {
      purpose?: string;
    };
    if (decoded?.purpose === 'messages_ws' && decoded.id && decoded.email && decoded.role) {
      return { id: decoded.id, email: decoded.email, role: decoded.role };
    }
  } catch {
    // Fall through to standard access JWT verification
  }

  const verified = verifyToken(trimmed);
  return { id: verified.id, email: verified.email, role: verified.role };
}

async function canAccessAppointment(appointmentId: string, user: MessagesWsUser): Promise<string[]> {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      doctor: { select: { id: true, userId: true } },
    },
  });

  if (!appointment) return [];

  const doctorUserId = appointment.doctor?.userId || appointment.doctorId;
  const isPatient = appointment.userId === user.id;
  const isDoctor = doctorUserId === user.id || appointment.doctorId === user.id;
  const isAdmin = user.role === Role.ADMIN;

  if (!isPatient && !isDoctor && !isAdmin) {
    return [];
  }

  return Array.from(new Set([appointment.userId, doctorUserId].filter(Boolean)));
}

export function broadcastMessageToUsers(userIds: string[], payload: unknown): void {
  const sentSockets = new Set<AuthenticatedMessageSocket>();
  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));

  for (const userId of uniqueUserIds) {
    const sockets = userSockets.get(userId);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sentSockets.has(sock)) continue;
      sentSockets.add(sock);
      sendJson(sock, payload);
    }
  }
}

export function initMessagesWebSocketServer(): WebSocketServer {
  if (messagesWssInstance) {
    return messagesWssInstance;
  }

  const wss = new WebSocketServer({ noServer: true });
  messagesWssInstance = wss;

  wss.on('connection', (rawWs, req) => {
    const ws = rawWs as AuthenticatedMessageSocket;
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const queryToken = reqUrl.searchParams.get('token') || '';
      const cookies = parseCookies(req.headers.cookie);
      const token = queryToken || cookies.curalink_access || '';

      if (!token) {
        sendJson(ws, { type: 'error', message: 'Authentication required' });
        ws.close(1008, 'Authentication required');
        return;
      }

      const user = verifyMessagesWsToken(token);
      ws.user = user;
      ws.subscribedAppointments = new Set<string>();
      ws.isAlive = true;

      if (!userSockets.has(user.id)) {
        userSockets.set(user.id, new Set());
      }
      userSockets.get(user.id)!.add(ws);

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      sendJson(ws, {
        type: 'connected',
        userId: user.id,
        timestamp: Date.now(),
      });

      ws.on('message', async (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          if (!text || text.length > 8_192) return;
          const msg = JSON.parse(text);
          if (!msg || typeof msg.type !== 'string') return;

          if (msg.type === 'ping') {
            ws.isAlive = true;
            sendJson(ws, { type: 'pong', timestamp: Date.now() });
            return;
          }

          if (msg.type === 'subscribe' && typeof msg.appointmentId === 'string') {
            const participants = await canAccessAppointment(msg.appointmentId, user);
            if (participants.length === 0) {
              sendJson(ws, {
                type: 'error',
                appointmentId: msg.appointmentId,
                message: 'Unauthorized appointment subscription',
              });
              return;
            }
            ws.subscribedAppointments?.add(msg.appointmentId);
            sendJson(ws, {
              type: 'subscribed',
              appointmentId: msg.appointmentId,
              timestamp: Date.now(),
            });
            return;
          }

          if (msg.type === 'unsubscribe' && typeof msg.appointmentId === 'string') {
            ws.subscribedAppointments?.delete(msg.appointmentId);
            return;
          }

          if (
            msg.type === 'typing' &&
            typeof msg.appointmentId === 'string' &&
            typeof msg.isTyping === 'boolean' &&
            ws.subscribedAppointments?.has(msg.appointmentId)
          ) {
            const participants = await canAccessAppointment(msg.appointmentId, user);
            const recipients = participants.filter((id) => id !== user.id);
            if (recipients.length > 0) {
              broadcastMessageToUsers(recipients, {
                type: 'typing',
                appointmentId: msg.appointmentId,
                userId: user.id,
                isTyping: msg.isTyping,
              });
            }
          }
        } catch {
          // Ignore malformed WS frames cleanly
        }
      });

      ws.on('close', () => {
        if (ws.user) {
          const set = userSockets.get(ws.user.id);
          if (set) {
            set.delete(ws);
            if (set.size === 0) {
              userSockets.delete(ws.user.id);
            }
          }
        }
      });
    } catch {
      sendJson(ws, { type: 'error', message: 'Invalid or expired WebSocket token' });
      ws.close(1008, 'Unauthorized');
    }
  });

  if (!heartbeatInterval) {
    heartbeatInterval = setInterval(() => {
      for (const sockets of userSockets.values()) {
        for (const sock of sockets) {
          if (sock.isAlive === false) {
            sock.terminate();
            continue;
          }
          sock.isAlive = false;
          try {
            sock.ping();
          } catch {
            sock.terminate();
          }
        }
      }
    }, 25000);
    heartbeatInterval.unref();
  }

  wss.on('close', () => {
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
    messagesWssInstance = null;
  });

  return wss;
}
