import type { GenerationErrorCode, GenerationEvent, GenerationRequest } from './testGeneration';

// A normal Error plus the code sent by the server, so the UI can show its message.
export type GenerationError = Error & { name: 'GenerationError'; code: GenerationErrorCode };

export const generationError = (code: GenerationErrorCode, message: string): GenerationError =>
  Object.assign(new Error(message), { name: 'GenerationError' as const, code });

export const isGenerationError = (error: unknown): error is GenerationError =>
  error instanceof Error && error.name === 'GenerationError' && 'code' in error;

type Options = {
  onText: (text: string) => void;
  signal?: AbortSignal;
};

type ErrorEvent = Extract<GenerationEvent, { type: 'error' }>;

// An error response may come from a proxy or the platform instead of our route, so its body
// may not be JSON. In that case there is no event to read and the caller reports the status.
const readErrorEvent = async (response: Response): Promise<ErrorEvent | null> => {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  const event = body as Partial<GenerationEvent> | null;
  return event?.type === 'error' ? (event as ErrorEvent) : null;
};

const parseEvent = (line: string): GenerationEvent => {
  try {
    return JSON.parse(line) as GenerationEvent;
  } catch {
    throw generationError('unknown', 'The server sent an answer that could not be read. Try again.');
  }
};

// A dropped connection while streaming rejects the read; cancelling rejects it with the AbortError.
const readChunk = async (reader: ReadableStreamDefaultReader<string>, signal?: AbortSignal) => {
  try {
    return await reader.read();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw generationError('network', 'The connection was lost while the tests were being written. Try again.');
  }
};

// Sends the feature to /api/generate-tests and reads the NDJSON stream line by line.
// Resolves when the stream finishes; rejects with GenerationError, or with fetch's
// AbortError when the signal is aborted.
export const generateTests = async (
  request: GenerationRequest,
  { onText, signal }: Options,
): Promise<{ truncated: boolean }> => {
  let response: Response;
  try {
    response = await fetch('/api/generate-tests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw generationError('network', 'Could not reach the server. Check your connection.');
  }

  if (!response.ok || !response.body) {
    const event = await readErrorEvent(response);
    if (event) throw generationError(event.code, event.message);
    throw generationError('unknown', `The server answered ${response.status}.`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';

  const handleLine = (line: string): { truncated: boolean } | null => {
    if (!line.trim()) return null;
    const event = parseEvent(line);
    if (event.type === 'text') {
      onText(event.text);
      return null;
    }
    if (event.type === 'error') throw generationError(event.code, event.message);
    return { truncated: event.truncated };
  };

  for (;;) {
    const { value, done } = await readChunk(reader, signal);
    if (done) break;
    buffer += value;

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const result = handleLine(line);
      if (result) return result;
    }
  }

  const result = handleLine(buffer);
  if (result) return result;

  throw generationError('network', 'The connection closed before the tests were complete.');
};
