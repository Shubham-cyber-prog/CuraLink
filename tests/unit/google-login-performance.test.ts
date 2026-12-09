import prisma from '../../src/lib/prisma';
import { authService } from '../../src/services/auth.service';
import { Role } from '../../src/types/role';

jest.mock('../../src/lib/prisma', () => ({
  __esModule: true,
  default: {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    doctorProfile: {
      create: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(),
    },
  },
}));

describe('Google Login Fast Path (authService.googleLogin)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.refreshToken.create as jest.Mock).mockResolvedValue({ id: 'rt-1' });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('skips redundant user.update write for returning Google user with avatar and returns full SafeUser', async () => {
    const existingUser = {
      id: 'usr-1',
      name: 'Sourav Kumar',
      email: 'sourav@example.com',
      role: Role.PATIENT,
      googleId: 'g-123',
      avatarUrl: 'https://res.cloudinary.com/demo/avatar.jpg',
      emailVerified: true,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      updatedAt: new Date('2026-11-01T00:00:00Z'),
    };

    (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce(existingUser);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        sub: 'g-123',
        email: 'sourav@example.com',
        name: 'Sourav Kumar',
        picture: 'https://lh3.googleusercontent.com/photo.jpg',
      }),
    }) as any;

    const result = await authService.googleLogin('access-tok', 'PATIENT');

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(result.user.id).toBe('usr-1');
    expect(result.user.avatarUrl).toBe('https://res.cloudinary.com/demo/avatar.jpg');
    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toBeTruthy();
  });

  it('aborts hung Google userinfo fetch cleanly after timeout', async () => {
    global.fetch = jest.fn().mockRejectedValueOnce(new Error('Aborted')) as any;

    await expect(authService.googleLogin('slow-token', 'PATIENT')).rejects.toThrow(
      'Google verification timed out. Please try again.'
    );
  });
});
