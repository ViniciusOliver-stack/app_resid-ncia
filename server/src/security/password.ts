import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as ptBr from '@zxcvbn-ts/language-pt-br';

const estimator = new ZxcvbnFactory({
  graphs: common.adjacencyGraphs,
  dictionary: { ...common.dictionary, ...ptBr.dictionary },
  translations: ptBr.translations,
});

// Parâmetros recomendados pela OWASP para scrypt.
const N = 2 ** 17;
const R = 8;
const P = 1;
const KEYLEN = 32;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r, p, maxmem: 256 * n * r }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(password, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Hash de referência para gastar o mesmo tempo quando o usuário não existe. */
export const dummyHash: Promise<string> = hashPassword(randomBytes(16).toString('hex'));

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const PASSWORD_MIN_SCORE = 3;

export type PasswordCheck = { ok: true } | { ok: false; reason: string };

/** Regra única de senha forte, aplicada no servidor (a tela só espelha). */
export function checkPassword(password: string, context: string[]): PasswordCheck {
  if (password.length < PASSWORD_MIN) return { ok: false, reason: `Use pelo menos ${PASSWORD_MIN} caracteres.` };
  if (password.length > PASSWORD_MAX) return { ok: false, reason: `Use no máximo ${PASSWORD_MAX} caracteres.` };
  const result = estimator.check(password, context.filter(Boolean));
  if (result.score < PASSWORD_MIN_SCORE) {
    const hint = result.feedback.warning || result.feedback.suggestions[0];
    return { ok: false, reason: hint ? `Senha fraca. ${hint}` : 'Senha fraca. Tente uma frase mais longa e menos previsível.' };
  }
  return { ok: true };
}

// Sem caracteres ambíguos (0/O, 1/l/I) para ditar ou copiar sem erro.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Senha temporária gerada pelo admin: 4 grupos de 5, ~115 bits. */
export function generatePassword(): string {
  const group = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return [group(), group(), group(), group()].join('-');
}
