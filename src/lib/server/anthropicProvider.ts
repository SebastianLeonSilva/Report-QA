import Anthropic from '@anthropic-ai/sdk';
import { buildUserContent, SYSTEM_PROMPT } from '@/lib/prompt';
import { errorEvent, MAX_OUTPUT_TOKENS, NOT_CONFIGURED_MESSAGE, type AiProvider } from './aiProvider';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';

const toErrorEvent: AiProvider['toErrorEvent'] = (error) => {
  if (error instanceof Anthropic.RateLimitError) {
    return errorEvent('rate_limited', 'Too many requests right now. Wait a moment and try again.');
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return errorEvent('upstream_unavailable', NOT_CONFIGURED_MESSAGE);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return errorEvent('network', 'Could not reach the AI service. Check the connection and try again.');
  }
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500) {
    return errorEvent('upstream_unavailable', 'The AI service is having problems. Try again in a few minutes.');
  }
  if (error instanceof Anthropic.APIError) {
    return errorEvent('unknown', 'The AI service rejected the request.');
  }
  return errorEvent('unknown', 'Something went wrong while generating the tests.');
};

const stream: AiProvider['stream'] = async ({ request, signal, onText }) => {
  // Created per request: the constructor needs ANTHROPIC_API_KEY, which may be missing when only Gemini is set up.
  const client = new Anthropic();
  const claudeStream = client.beta.messages.stream(
    {
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      output_config: { effort: 'medium' },
      // If a safety classifier declines, the API retries the same request on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserContent(request) }],
    },
    // Cancelling in the browser aborts the request to the API too, so no tokens are wasted.
    { signal },
  );

  claudeStream.on('text', onText);

  const message = await claudeStream.finalMessage();
  if (message.stop_reason === 'refusal') return { kind: 'refused' };
  return { kind: 'done', truncated: message.stop_reason === 'max_tokens' };
};

export const anthropicProvider: AiProvider = { stream, toErrorEvent };
