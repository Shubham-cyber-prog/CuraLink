import request from 'supertest';

describe('Frontend API Base, CSRF Cookie, and Cross-Origin CORS Verification', () => {
  const originalEnv = { ...process.env };
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    delete (globalThis as any).window;
  });

  afterAll(() => {
    process.env = originalEnv;
    if (originalWindow !== undefined) {
      (globalThis as any).window = originalWindow;
    } else {
      delete (globalThis as any).window;
    }
  });

  it('should normalize NEXT_PUBLIC_API_URL and never produce /api/api or port 5000 on production hosts', () => {
    const { getApiBase } = require('../../lib/api');

    process.env.NEXT_PUBLIC_API_URL = 'https://curalink-backend-api.onrender.com/api';
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');

    process.env.NEXT_PUBLIC_API_URL = 'https://curalink-backend-api.onrender.com/api/';
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');

    process.env.NEXT_PUBLIC_API_URL = 'https://curalink-backend-api.onrender.com';
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');

    process.env.NEXT_PUBLIC_API_URL = 'https://curalink-backend-api.onrender.com/api/api/';
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');
  });

  it('should never construct window.location.hostname:5000 for Vercel or arbitrary HTTPS origins', () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const { getApiBase } = require('../../lib/api');

    (globalThis as any).window = {
      location: { hostname: 'cura-link-ten.vercel.app', protocol: 'https:', origin: 'https://cura-link-ten.vercel.app' },
    };
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');

    (globalThis as any).window = {
      location: { hostname: 'app.customclinic.example', protocol: 'https:', origin: 'https://app.customclinic.example' },
    };
    expect(getApiBase()).toBe('https://curalink-backend-api.onrender.com/api');

    // HTTP RFC1918 LAN IP stays supported for local device testing
    (globalThis as any).window = {
      location: { hostname: '192.168.1.42', protocol: 'http:', origin: 'http://192.168.1.42:3000' },
    };
    expect(getApiBase()).toBe('http://192.168.1.42:5000/api');
  });

  it('should prevent /api/api duplication even if a caller passes /api-prefixed endpoint', async () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://curalink-backend-api.onrender.com/api';
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: [] }),
    });
    const prevFetch = global.fetch;
    global.fetch = mockFetch as any;

    try {
      const { api } = require('../../lib/api');
      await api.get('/api/doctors');
      expect(mockFetch).toHaveBeenCalledWith(
        'https://curalink-backend-api.onrender.com/api/doctors',
        expect.objectContaining({ credentials: 'include', method: 'GET' })
      );
    } finally {
      global.fetch = prevFetch;
    }
  });

  it('should use SameSite=None and Secure on CSRF cookies in production for cross-origin support', () => {
    process.env.NODE_ENV = 'production';
    const { getCsrfCookieOptions } = require('../../src/middleware/csrf.middleware');
    expect(getCsrfCookieOptions()).toEqual({
      httpOnly: false,
      secure: true,
      sameSite: 'none',
      path: '/',
    });

    process.env.NODE_ENV = 'test';
    expect(getCsrfCookieOptions()).toEqual({
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  });

  it('should allow CORS with credentials for https://cura-link-ten.vercel.app and expose CSRF cookie attributes', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.PRESCRIPTION_SECRET = 'super-secret-prescription-key-2026';
    process.env.ALLOWED_ORIGINS = 'http://localhost:3000,https://cura-link-ten.vercel.app/';

    const prodApp = require('../../src/app').default;

    const corsRes = await request(prodApp)
      .get('/api/auth/csrf-token')
      .set('Origin', 'https://cura-link-ten.vercel.app');

    expect(corsRes.status).toBe(200);
    expect(corsRes.headers['access-control-allow-origin']).toBe('https://cura-link-ten.vercel.app');
    expect(corsRes.headers['access-control-allow-credentials']).toBe('true');

    const setCookieHeader = corsRes.headers['set-cookie'];
    expect(Array.isArray(setCookieHeader)).toBe(true);
    const csrfCookieStr = (setCookieHeader as unknown as string[]).find((c) => c.startsWith('curalink_csrf='));
    expect(csrfCookieStr).toBeDefined();
    expect(csrfCookieStr).toContain('SameSite=None');
    expect(csrfCookieStr).toContain('Secure');

    const preflightRes = await request(prodApp)
      .options('/api/auth/login')
      .set('Origin', 'https://cura-link-ten.vercel.app')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, X-CSRF-Token');

    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers['access-control-allow-origin']).toBe('https://cura-link-ten.vercel.app');
    expect(preflightRes.headers['access-control-allow-credentials']).toBe('true');
  }, 15000);
});
