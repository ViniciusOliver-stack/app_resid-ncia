import { Hono } from 'hono';
import { idParam, requireAuth, requirePasswordChanged, type Env } from '../http.ts';
import { readAttachment } from '../services/attachments.ts';

/** Entrega a foto de um boleto ou comprovante, só para quem está logado. */
export const attachments = new Hono<Env>();
attachments.use(requireAuth, requirePasswordChanged);

attachments.get('/:id', async (c) => {
  const file = await readAttachment(idParam(c), c.get('user').id);
  return c.body(file.data as Uint8Array<ArrayBuffer>, 200, {
    'Content-Type': file.mime,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': 'inline',
  });
});
