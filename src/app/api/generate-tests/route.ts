import Anthropic from '@anthropic-ai/sdk';
import { buildUserContent, SYSTEM_PROMPT } from '@/lib/prompt';
import {
  encodeEvent,
  validateGenerationRequest,
  type GenerationErrorCode,
  type GenerationEvent,
} from '@/lib/testGeneration';

const client = new Anthropic();

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
const MAX_TOKENS = 16_000;

const errorEvent = (code: GenerationErrorCode, message: string): GenerationEvent => ({ type: 'error', code, message });

const toErrorEvent = (error: unknown): GenerationEvent => {
  if (error instanceof Anthropic.RateLimitError) {
    return errorEvent('rate_limited', 'Too many requests right now. Wait a moment and try again.');
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return errorEvent('upstream_unavailable', 'The AI service is not configured on the server.');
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

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(errorEvent('invalid_request', 'The request body must be JSON.'), { status: 400 });
  }

  const validation = validateGenerationRequest(body);
  if (!validation.ok) {
    return Response.json(errorEvent(validation.code, validation.message), { status: 400 });
  }

  const encoder = new TextEncoder();
  // Set when the stream is closed by us or cancelled by the client, so nothing is written to a closed stream.
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: GenerationEvent) => {
        if (!closed) controller.enqueue(encoder.encode(encodeEvent(event)));
      };

      try {
        const claudeStream = client.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: MAX_TOKENS,
            output_config: { effort: 'medium' },
            // If a safety classifier declines, the API retries the same request on a fallback model.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: buildUserContent(validation.request) }],
          },
          // Cancelling in the browser aborts the request to the API too, so no tokens are wasted.
          { signal: request.signal },
        );

        claudeStream.on('text', (text) => send({ type: 'text', text }));

        const message = await claudeStream.finalMessage();

        if (message.stop_reason === 'refusal') {
          send(errorEvent('refused', 'The AI declined to generate tests for this input.'));
        } else {
          send({ type: 'done', truncated: message.stop_reason === 'max_tokens' });
        }
      } catch (error) {
        // A cancelled request is the user's choice, not a failure: there is nothing to report.
        if (request.signal.aborted) return;
        console.error('[generate-tests] generation failed:', error);
        send(toErrorEvent(error));
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    // The client went away (tab closed or request cancelled): stop writing to the stream.
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
