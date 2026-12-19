import type { ProviderId } from '@/lib/providers';
import { errorEvent, NOT_CONFIGURED_MESSAGE, type AiProvider } from '@/lib/server/aiProvider';
import { anthropicProvider } from '@/lib/server/anthropicProvider';
import { geminiProvider } from '@/lib/server/geminiProvider';
import { hasProviderKey, PROVIDER_KEY_ENV } from '@/lib/server/providerKeys';
import { encodeEvent, validateGenerationRequest, type GenerationEvent } from '@/lib/testGeneration';

const PROVIDERS: Record<ProviderId, AiProvider> = {
  anthropic: anthropicProvider,
  gemini: geminiProvider,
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

  const providerId = validation.request.provider ?? 'anthropic';
  // Without a key the SDK would fail with a generic error, so the server says what is missing.
  if (!hasProviderKey(providerId)) {
    console.error(`[generate-tests] ${PROVIDER_KEY_ENV[providerId]} is not set`);
    return Response.json(errorEvent('upstream_unavailable', NOT_CONFIGURED_MESSAGE), { status: 503 });
  }
  const provider = PROVIDERS[providerId];

  const encoder = new TextEncoder();
  // Set when the stream is closed by us or cancelled by the client, so nothing is written to a closed stream.
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: GenerationEvent) => {
        if (!closed) controller.enqueue(encoder.encode(encodeEvent(event)));
      };

      try {
        const result = await provider.stream({
          request: validation.request,
          signal: request.signal,
          onText: (text) => send({ type: 'text', text }),
        });

        if (result.kind === 'refused') {
          send(errorEvent('refused', 'The AI declined to generate tests for this input.'));
        } else {
          send({ type: 'done', truncated: result.truncated });
        }
      } catch (error) {
        // A cancelled request is the user's choice, not a failure: there is nothing to report.
        if (request.signal.aborted) return;
        console.error('[generate-tests] generation failed:', error);
        send(provider.toErrorEvent(error));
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
