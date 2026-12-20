import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

export const TIKTOK_TOKEN_STORE_PATH = '.tiktok-refresh-token.enc.json';

function encryptionKey() {
  const secret = process.env.TIKTOK_TOKEN_ENCRYPTION_KEY?.trim();
  if (!secret) return null;
  return createHash('sha256').update(secret).digest();
}

export async function loadTikTokRefreshToken() {
  if (process.env.TIKTOK_REFRESH_TOKEN?.trim()) return process.env.TIKTOK_REFRESH_TOKEN.trim();
  const key = encryptionKey();
  if (!key) return null;
  try {
    const stored = JSON.parse(await readFile(TIKTOK_TOKEN_STORE_PATH, 'utf8'));
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(stored.tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(stored.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw new Error('Refresh token TikTok tersimpan tidak bisa dibuka. Periksa TIKTOK_TOKEN_ENCRYPTION_KEY.');
  }
}

export async function saveTikTokRefreshToken(refreshToken) {
  const key = encryptionKey();
  if (!key || !refreshToken) return false;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
  const stored = {
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
  await writeFile(TIKTOK_TOKEN_STORE_PATH, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 });
  return true;
}
