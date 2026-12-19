import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTests, generationError, isGenerationError } from './generateTests';

const request = { feature: 'Login', description: 'Signs in.' };

const streamResponse = (chunks: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(new TextEncoder().encode(chunk)));
        controller.close();
      },
    }),
    { status: 200 },
  );

const mockFetch = (response: Response | Error | DOMException) => {
  const fetchMock = vi.fn(() => (response instanceof Response ? Promise.resolve(response) : Promise.reject(response)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => vi.unstubAllGlobals());

describe('isGenerationError', () => {
  it('recognizes the errors created by generationError and nothing else', () => {
    expect(isGenerationError(generationError('network', 'offline'))).toBe(true);
    expect(isGenerationError(new Error('offline'))).toBe(false);
    expect(isGenerationError({ name: 'GenerationError', code: 'network' })).toBe(false);
  });
});

describe('generateTests', () => {
  it('posts the request and passes every text event on, even when a line is split across chunks', async () => {
    const fetchMock = mockFetch(
      streamResponse([
        '{"type":"text","text":"## Sum',
        'mary"}\n{"type":"text","text":" ok"}\n',
        '{"type":"done","truncated":false}\n',
      ]),
    );
    const onText = vi.fn();

    await expect(generateTests(request, { onText })).resolves.toEqual({ truncated: false });

    expect(onText.mock.calls).toEqual([['## Summary'], [' ok']]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/generate-tests',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(request) }),
    );
  });

  it('reports a truncated answer', async () => {
    mockFetch(streamResponse(['{"type":"done","truncated":true}']));
    await expect(generateTests(request, { onText: vi.fn() })).resolves.toEqual({ truncated: true });
  });

  it('rejects with the error event sent in the stream', async () => {
    mockFetch(
      streamResponse(['{"type":"text","text":"a"}\n{"type":"error","code":"rate_limited","message":"Wait."}\n']),
    );
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toMatchObject({
      code: 'rate_limited',
      message: 'Wait.',
    });
  });

  it('rejects with the validation error of a 400 response', async () => {
    mockFetch(
      Response.json({ type: 'error', code: 'missing_field', message: 'Add the name of the feature.' }, { status: 400 }),
    );
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toEqual(
      generationError('missing_field', 'Add the name of the feature.'),
    );
  });

  it('rejects with a generic error when the response is not an error event', async () => {
    mockFetch(new Response('Bad gateway', { status: 502 }));
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toMatchObject({
      code: 'unknown',
      message: 'The server answered 502.',
    });
  });

  it('rejects with a network error when fetch fails', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toMatchObject({ code: 'network' });
  });

  it('rejects when the stream ends without a done event', async () => {
    mockFetch(streamResponse(['{"type":"text","text":"a"}\n']));
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toMatchObject({
      code: 'network',
      message: 'The connection closed before the tests were complete.',
    });
  });

  it('rejects with a readable error when a line of the stream is not valid JSON', async () => {
    mockFetch(streamResponse(['{"type":"text","text":"a"}\n', 'not json\n']));
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toEqual(
      generationError('unknown', 'The server sent an answer that could not be read. Try again.'),
    );
  });

  it('rejects with a network error when the connection drops while streaming', async () => {
    const dropped = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"type":"text","text":"a"}\n'));
          controller.error(new TypeError('network error'));
        },
      }),
    );
    mockFetch(dropped);
    await expect(generateTests(request, { onText: vi.fn() })).rejects.toEqual(
      generationError('network', 'The connection was lost while the tests were being written. Try again.'),
    );
  });

  it('rethrows the abort error when the request is cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const abortError = new DOMException('Aborted', 'AbortError');
    mockFetch(abortError);
    await expect(generateTests(request, { onText: vi.fn(), signal: controller.signal })).rejects.toBe(abortError);
  });
});
