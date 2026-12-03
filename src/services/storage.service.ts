import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';

export interface UploadedAvatarResult {
  avatarUrl: string;
  provider: 'cloudinary' | 'local';
}

function getCloudinaryConfig(): { cloudName: string; apiKey: string; apiSecret: string } | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

/**
 * Inject Cloudinary CDN delivery transformations (f_auto, q_auto, face-centered 512x512 square crop)
 * so profile photos load rapidly across mobile & web connections.
 */
function applyCloudinaryOptimization(secureUrl: string): string {
  const marker = '/image/upload/';
  if (!secureUrl.includes(marker)) return secureUrl;
  const idx = secureUrl.indexOf(marker);
  const prefix = secureUrl.slice(0, idx + marker.length);
  const suffix = secureUrl.slice(idx + marker.length);
  if (suffix.startsWith('f_auto') || suffix.startsWith('c_fill')) {
    return secureUrl;
  }
  return `${prefix}c_fill,g_face,w_512,h_512,f_auto,q_auto/${suffix}`;
}

function extractCloudinaryPublicId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith('res.cloudinary.com')) return null;
    const match = parsed.pathname.match(/\/image\/upload\/(?:[^/]+\/)*v\d+\/(.+)\.[a-zA-Z0-9]+$/);
    if (match?.[1]) return match[1];
    const noVer = parsed.pathname.match(/\/image\/upload\/(curalink\/avatars\/[^.]+)/);
    return noVer?.[1] || null;
  } catch {
    return null;
  }
}

export class StorageService {
  async uploadAvatar(userId: string, buffer: Buffer, mimeType: string): Promise<UploadedAvatarResult> {
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');

    const cloudinary = getCloudinaryConfig();
    if (cloudinary && typeof fetch === 'function') {
      try {
        const { cloudName, apiKey, apiSecret } = cloudinary;
        const timestamp = Math.floor(Date.now() / 1000);
        const folder = 'curalink/avatars';
        const publicId = `user_${safeUserId}_${Date.now()}`;

        const signaturePayload =
          `folder=${folder}&overwrite=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
        const signature = crypto.createHash('sha1').update(signaturePayload).digest('hex');

        const form = new FormData();
        form.append('file', `data:${mimeType};base64,${buffer.toString('base64')}`);
        form.append('api_key', apiKey);
        form.append('timestamp', String(timestamp));
        form.append('folder', folder);
        form.append('public_id', publicId);
        form.append('overwrite', 'true');
        form.append('signature', signature);

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.ok) {
          const payload = (await res.json()) as { secure_url?: string };
          if (payload?.secure_url) {
            return {
              avatarUrl: applyCloudinaryOptimization(payload.secure_url),
              provider: 'cloudinary',
            };
          }
        } else {
          const errText = await res.text().catch(() => '');
          console.warn('[StorageService] Cloudinary upload returned non-OK:', res.status, errText.slice(0, 160));
        }
      } catch (err: any) {
        console.warn('[StorageService] Cloudinary upload failed, falling back to local disk:', err?.message || err);
      }
    }

    const avatarDir = path.join(process.cwd(), 'public', 'uploads', 'avatars');
    fs.mkdirSync(avatarDir, { recursive: true });
    const fileName = `${safeUserId}-${Date.now()}.${ext}`;
    const filePath = path.join(avatarDir, fileName);
    fs.writeFileSync(filePath, buffer);

    return {
      avatarUrl: `/uploads/avatars/${fileName}`,
      provider: 'local',
    };
  }

  async deleteAvatar(previousAvatarUrl?: string | null): Promise<void> {
    if (!previousAvatarUrl) return;

    if (previousAvatarUrl.startsWith('/uploads/avatars/')) {
      const avatarDir = path.join(process.cwd(), 'public', 'uploads', 'avatars');
      const oldFile = path.join(avatarDir, path.basename(previousAvatarUrl));
      if (fs.existsSync(oldFile)) {
        fs.unlink(oldFile, () => {});
      }
      return;
    }

    const cloudinary = getCloudinaryConfig();
    if (cloudinary && previousAvatarUrl.includes('res.cloudinary.com')) {
      const publicId = extractCloudinaryPublicId(previousAvatarUrl);
      if (!publicId) return;

      try {
        const { cloudName, apiKey, apiSecret } = cloudinary;
        const timestamp = Math.floor(Date.now() / 1000);
        const signaturePayload = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
        const signature = crypto.createHash('sha1').update(signaturePayload).digest('hex');

        const form = new FormData();
        form.append('public_id', publicId);
        form.append('api_key', apiKey);
        form.append('timestamp', String(timestamp));
        form.append('signature', signature);

        await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`, {
          method: 'POST',
          body: form,
        }).catch(() => {});
      } catch {
        // Non-fatal cleanup
      }
    }
  }
}

export const storageService = new StorageService();
