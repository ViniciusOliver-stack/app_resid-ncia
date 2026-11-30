/**
 * Reduz a foto antes de enviar: o celular tira imagens de vários MB e a Vercel só aceita ~4,5 MB por requisição.
 * Mantém a resolução alta o bastante para ler letra miúda de nota fiscal.
 */
export type Photo = { mime: 'image/jpeg' | 'application/pdf' | 'text/xml'; data: string };

const STEPS: { side: number; quality: number }[] = [
  { side: 2200, quality: 0.82 },
  { side: 2000, quality: 0.72 },
  { side: 1700, quality: 0.65 },
  { side: 1400, quality: 0.6 },
  { side: 1100, quality: 0.55 },
];

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', quality));
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Tipos de arquivo aceitos no seletor: foto, PDF e (só na nota de mercado) XML. */
export const ACCEPT_DOCS = 'image/*,application/pdf';
export const ACCEPT_DOCS_XML = 'image/*,application/pdf,text/xml,application/xml,.xml';

/**
 * Prepara um arquivo para envio: foto é reduzida; PDF e XML vão como estão (só confere o tamanho).
 * `allowXml`: o XML só faz sentido na nota fiscal de mercado.
 */
export async function prepareFile(file: File, maxChars: number, allowXml = false): Promise<Photo> {
  const name = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || name.endsWith('.pdf');
  const isXml = file.type.includes('xml') || name.endsWith('.xml');
  if (!isPdf && !isXml) return compressPhoto(file, maxChars);
  if (isXml && !allowXml) throw new Error('Aqui só aceito foto ou PDF. O XML vale apenas para a nota de mercado.');
  const data = await toBase64(file);
  if (data.length > maxChars) {
    throw new Error(`O ${isPdf ? 'PDF' : 'XML'} é grande demais (limite de cerca de ${Math.floor((maxChars * 0.75) / 1024)} KB). Tire uma foto no lugar.`);
  }
  return { mime: isPdf ? 'application/pdf' : 'text/xml', data };
}

/** `maxChars`: tamanho máximo do texto base64 de cada foto. */
export async function compressPhoto(file: File, maxChars: number): Promise<Photo> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Não consegui abrir essa imagem. Use uma foto JPG, PNG ou WebP.');
  }
  try {
    let last = '';
    for (const step of STEPS) {
      const scale = Math.min(1, step.side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Seu navegador não conseguiu preparar a imagem.');
      ctx.fillStyle = '#fff'; // PNG com transparência vira fundo branco, não preto
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      last = await toBase64(await toBlob(canvas, step.quality));
      if (last.length <= maxChars) return { mime: 'image/jpeg', data: last };
    }
    throw new Error('A foto ficou grande demais mesmo reduzida. Tente tirar de mais perto, em partes.');
  } finally {
    bitmap.close();
  }
}
