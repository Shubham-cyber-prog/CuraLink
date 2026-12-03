import 'dotenv/config';
import * as Sentry from '@sentry/node';

// Initialize Sentry for Express backend error monitoring
const sentryDsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
  });
  console.log('🛡️  Sentry initialized for Express backend');
} else {
  console.warn('⚠️  SENTRY_DSN not set — backend error monitoring disabled');
}

import app from './app';
import { env } from './config/env';
import { initConsultationWebSocketServer } from './lib/consultation-ws';
import { initMessagesWebSocketServer } from './lib/messages-ws';

const HOST = process.env.HOST || '0.0.0.0';
const server = app.listen(env.PORT, HOST, () => {
  console.log(`🚀 CuraLink Auth Server listening on ${HOST}:${env.PORT} (all interfaces) in ${env.NODE_ENV} mode`);
  console.log(`📹 CuraLink Native WebRTC Signaling WS active at /ws/consultation`);
  console.log(`💬 CuraLink Real-Time Chat WS active at /ws/messages`);
  console.log(`🤖 GEMINI_API_KEY: ${process.env.GEMINI_API_KEY?.trim() ? 'Present ✅' : 'Missing ❌'}`);
  console.log(`🤖 GEMINI_MODEL: ${process.env.GEMINI_MODEL?.trim() || '(default: gemini-3.6-flash)'}`);
});

const consultationWss = initConsultationWebSocketServer(server);
const messagesWss = initMessagesWebSocketServer();

server.on('upgrade', (request, socket, head) => {
  try {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    if (pathname === '/ws/consultation') {
      consultationWss.handleUpgrade(request, socket, head, (ws) => {
        consultationWss.emit('connection', ws, request);
      });
      return;
    }
    if (pathname === '/ws/messages') {
      messagesWss.handleUpgrade(request, socket, head, (ws) => {
        messagesWss.emit('connection', ws, request);
      });
      return;
    }
  } catch {
    // Malformed upgrade URL
  }
  socket.destroy();
});

import prisma from './lib/prisma';
import { appointmentReminderWorker } from './jobs/appointment-reminder.worker';

// Start scheduled background jobs
appointmentReminderWorker.start();

let isShuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n🛑 ${signal} received: closing CuraLink HTTP server...`);

  appointmentReminderWorker.stop();
  try {
    consultationWss.close();
  } catch {}
  try {
    messagesWss.close();
  } catch {}

  server.close(async () => {
    console.log('✅ HTTP server closed. Disconnecting database connections...');
    try {
      await prisma.$disconnect();
      console.log('✅ Database connections cleanly closed.');
    } catch (err) {
      console.error('⚠️ Error during database disconnect:', err);
    }
    process.exit(0);
  });

  // Force exit after 10s if connections do not close cleanly
  setTimeout(() => {
    console.error('⚠️ Forcefully terminating process after 10s shutdown timeout.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

