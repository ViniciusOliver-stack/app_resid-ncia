import { config } from '../config.ts';
import { AppError, rateLimit } from '../http.ts';

/** Arquivo para leitura: foto, PDF ou XML (nota fiscal eletrônica). `data` em base64. */
export type VisionImage = { mime: string; data: string };

const API = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_XML_CHARS = 200_000;

/** Limite de leituras por pessoa (notas, boletos e comprovantes juntos): protege a cota gratuita do Google. */
export const scanLimit = (userId: number): Promise<void> => rateLimit(`scan:${userId}`, 20, 60 * 60_000);

/** Modelo descoberto automaticamente (vale enquanto o processo vive). */
let discovered: string | undefined;

/**
 * Os nomes dos modelos mudam e os antigos são desligados. Em vez de depender de um nome fixo, pergunta ao Google
 * quais modelos aceitam `generateContent` e escolhe o "flash" estável de maior versão (rápido e dentro do plano gratuito).
 */
async function discoverModel(apiKey: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    const names = (body.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''));
    // Estáveis: gemini-<versão>-flash (sem lite, preview, imagem, áudio...). Maior versão primeiro.
    const stable = names
      .map((n) => ({ n, v: /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(n)?.[1] }))
      .filter((x): x is { n: string; v: string } => Boolean(x.v))
      .sort((a, b) => Number(b.v) - Number(a.v));
    return stable[0]?.n ?? names.find((n) => n === 'gemini-flash-latest') ?? names.find((n) => /^gemini-[\d.]+-flash-lite$/.test(n));
  } catch {
    return undefined;
  }
}

function part(file: VisionImage): unknown {
  if (file.mime === 'text/xml' || file.mime === 'application/xml') {
    const text = Buffer.from(file.data, 'base64').toString('utf8').slice(0, MAX_XML_CHARS);
    return { text: `Conteúdo do arquivo XML da nota:\n${text}` };
  }
  return { inlineData: { mimeType: file.mime, data: file.data } };
}

/**
 * Chama o Gemini com fotos, PDFs e XMLs e devolve o JSON da resposta (já decodificado, ainda sem validar).
 * Os arquivos vão só na memória, direto para a API do Google; nada é gravado aqui.
 */
export async function askGemini(opts: { system: string; text: string; schema: unknown; images: VisionImage[]; maxOutputTokens?: number }): Promise<unknown> {
  const { apiKey } = config.gemini;
  if (!apiKey) throw new AppError(503, 'scan_disabled', 'A leitura por foto não está configurada neste servidor.');

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: 'user', parts: [{ text: opts.text }, ...opts.images.map(part)] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: opts.schema, maxOutputTokens: opts.maxOutputTokens ?? 16_384 },
  });

  const call = async (model: string): Promise<Response> => {
    try {
      return await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(50_000),
        body,
      });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new AppError(504, 'scan_timeout', timeout ? 'A leitura demorou demais. Tente de novo, com menos arquivos.' : 'Não consegui falar com o serviço de leitura.');
    }
  };

  let model = config.gemini.model ?? discovered ?? (await discoverModel(apiKey));
  if (!model) throw new AppError(502, 'scan_model', 'Não achei um modelo disponível no Google. Defina a variável GEMINI_MODEL.');
  if (!config.gemini.model) discovered = model;

  let res = await call(model);
  if (res.status === 404) {
    // O modelo saiu do ar: procura um que exista agora e tenta uma vez mais.
    console.error('Gemini: modelo não encontrado', model);
    const next = await discoverModel(apiKey);
    if (next && next !== model) {
      model = next;
      if (!config.gemini.model) discovered = next;
      res = await call(model);
    }
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('Gemini respondeu', res.status, detail.slice(0, 500));
    if (res.status === 429) throw new AppError(429, 'scan_quota', 'O limite gratuito de leituras foi atingido. Tente mais tarde ou preencha à mão.');
    if (res.status === 404) throw new AppError(502, 'scan_model', `O modelo "${model}" não existe mais e não achei outro. Troque a variável GEMINI_MODEL.`);
    if (res.status === 400 || res.status === 403) throw new AppError(502, 'scan_key', 'O serviço de leitura recusou a chamada. Confira a chave GEMINI_API_KEY.');
    throw new AppError(502, 'scan_failed', 'O serviço de leitura falhou. Tente de novo.');
  }

  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  };
  if (json.promptFeedback?.blockReason) throw new AppError(422, 'scan_blocked', 'Não foi possível ler este arquivo.');
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(502, 'scan_failed', 'Não entendi a resposta da leitura. Tente de novo com um arquivo mais nítido.');
  }
}
