import { all, get, nowIso, run } from '../db.ts';
import { AppError } from '../http.ts';

export type AttachmentKind = 'boleto' | 'comprovante';
export const MAX_ATTACHMENT_BYTES = 1_100_000;

/** Confere os primeiros bytes: só entra o que realmente é imagem (nunca HTML ou script com extensão trocada). */
export function sniffImage(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-') return 'application/pdf';
  if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** O tipo que o cliente declarou precisa ser o do conteúdo (foto de verdade ou PDF de verdade). */
export function assertFileType(base64: string, declared: string): void {
  const sniffed = sniffImage(Buffer.from(base64.slice(0, 64), 'base64'));
  if (sniffed !== declared) throw new AppError(400, 'invalid_input', 'O arquivo não é do tipo informado.');
}

/** Guarda a foto (ainda sem ligação a nada) e devolve o id. O tipo é decidido pelo conteúdo, não pelo que o cliente disse. */
export async function storeAttachment(kind: AttachmentKind, base64: string, userId: number): Promise<number> {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) throw new AppError(400, 'invalid_input', 'Imagem grande demais.');
  const mime = sniffImage(bytes);
  if (!mime) throw new AppError(400, 'invalid_input', 'O arquivo não é uma imagem nem um PDF válido.');
  const r = await run(
    'INSERT INTO attachments (kind, mime, size_bytes, data, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    kind, mime, bytes.length, bytes, userId, nowIso());
  return r.id;
}

type Target = 'charges' | 'payments';

/**
 * Liga um anexo a uma cobrança ou pagamento. Só vale para o anexo que a própria pessoa enviou,
 * do tipo certo e que ainda não está em uso (senão alguém poderia "roubar" a foto de outro item).
 */
export async function linkAttachment(table: Target, entityId: number, attachmentId: number, userId: number): Promise<void> {
  const kind: AttachmentKind = table === 'charges' ? 'boleto' : 'comprovante';
  const att = await get<{ uploaded_by: number; kind: string }>('SELECT uploaded_by, kind FROM attachments WHERE id = ?', attachmentId);
  if (!att || att.uploaded_by !== userId || att.kind !== kind) throw new AppError(400, 'invalid_input', 'Anexo inválido.');
  const used = await get(
    'SELECT 1 FROM charges WHERE attachment_id = ? UNION ALL SELECT 1 FROM payments WHERE attachment_id = ?', attachmentId, attachmentId);
  if (used) throw new AppError(409, 'duplicate', 'Esse anexo já está em uso.');
  await run(`UPDATE ${table} SET attachment_id = ? WHERE id = ?`, attachmentId, entityId);
}

/** Apaga fotos enviadas que nunca foram ligadas a nada (a pessoa leu e desistiu) e as que ficaram sem dono. */
export async function purgeOrphanAttachments(): Promise<number> {
  const cutoff = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const r = await run(
    `DELETE FROM attachments WHERE created_at < ?
       AND id NOT IN (SELECT attachment_id FROM charges WHERE attachment_id IS NOT NULL)
       AND id NOT IN (SELECT attachment_id FROM payments WHERE attachment_id IS NOT NULL)`, cutoff);
  return r.changes;
}

/** Quem pode ver: o autor enquanto está pendente; depois de ligado, qualquer morador logado. */
export async function readAttachment(id: number, userId: number): Promise<{ mime: string; data: Uint8Array }> {
  const row = await get<{ mime: string; data: ArrayBuffer | Uint8Array; uploaded_by: number }>(
    'SELECT mime, data, uploaded_by FROM attachments WHERE id = ?', id);
  if (!row) throw new AppError(404, 'not_found', 'Imagem não encontrada.');
  if (row.uploaded_by !== userId) {
    const linked = await all('SELECT 1 FROM charges WHERE attachment_id = ? UNION ALL SELECT 1 FROM payments WHERE attachment_id = ?', id, id);
    if (linked.length === 0) throw new AppError(404, 'not_found', 'Imagem não encontrada.');
  }
  return { mime: row.mime, data: row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data) };
}
