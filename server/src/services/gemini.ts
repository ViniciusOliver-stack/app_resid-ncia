import { config } from '../config.ts';
import { AppError, rateLimit } from '../http.ts';

export type VisionImage = { mime: string; data: string };

/** Limite de leituras por pessoa (notas, boletos e comprovantes juntos): protege a cota gratuita do Google. */
export const scanLimit = (userId: number): Promise<void> => rateLimit(`scan:${userId}`, 20, 60 * 60_000);

/**
 * Chama o Gemini com imagens e devolve o JSON da resposta (já decodificado, ainda sem validar).
 * As imagens vão só na memória, direto para a API do Google; nada é gravado aqui.
 */
export async function askGemini(opts: { system: string; text: string; schema: unknown; images: VisionImage[]; maxOutputTokens?: number }): Promise<unknown> {
  const { apiKey, model } = config.gemini;
  if (!apiKey) throw new AppError(503, 'scan_disabled', 'A leitura por foto não está configurada neste servidor.');

  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(50_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: [{
          role: 'user',
          parts: [{ text: opts.text }, ...opts.images.map((img) => ({ inlineData: { mimeType: img.mime, data: img.data } }))],
        }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: opts.schema, maxOutputTokens: opts.maxOutputTokens ?? 16_384 },
      }),
    });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new AppError(504, 'scan_timeout', timeout ? 'A leitura demorou demais. Tente de novo, com menos fotos.' : 'Não consegui falar com o serviço de leitura.');
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('Gemini respondeu', res.status, detail.slice(0, 500));
    if (res.status === 429) throw new AppError(429, 'scan_quota', 'O limite gratuito de leituras foi atingido. Tente mais tarde ou preencha à mão.');
    if (res.status === 404) throw new AppError(502, 'scan_model', `O modelo "${model}" não existe mais. Troque a variável GEMINI_MODEL.`);
    if (res.status === 400 || res.status === 403) throw new AppError(502, 'scan_key', 'O serviço de leitura recusou a chamada. Confira a chave GEMINI_API_KEY.');
    throw new AppError(502, 'scan_failed', 'O serviço de leitura falhou. Tente de novo.');
  }

  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  };
  if (body.promptFeedback?.blockReason) throw new AppError(422, 'scan_blocked', 'Não foi possível ler esta imagem.');
  const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(502, 'scan_failed', 'Não entendi a resposta da leitura. Tente de novo com uma foto mais nítida.');
  }
}
