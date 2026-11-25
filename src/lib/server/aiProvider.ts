import type { GenerationErrorCode, GenerationEvent, GenerationRequest } from '@/lib/testGeneration';

// What the API route needs from each AI provider: stream the answer and explain its errors.

export const MAX_OUTPUT_TOKENS = 16_000;

export type StreamArgs = {
  request: GenerationRequest;
  /** Aborted when the browser cancels the request. */
  signal: AbortSignal;
  onText: (text: string) => void;
};

export type StreamResult = { kind: 'done'; truncated: boolean } | { kind: 'refused' };

export type AiProvider = {
  stream: (args: StreamArgs) => Promise<StreamResult>;
  /** Turns an error thrown by `stream` into the event the browser shows. */
  toErrorEvent: (error: unknown) => GenerationEvent;
};

export const errorEvent = (code: GenerationErrorCode, message: string): GenerationEvent => ({
  type: 'error',
  code,
  message,
});

export const NOT_CONFIGURED_MESSAGE = 'The AI service is not configured on the server.';
