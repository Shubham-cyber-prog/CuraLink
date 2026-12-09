import prisma from '../lib/prisma';
import crypto from 'crypto';
import { hashPassword, comparePassword } from '../utils/password';
import {
  generateToken,
  generateRefreshToken,
  generateResetToken,
  verifyResetToken,
  verifyRefreshToken,
  generateTwoFactorTempToken,
  verifyTwoFactorTempToken,
  decodeToken,
} from '../utils/jwt';
import {
  generateTotpSecret,
  verifyTotpToken,
  buildOtpAuthUri,
  generateBackupCodes,
  hashBackupCode,
} from '../utils/totp';
import { RegisterInput, LoginInput } from '../validators/auth.validator';
import { ConflictError, UnauthorizedError, BadRequestError } from '../utils/errors';
import { Role } from '../types/role';
import { OAuth2Client } from 'google-auth-library';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { authTokenService } from './auth-token.service';
import { emailService } from './email/email.service';
import { invalidateDoctorsCache } from '../lib/cache/doctors.cache';

const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID);

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone?: string | null;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  emailVerifiedAt?: Date | null;
  age?: number | null;
  gender?: string | null;
  avatarUrl?: string | null;
  twoFactorEnabled?: boolean;
  biometricEnabled?: boolean;
  profileCompletedAt?: Date | null;
  noShowCount?: number;
  profileCompleted?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export class AuthService {
  public async createTokens(user: { id: string; email: string; role: string }) {
    const accessToken = generateToken({
      id: user.id,
      email: user.email,
      role: user.role as Role,
    });

    const jti = crypto.randomUUID();
    const refreshToken = generateRefreshToken(user.id, jti);

    // Hash refresh token for DB storage
    const hashedToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
    
    // Calculate expiry (default 7d)
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.create({
      data: {
        token: hashedToken,
        userId: user.id,
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  async register(input: RegisterInput): Promise<{ user: SafeUser; accessToken: string; refreshToken: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      throw new ConflictError('User with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);

    const user = typeof prisma.$transaction === 'function'
      ? await prisma.$transaction(async (tx) => {
          const newUser = await tx.user.create({
            data: {
              name: input.name,
              email: normalizedEmail,
              passwordHash,
              role: input.role,
            },
          });

          if (input.role === Role.DOCTOR) {
            await tx.doctorProfile.create({
              data: {
                userId: newUser.id,
                specialization: 'General Practice',
                medicalLicenseNumber: 'PENDING',
                verificationStatus: 'PENDING',
                consultationModes: ['VIDEO'],
              },
            });
          }

          return newUser;
        })
      : await (async () => {
          const newUser = await prisma.user.create({
            data: {
              name: input.name,
              email: normalizedEmail,
              passwordHash,
              role: input.role,
            },
          });

          if (input.role === Role.DOCTOR) {
            await prisma.doctorProfile.create({
              data: {
                userId: newUser.id,
                specialization: 'General Practice',
                medicalLicenseNumber: 'PENDING',
                verificationStatus: 'PENDING',
                consultationModes: ['VIDEO'],
              },
            });
          }

          return newUser;
        })();

    if (input.role === Role.DOCTOR) {
      // Send Doctor Registration email (pending review notice)
      emailService.sendDoctorRegistrationEmail(user, {
        specialization: 'General Practice',
        medicalLicenseNumber: 'PENDING',
      }).catch((err) => console.error('[AuthService] Failed to dispatch doctor registration email:', err?.message || err));
    } else {
      // Patient: Generate email verification token & dispatch email
      const rawToken = await authTokenService.createEmailVerificationToken(user.id);
      emailService.sendVerificationEmail(user, rawToken)
        .catch((err) => console.error('[AuthService] Failed to dispatch verification email:', err?.message || err));
    }

    const tokens = await this.createTokens(user);

    return {
      ...tokens,
      user: this.toSafeUser(user),
    };
  }

  async login(
    input: LoginInput
  ): Promise<
    | { requiresTwoFactor: true; tempToken: string; email: string }
    | { requiresTwoFactor?: false; accessToken: string; refreshToken: string; user: SafeUser }
  > {
    const normalizedEmail = input.email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid credentials');
    }

    if (!user.passwordHash) {
      throw new UnauthorizedError('Please log in with Google.');
    }

    const isPasswordValid = await comparePassword(input.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedError('Invalid credentials');
    }

    // If real TOTP 2FA is active, issue short-lived tempToken instead of active session cookies
    if (user.twoFactorEnabled && user.twoFactorSecret) {
      const tempToken = generateTwoFactorTempToken(user.id, user.email);
      return {
        requiresTwoFactor: true,
        tempToken,
        email: user.email,
      };
    }

    const tokens = await this.createTokens(user);

    return {
      requiresTwoFactor: false,
      ...tokens,
      user: this.toSafeUser(user),
    };
  }

  async googleLoginWithCode(code: string, redirectUri: string, requestedRole: string = 'PATIENT'): Promise<{ accessToken: string; refreshToken: string; user: SafeUser }> {
    const clientId = process.env.GOOGLE_CLIENT_ID || '498397902593-9h36l23od7sngoejesi3h84m7enrhm0c.apps.googleusercontent.com';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';

    const params = new URLSearchParams();
    params.append('code', code);
    params.append('client_id', clientId);
    if (clientSecret) {
      params.append('client_secret', clientSecret);
    }
    params.append('redirect_uri', redirectUri);
    params.append('grant_type', 'authorization_code');

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      console.error('[Google OAuth Token Exchange Error]', errText);
      throw new UnauthorizedError('Failed to exchange authorization code with Google');
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token || tokenData.id_token;

    if (!accessToken) {
      throw new UnauthorizedError('Google did not return an access token');
    }

    return this.googleLogin(accessToken, requestedRole);
  }

  async googleLogin(token: string, requestedRole: string = 'PATIENT'): Promise<{ accessToken: string; refreshToken: string; user: SafeUser }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let googleRes: globalThis.Response;
    try {
      googleRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } catch {
      throw new UnauthorizedError('Google verification timed out. Please try again.');
    } finally {
      clearTimeout(timer);
    }

    if (!googleRes.ok) {
      throw new UnauthorizedError('Invalid Google token');
    }

    const payload = await googleRes.json();
    const email = payload.email?.toLowerCase();
    const name = payload.name;
    const googleId = payload.sub;
    const googleAvatar =
      typeof payload.picture === 'string' && payload.picture.startsWith('https://')
        ? payload.picture
        : undefined;

    if (!email) {
      throw new BadRequestError('Email not provided by Google');
    }

    let user = await prisma.user.findUnique({
      where: { email },
    });

    const targetRole = requestedRole === 'DOCTOR' ? Role.DOCTOR : Role.PATIENT;

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          name: name || email.split("@")[0],
          googleId,
          avatarUrl: googleAvatar || null,
          emailVerified: true,
          role: targetRole,
        },
      });

      if (targetRole === Role.DOCTOR) {
        await prisma.doctorProfile.create({
          data: {
            userId: user.id,
            specialization: 'General Practice',
            medicalLicenseNumber: 'PENDING',
            verificationStatus: 'PENDING',
            consultationModes: ['VIDEO'],
          },
        });
      }
    } else if (!user.googleId || (!user.avatarUrl && googleAvatar)) {
      user = await prisma.user.update({
        where: { email },
        data: {
          ...(user.googleId ? {} : { googleId }),
          ...(!user.avatarUrl && googleAvatar ? { avatarUrl: googleAvatar } : {}),
        },
      });
    }

    const tokens = await this.createTokens(user);

    return {
      ...tokens,
      user: this.toSafeUser(user),
    };
  }

  async refreshTokens(token: string): Promise<{ accessToken: string; refreshToken: string }> {
    let decoded;
    try {
      decoded = verifyRefreshToken(token);
    } catch (error) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const storedToken = await prisma.refreshToken.findUnique({
      where: { token: hashedToken },
      include: { user: true },
    });

    if (!storedToken) {
      throw new UnauthorizedError('Refresh token not found');
    }
    
    if (storedToken.revokedAt) {
      // Possible token theft, revoke all tokens for this user
      await prisma.refreshToken.updateMany({
        where: { userId: storedToken.userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (new Date() > storedToken.expiresAt) {
      throw new UnauthorizedError('Refresh token expired');
    }

    // Revoke old token
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() }
    });

    // Create new tokens
    return await this.createTokens(storedToken.user);
  }

  async logout(userId: string, refreshToken?: string): Promise<void> {
    if (refreshToken) {
      const hashedToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
      await prisma.refreshToken.updateMany({
        where: { token: hashedToken, userId },
        data: { revokedAt: new Date() }
      });
    } else {
      // If no specific token, clear all for user (optional security measure)
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }
  }

  async loginWithGoogle(credential: string, requestedRole: string = 'PATIENT'): Promise<{ token: string; user: SafeUser }> {
    let payload;

    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedError('Invalid Google credential');
    }

    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new UnauthorizedError('Google account email is not verified');
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    let user = await prisma.user.findUnique({ where: { googleId: payload.sub } });

    if (!user) {
      user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    }

    const targetRole = requestedRole === 'DOCTOR' ? Role.DOCTOR : Role.PATIENT;

    if (user) {
      if (!user.googleId) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { googleId: payload.sub },
        });
      }
    } else {
      user = await prisma.user.create({
        data: {
          name: payload.name?.trim() || normalizedEmail.split('@')[0],
          email: normalizedEmail,
          googleId: payload.sub,
          passwordHash: await hashPassword(randomUUID()),
          role: targetRole,
        },
      });

      if (targetRole === Role.DOCTOR) {
        const existingProfile = await prisma.doctorProfile.findUnique({ where: { userId: user.id } });
        if (!existingProfile) {
          await prisma.doctorProfile.create({
            data: {
              userId: user.id,
              specialization: 'General Practice',
              medicalLicenseNumber: 'PENDING',
              verificationStatus: 'PENDING',
            },
          });
        }
      }
    }

    const token = generateToken({ id: user.id, email: user.email, role: user.role as Role });
    return { token, user: this.toSafeUser(user) };
  }

  async getUserById(id: string): Promise<SafeUser> {
    const user = await prisma.user.findUnique({
      where: { id },
    });

    if (!user) {
      throw new BadRequestError('User not found');
    }

    return this.toSafeUser(user);
  }

  private toSafeUser(user: any): SafeUser {
    const isProfileComplete = Boolean(
      user.profileCompletedAt ||
      (user.name && user.age && user.gender)
    );

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as Role,
      phone: user.phone || null,
      phoneVerified: Boolean(user.phoneVerified),
      emailVerified: Boolean(user.emailVerified),
      emailVerifiedAt: user.emailVerifiedAt || null,
      age: user.age || null,
      gender: user.gender || null,
      avatarUrl: user.avatarUrl || null,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      biometricEnabled: Boolean(user.biometricEnabled),
      profileCompletedAt: user.profileCompletedAt || null,
      noShowCount: user.noShowCount || 0,
      profileCompleted: isProfileComplete,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async updateProfile(
    userId: string,
    input: { name: string; email: string; phone?: string; age?: number; gender?: string; phoneVerified?: boolean } | string,
    optionalEmail?: string
  ): Promise<SafeUser> {
    const name = typeof input === 'string' ? input : input.name;
    const email = typeof input === 'string' ? (optionalEmail || '') : input.email;
    const phone = typeof input === 'object' ? input.phone : undefined;
    const age = typeof input === 'object' ? input.age : undefined;
    const gender = typeof input === 'object' ? input.gender : undefined;
    const phoneVerified = typeof input === 'object' ? input.phoneVerified : undefined;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser && existingUser.id !== userId) {
      throw new ConflictError('Email is already in use by another account');
    }

    const currentUser: any = await prisma.user.findUnique({ where: { id: userId } });
    const finalName = name ?? currentUser?.name;
    const finalAge = age !== undefined ? age : currentUser?.age;
    const finalGender = gender !== undefined ? gender : currentUser?.gender;

    const isComplete = Boolean(finalName && finalAge && finalGender);
    const profileCompletedAt = isComplete
      ? (currentUser?.profileCompletedAt || new Date())
      : null;

    const updateData: any = {
      name,
      email,
    };
    if (phone !== undefined) updateData.phone = phone;
    if (age !== undefined) updateData.age = age;
    if (gender !== undefined) updateData.gender = gender;
    if (phoneVerified !== undefined) updateData.phoneVerified = phoneVerified;
    if (profileCompletedAt !== undefined) updateData.profileCompletedAt = profileCompletedAt;

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: updateData,
    });

    return this.toSafeUser(updatedUser);
  }

  async updateAvatar(userId: string, avatarUrl: string | null): Promise<{ user: SafeUser; previousAvatarUrl: string | null }> {
    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { avatarUrl: true },
    });

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl },
    });

    invalidateDoctorsCache();

    return {
      user: this.toSafeUser(updatedUser),
      previousAvatarUrl: existing?.avatarUrl || null,
    };
  }

  async forgotPassword(email: string): Promise<string | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (!user || !user.passwordHash) {
      return null;
    }
    const token = await authTokenService.createPasswordResetToken(user.id);
    emailService.sendPasswordResetEmail(user, token).catch((err) => {
      console.error('[AuthService] Failed to send password reset email:', err?.message || err);
    });
    return token;
  }

  async resetPassword(token: string, password: string, ipAddress?: string): Promise<void> {
    const userId = await authTokenService.consumePasswordResetToken(token);

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new BadRequestError('User associated with this reset link no longer exists.');
    }

    const passwordHash = await hashPassword(password);
    
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      // Invalidate all active sessions (refresh tokens) when password is reset
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);

    // Send account security notification
    emailService.sendPasswordChangedEmail(user, ipAddress).catch((err) => {
      console.error('[AuthService] Failed to send password changed email:', err?.message || err);
    });
  }

  /**
   * Verify email address using a single-use token
   */
  async verifyEmail(token: string): Promise<{ success: boolean; reason?: string; message: string }> {
    const result = await authTokenService.verifyEmailToken(token);

    if (!result.valid || !result.userId) {
      if (result.reason === 'EXPIRED') {
        return {
          success: false,
          reason: 'EXPIRED',
          message: 'This email verification link has expired (valid for 30 minutes). Please request a new verification link.',
        };
      }
      if (result.reason === 'ALREADY_USED') {
        return {
          success: false,
          reason: 'ALREADY_USED',
          message: 'This email verification link has already been used. Your email is already verified.',
        };
      }
      return {
        success: false,
        reason: 'NOT_FOUND',
        message: 'Invalid verification link. Please check your email or request a new link.',
      };
    }

    const user = await prisma.user.findUnique({ where: { id: result.userId } });
    if (user && user.role === Role.PATIENT) {
      emailService.sendPatientWelcomeEmail(user).catch((err) => {
        console.error('[AuthService] Failed to send welcome email:', err?.message || err);
      });
    }

    return {
      success: true,
      message: 'Your email address has been successfully verified! You now have full access to CuraLink healthcare services.',
    };
  }

  /**
   * Resend verification email with rate limiting
   */
  async resendVerification(email: string): Promise<{ success: boolean; message: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (user && !user.emailVerified) {
      const rawToken = await authTokenService.createEmailVerificationToken(user.id);
      await emailService.sendVerificationEmail(user, rawToken).catch((err) => {
        console.error('[AuthService] Failed to resend verification email:', err?.message || err);
      });
    }

    return {
      success: true,
      message: 'If an account exists with this email and is pending verification, a new link has been sent.',
    };
  }

  async switchRole(userId: string, targetRole: Role): Promise<{ user: SafeUser; accessToken: string; refreshToken: string }> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestError('User not found');

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { role: targetRole },
    });

    if (targetRole === Role.DOCTOR) {
      const existingProfile = await prisma.doctorProfile.findUnique({ where: { userId } });
      if (!existingProfile) {
        await prisma.doctorProfile.create({
          data: {
            userId,
            specialization: 'General Medicine & Cardiology',
            medicalLicenseNumber: `NMC-2024-${Math.floor(10000 + Math.random() * 90000)}`,
            verificationStatus: 'APPROVED',
            verifiedAt: new Date(),
            consultationFee: 500,
            consultationModes: ['VIDEO', 'IN_PERSON'],
            city: 'Hisar',
            experienceYears: 7,
            bio: 'Board-certified medical practitioner providing patient consultations and digital healthcare.',
          },
        });
      } else if (existingProfile.verificationStatus !== 'APPROVED') {
        await prisma.doctorProfile.update({
          where: { userId },
          data: {
            verificationStatus: 'APPROVED',
            verifiedAt: new Date(),
          },
        });
      }
      invalidateDoctorsCache();
    }

    const tokens = await this.createTokens(updatedUser);
    return {
      user: this.toSafeUser(updatedUser),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  // ── Two-Factor Authentication (RFC 6238 TOTP) ──

  async setupTwoFactor(userId: string): Promise<{ secret: string; otpauthUri: string; qrCodeUrl: string }> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestError('User not found');

    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri(user.email, secret, 'CuraLink');
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(otpauthUri)}`;

    await prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: secret,
        twoFactorEnabled: false,
      },
    });

    return { secret, otpauthUri, qrCodeUrl };
  }

  async verifyAndEnableTwoFactor(userId: string, code: string): Promise<{ user: SafeUser; backupCodes: string[] }> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestError('User not found');
    if (!user.twoFactorSecret) {
      throw new BadRequestError('Two-factor setup has not been initiated. Please generate a new QR code.');
    }

    const isValid = verifyTotpToken(user.twoFactorSecret, code, 1);
    if (!isValid) {
      throw new BadRequestError('Invalid 6-digit authenticator code. Please check your app and try again.');
    }

    const backupCodes = generateBackupCodes(8);
    const hashedCodes = backupCodes.map(hashBackupCode);

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorBackupCodes: hashedCodes,
      },
    });

    return {
      user: this.toSafeUser(updatedUser),
      backupCodes,
    };
  }

  async disableTwoFactor(userId: string, code: string): Promise<{ user: SafeUser }> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestError('User not found');
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestError('Two-factor authentication is not currently enabled.');
    }

    const isTotpValid = verifyTotpToken(user.twoFactorSecret, code, 1);
    const hashedInput = hashBackupCode(code);
    const isBackupValid = Array.isArray(user.twoFactorBackupCodes) && user.twoFactorBackupCodes.includes(hashedInput);

    if (!isTotpValid && !isBackupValid) {
      throw new BadRequestError('Invalid authenticator or backup recovery code.');
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: [],
      },
    });

    return { user: this.toSafeUser(updatedUser) };
  }

  async verifyTwoFactorLogin(
    tempToken: string,
    code: string
  ): Promise<{ user: SafeUser; accessToken: string; refreshToken: string; usedBackupCode?: boolean }> {
    let decoded: { id: string; email: string };
    try {
      decoded = verifyTwoFactorTempToken(tempToken);
    } catch (err: any) {
      throw new UnauthorizedError(err?.message || '2FA session expired. Please sign in again.');
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.id } });
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new UnauthorizedError('Two-factor authentication is not configured for this account.');
    }

    const isTotpValid = verifyTotpToken(user.twoFactorSecret, code, 1);
    let usedBackupCode = false;

    if (!isTotpValid) {
      const hashedInput = hashBackupCode(code);
      const existingCodes = Array.isArray(user.twoFactorBackupCodes) ? user.twoFactorBackupCodes : [];
      const matchIdx = existingCodes.indexOf(hashedInput);

      if (matchIdx === -1) {
        throw new UnauthorizedError('Invalid 6-digit verification code or backup code.');
      }

      // Consume the single-use backup code
      const remainingCodes = existingCodes.filter((_, i) => i !== matchIdx);
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorBackupCodes: remainingCodes },
      });
      usedBackupCode = true;
    }

    const tokens = await this.createTokens(user);
    return {
      ...tokens,
      user: this.toSafeUser(user),
      usedBackupCode,
    };
  }

  // ── Biometric / Fingerprint Authentication (WebAuthn & Mobile LocalAuth) ──

  async registerBiometric(userId: string, credentialId: string): Promise<{ user: SafeUser }> {
    const cleanCred = String(credentialId || '').trim();
    if (!cleanCred || cleanCred.length < 8) {
      throw new BadRequestError('Valid biometric credential identifier is required.');
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        biometricEnabled: true,
        biometricCredentialId: cleanCred,
      },
    });

    return { user: this.toSafeUser(updatedUser) };
  }

  async disableBiometric(userId: string): Promise<{ user: SafeUser }> {
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        biometricEnabled: false,
        biometricCredentialId: null,
      },
    });

    return { user: this.toSafeUser(updatedUser) };
  }

  async biometricLogin(
    email: string,
    credentialId: string
  ): Promise<{ user: SafeUser; accessToken: string; refreshToken: string }> {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanCred = String(credentialId || '').trim();

    if (!normalizedEmail || !cleanCred) {
      throw new UnauthorizedError('Biometric credentials are missing.');
    }

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || !user.biometricEnabled || !user.biometricCredentialId) {
      throw new UnauthorizedError('Fingerprint / biometric login is not enabled for this account.');
    }

    const expectedBuf = Buffer.from(user.biometricCredentialId, 'utf8');
    const actualBuf = Buffer.from(cleanCred, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new UnauthorizedError('Biometric device key mismatch. Please sign in with your password.');
    }

    const tokens = await this.createTokens(user);
    return {
      ...tokens,
      user: this.toSafeUser(user),
    };
  }
}

export const authService = new AuthService();
