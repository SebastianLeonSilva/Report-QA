import { ApiError, FinishReason, GoogleGenAI, type Part } from '@google/genai';
import { buildUserText, SYSTEM_PROMPT } from '@/lib/prompt';
import { errorEvent, MAX_OUTPUT_TOKENS, NOT_CONFIGURED_MESSAGE, type AiProvider } from './aiProvider';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

// Gemini stops with one of these when its safety filters block the answer.
const BLOCKED_REASONS: ReadonlySet<FinishReason> = new Set([
  FinishReason.SAFETY,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
  FinishReason.RECITATION,
]);

const toErrorEvent: AiProvider['toErrorEvent'] = (error) => {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return errorEvent(
        'rate_limited',
        'The Gemini free quota is used up for now. Wait a moment, or try again tomorrow if it was the daily limit.',
      );
    }
    // An invalid key comes back as 400 ("API key not valid"); a key without access as 401 or 403.
    if (error.status === 401 || error.status === 403 || /api key/i.test(error.message)) {
      return errorEvent('upstream_unavailable', NOT_CONFIGURED_MESSAGE);
    }
    if (error.status >= 500) {
      return errorEvent('upstream_unavailable', 'The AI service is having problems. Try again in a few minutes.');
    }
    return errorEvent('unknown', 'The AI service rejected the request.');
  }
  // fetch rejects with a TypeError when the service can't be reached.
  if (error instanceof TypeError) {
    return errorEvent('network', 'Could not reach the AI service. Check the connection and try again.');
  }
  return errorEvent('unknown', 'Something went wrong while generating the tests.');
};

const stream: AiProvider['stream'] = async ({ request, signal, onText }) => {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const images: Part[] = (request.images ?? []).map((image) => ({
    inlineData: { mimeType: image.mediaType, data: image.data },
  }));

  const response = await ai.models.generateContentStream({
    model: MODEL,
    contents: [...images, { text: buildUserText(request) }],
    config: {
      systemInstruction: SYSTEM_PROMPT,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // Stops reading when the browser cancels; Gemini may still finish the answer on its side.
      abortSignal: signal,
    },
  });

  let finishReason: FinishReason | undefined;
  for await (const chunk of response) {
    if (chunk.promptFeedback?.blockReason) return { kind: 'refused' };
    const text = chunk.text;
    if (text) onText(text);
    finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
  }

  if (finishReason && BLOCKED_REASONS.has(finishReason)) return { kind: 'refused' };
  return { kind: 'done', truncated: finishReason === FinishReason.MAX_TOKENS };
};

export const geminiProvider: AiProvider = { stream, toErrorEvent };
