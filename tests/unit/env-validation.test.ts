describe('Environment Configuration & Validation Tests', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should successfully load configuration in test/development mode with safe defaults and no dummy Razorpay keys', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;

    const { env, isRazorpayConfigured } = require('../../src/config/env');
    expect(env.NODE_ENV).toBe('test');
    expect(env.PRESCRIPTION_SECRET).toBeDefined();
    expect(env.RAZORPAY_KEY_ID).toBeUndefined();
    expect(env.RAZORPAY_KEY_SECRET).toBeUndefined();
    expect(env.RESEND_WEBHOOK_SECRET).toBeUndefined();
    expect(isRazorpayConfigured()).toBe(false);
  });

  it('should load cleanly in production when Razorpay and RESEND_WEBHOOK_SECRET are disabled/omitted', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.TURNSTILE_SECRET_KEY = '0x4AAAAAAAxRealSecretKey123';
    process.env.TURNSTILE_SITE_KEY = '0x4AAAAAAAxRealSiteKey123';
    process.env.PRESCRIPTION_SECRET = 'super-secret-prescription-key-2026';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.PAYMENT_SIGNING_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;

    const { env, isRazorpayConfigured, getPaymentSigningSecret } = require('../../src/config/env');
    expect(env.NODE_ENV).toBe('production');
    expect(env.RAZORPAY_KEY_ID).toBeUndefined();
    expect(env.RAZORPAY_KEY_SECRET).toBeUndefined();
    expect(env.RESEND_WEBHOOK_SECRET).toBeUndefined();
    expect(isRazorpayConfigured()).toBe(false);
    // Must never fall back to ENCRYPTION_KEY when signing secret is unconfigured
    expect(getPaymentSigningSecret()).toBeNull();

    process.env.PAYMENT_SIGNING_SECRET = 'dedicated_internal_payment_signing_key_2026';
    expect(getPaymentSigningSecret()).toBe('dedicated_internal_payment_signing_key_2026');
    expect(getPaymentSigningSecret()).not.toBe(env.ENCRYPTION_KEY);
  });

  it('should allow optional DIRECT_URL, DATABASE_CONNECTION_LIMIT, and DATABASE_POOL_TIMEOUT', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test-pooler';
    process.env.DIRECT_URL = 'postgresql://test:test@localhost:5432/test-direct';
    process.env.DATABASE_CONNECTION_LIMIT = '15';
    process.env.DATABASE_POOL_TIMEOUT = '30';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);

    const { env } = require('../../src/config/env');
    expect(env.DIRECT_URL).toBe('postgresql://test:test@localhost:5432/test-direct');
    expect(env.DATABASE_CONNECTION_LIMIT).toBe('15');
    expect(env.DATABASE_POOL_TIMEOUT).toBe('30');
  });

  it('should fail fast at startup in production if Turnstile dummy secret key is used', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA';
    process.env.TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    process.env.PRESCRIPTION_SECRET = 'super-secret-prescription-key-2026';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_12345';
    process.env.RAZORPAY_KEY_SECRET = 'live_secret_key_12345';
    process.env.RESEND_WEBHOOK_SECRET = 'whsec_prod_12345';

    expect(() => {
      require('../../src/config/env');
    }).toThrow(/Fatal: Invalid environment configuration/i);
  });

  it('should fail fast at startup in production if PRESCRIPTION_SECRET is missing', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.TURNSTILE_SECRET_KEY = '0x4AAAAAAAxRealSecretKey123';
    process.env.TURNSTILE_SITE_KEY = '0x4AAAAAAAxRealSiteKey123';
    delete process.env.PRESCRIPTION_SECRET;
    process.env.RAZORPAY_KEY_ID = 'rzp_live_12345';
    process.env.RAZORPAY_KEY_SECRET = 'live_secret_key_12345';
    process.env.RESEND_WEBHOOK_SECRET = 'whsec_prod_12345';

    expect(() => {
      require('../../src/config/env');
    }).toThrow(/Fatal: Invalid environment configuration/i);
  });
});
