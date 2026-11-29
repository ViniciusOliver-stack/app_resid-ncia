import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { config } from '../config.ts';

const PERIOD = 30;

export function newSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

function totp(secret: string, label: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: 'Casa',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: PERIOD,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}

export function otpauthUrl(secret: string, username: string): string {
  return totp(secret, username).toString();
}

/**
 * Valida o código aceitando ±1 janela de 30s.
 * Devolve o passo de tempo usado, para o chamador recusar reuso do mesmo código.
 */
export function verifyTotp(secret: string, token: string): number | null {
  if (!/^\d{6}$/.test(token)) return null;
  const delta = totp(secret, '').validate({ token, window: 1 });
  if (delta === null) return null;
  return Math.floor(Date.now() / 1000 / PERIOD) + delta;
}

// Segredo de 2FA cifrado em repouso com AES-256-GCM: iv.tag.ciphertext
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.secret, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

export function decryptSecret(stored: string): string {
  const [iv, tag, data] = stored.split('.').map((p) => Buffer.from(p, 'base64url'));
  if (!iv || !tag || !data) throw new Error('Segredo de 2FA corrompido.');
  const decipher = createDecipheriv('aes-256-gcm', config.secret, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Códigos de recuperação de uso único, no formato xxxxx-xxxxx. */
export function generateRecoveryCodes(count = 8): string[] {
  const part = () => Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return Array.from({ length: count }, () => `${part()}-${part()}`);
}

export const normalizeRecoveryCode = (code: string): string => code.trim().toLowerCase().replace(/\s+/g, '');

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}
