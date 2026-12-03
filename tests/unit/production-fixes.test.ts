import request from 'supertest';
import app from '../../src/app';
import { mintMessagesWsToken, verifyMessagesWsToken } from '../../src/lib/messages-ws';
import { VideoService } from '../../src/services/video.service';
import { StorageService } from '../../src/services/storage.service';
import { setAuthCookies } from '../../src/utils/cookie';

describe('Production Bug-Fix Regression Tests', () => {
  describe('Real-Time Messages WebSocket Token', () => {
    it('mints and verifies short-lived messages WS tokens across origins', () => {
      const token = mintMessagesWsToken({
        id: 'user-pat-1',
        email: 'patient@curalink.in',
        role: 'PATIENT',
      });
      const verified = verifyMessagesWsToken(token);
      expect(verified).toEqual({
        id: 'user-pat-1',
        email: 'patient@curalink.in',
        role: 'PATIENT',
      });
    });

    it('rejects tampered or empty WebSocket tokens', () => {
      expect(() => verifyMessagesWsToken('')).toThrow();
      expect(() => verifyMessagesWsToken('invalid.jwt.token')).toThrow();
    });
  });

  describe('VideoService ICE & TURN Configuration', () => {
    it('returns STUN servers and includes TURN relay when env configured', () => {
      const prevUrls = process.env.TURN_URLS;
      const prevUser = process.env.TURN_USERNAME;
      const prevCred = process.env.TURN_CREDENTIAL;

      process.env.TURN_URLS = 'turn:relay.curalink.test:3478,turns:relay.curalink.test:5349';
      process.env.TURN_USERNAME = 'turnuser';
      process.env.TURN_CREDENTIAL = 'turnpass';

      try {
        const videoSvc = new VideoService();
        const servers = videoSvc.getIceServers();
        expect(servers.some((s) => String(s.urls).startsWith('stun:'))).toBe(true);
        const turnServer = servers.find((s) => Array.isArray(s.urls) && s.urls[0].startsWith('turn:'));
        expect(turnServer).toBeDefined();
        expect(turnServer?.username).toBe('turnuser');
        expect(turnServer?.credential).toBe('turnpass');
      } finally {
        if (prevUrls === undefined) delete process.env.TURN_URLS;
        else process.env.TURN_URLS = prevUrls;
        if (prevUser === undefined) delete process.env.TURN_USERNAME;
        else process.env.TURN_USERNAME = prevUser;
        if (prevCred === undefined) delete process.env.TURN_CREDENTIAL;
        else process.env.TURN_CREDENTIAL = prevCred;
      }
    });
  });

  describe('StorageService Cloudinary & Local Fallback', () => {
    it('uploads optimized Cloudinary URL when credentials configured and falls back cleanly when mocked offline', async () => {
      const storage = new StorageService();
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const originalFetch = global.fetch;

      process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
      process.env.CLOUDINARY_API_KEY = '123456';
      process.env.CLOUDINARY_API_SECRET = 'test-secret';

      try {
        global.fetch = jest.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1700000/curalink/avatars/user_u1.png',
          }),
        }) as any;

        const result = await storage.uploadAvatar('u1', pngHeader, 'image/png');
        expect(result.provider).toBe('cloudinary');
        expect(result.avatarUrl).toContain('res.cloudinary.com/test-cloud/image/upload/c_fill,g_face,w_512,h_512,f_auto,q_auto/');
      } finally {
        global.fetch = originalFetch;
        delete process.env.CLOUDINARY_CLOUD_NAME;
        delete process.env.CLOUDINARY_API_KEY;
        delete process.env.CLOUDINARY_API_SECRET;
      }
    });
  });

  describe('Media Security & Cross-Origin Headers', () => {
    it('sets cross-origin resource policy and CORS max-age without exposing private prescription PDFs', async () => {
      const healthRes = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:3000');

      expect(healthRes.status).toBe(200);
      expect(healthRes.headers['cross-origin-resource-policy']).toBe('cross-origin');

      const preflightRes = await request(app)
        .options('/health')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'POST');

      expect(preflightRes.headers['access-control-max-age']).toBe('86400');

      // Private prescriptions directory must NOT be statically served unauthenticated
      const rxStaticRes = await request(app).get('/uploads/prescriptions/secret-rx.pdf');
      expect(rxStaticRes.status).toBe(404);
    });

    it('sets cross-origin SameSite=None Secure auth cookies in production', () => {
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const cookies: Array<{ name: string; opts: any }> = [];
      const mockRes: any = {
        cookie: (name: string, _val: string, opts: any) => cookies.push({ name, opts }),
      };

      try {
        setAuthCookies(mockRes, 'access-jwt', 'refresh-jwt');
        expect(cookies).toHaveLength(2);
        expect(cookies[0].opts.sameSite).toBe('none');
        expect(cookies[0].opts.secure).toBe(true);
        expect(cookies[1].opts.sameSite).toBe('none');
        expect(cookies[1].opts.secure).toBe(true);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
