// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { streamMock, geminiStreamMock } = vi.hoisted(() => ({ streamMock: vi.fn(), geminiStreamMock: vi.fn() }));

vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const { default: Actual } = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  // The route calls `new Anthropic()`; a regular function that returns the fake client works with `new`.
  const FakeAnthropic = Object.assign(
    function FakeAnthropic() {
      return { beta: { messages: { stream: streamMock } } };
    },
    {
      RateLimitError: Actual.RateLimitError,
      AuthenticationError: Actual.AuthenticationError,
      APIConnectionError: Actual.APIConnectionError,
      APIError: Actual.APIError,
    },
  );
  return { default: FakeAnthropic };
});

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  function FakeGoogleGenAI() {
    return { models: { generateContentStream: geminiStreamMock } };
  }
  return { ...actual, GoogleGenAI: FakeGoogleGenAI };
});

const Anthropic = (await vi.importActual<typeof import('@anthropic-ai/sdk')>('@anthropic-ai/sdk')).default;
const { ApiError, FinishReason } = await vi.importActual<typeof import('@google/genai')>('@google/genai');
const { POST } = await import('./route');

type FakeStream = { texts?: string[]; stopReason?: string; error?: unknown };

const fakeStream = ({ texts = [], stopReason = 'end_turn', error }: FakeStream) => {
  const listeners: ((text: string) => void)[] = [];
  return {
    on: (_event: 'text', listener: (text: string) => void) => listeners.push(listener),
    finalMessage: async () => {
      texts.forEach((text) => listeners.forEach((listener) => listener(text)));
      if (error) throw error;
      return { stop_reason: stopReason };
    },
  };
};

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/generate-tests', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

const events = async (response: Response) =>
  (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

const valid = { feature: 'Login', description: 'Signs in.' };

beforeEach(() => {
  streamMock.mockReset();
  geminiStreamMock.mockReset();
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-anthropic-key');
  vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/generate-tests', () => {
  it('rejects a body that is not JSON', async () => {
    const response = await post('nope');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ type: 'error', code: 'invalid_request' });
    expect(streamMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid request without calling the model', async () => {
    const response = await post({ feature: 'Login' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      type: 'error',
      code: 'missing_field',
      message: 'Describe what the feature does.',
    });
    expect(streamMock).not.toHaveBeenCalled();
  });

  it.each([
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['gemini', 'GEMINI_API_KEY'],
  ])('answers 503 and logs which key is missing when %s has no key', async (provider, envName) => {
    vi.stubEnv(envName, '');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await post({ ...valid, provider });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      type: 'error',
      code: 'upstream_unavailable',
      message: 'The AI service is not configured on the server.',
    });
    expect(log).toHaveBeenCalledWith(`[generate-tests] ${envName} is not set`);
    expect(streamMock).not.toHaveBeenCalled();
    expect(geminiStreamMock).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('streams the text and ends with done', async () => {
    streamMock.mockReturnValue(fakeStream({ texts: ['## Summary', '\nok'] }));

    const response = await post(valid);

    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    expect(await events(response)).toEqual([
      { type: 'text', text: '## Summary' },
      { type: 'text', text: '\nok' },
      { type: 'done', truncated: false },
    ]);
  });

  it('sends the system prompt, the user content and the fallback setting', async () => {
    streamMock.mockReturnValue(fakeStream({}));
    await (await post({ ...valid, focus: 'Wrong passwords' })).text();

    const [params, options] = streamMock.mock.calls[0];
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
      system: expect.stringContaining('## Test file'),
    });
    expect(params.messages[0].content.at(-1).text).toContain('<focus>\nWrong passwords\n</focus>');
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('marks an answer cut by max_tokens as truncated', async () => {
    streamMock.mockReturnValue(fakeStream({ texts: ['a'], stopReason: 'max_tokens' }));
    expect((await events(await post(valid))).at(-1)).toEqual({ type: 'done', truncated: true });
  });

  it('turns a refusal into an error event', async () => {
    streamMock.mockReturnValue(fakeStream({ stopReason: 'refusal' }));
    expect(await events(await post(valid))).toEqual([
      { type: 'error', code: 'refused', message: 'The AI declined to generate tests for this input.' },
    ]);
  });

  it.each([
    ['rate_limited', new Anthropic.RateLimitError(429, undefined, 'rate limited', new Headers())],
    ['upstream_unavailable', new Anthropic.AuthenticationError(401, undefined, 'bad key', new Headers())],
    ['upstream_unavailable', new Anthropic.InternalServerError(500, undefined, 'boom', new Headers())],
    ['network', new Anthropic.APIConnectionError({ message: 'offline' })],
    ['unknown', new Anthropic.BadRequestError(400, undefined, 'bad', new Headers())],
    ['unknown', new Error('unexpected')],
  ])('maps the API error to %s and logs it on the server', async (code, error) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    streamMock.mockReturnValue(fakeStream({ texts: ['partial'], error }));
    const result = await events(await post(valid));
    expect(result[0]).toEqual({ type: 'text', text: 'partial' });
    expect(result.at(-1)).toMatchObject({ type: 'error', code });
    expect(log).toHaveBeenCalledWith('[generate-tests] generation failed:', error);
    log.mockRestore();
  });

  it('stops writing when the client cancels the stream', async () => {
    const listeners: ((text: string) => void)[] = [];
    let finish = () => {};
    streamMock.mockReturnValue({
      on: (_event: 'text', listener: (text: string) => void) => listeners.push(listener),
      finalMessage: () =>
        new Promise((resolve) => {
          finish = () => {
            listeners.forEach((listener) => listener('late text'));
            resolve({ stop_reason: 'end_turn' });
          };
        }),
    });

    const response = await post(valid);
    await response.body?.cancel();

    // Text arriving after the cancel must not be written to the closed stream (that would throw).
    expect(() => finish()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

type FakeChunk = { text?: string; finishReason?: string; blockReason?: string };

const geminiStream = (chunks: FakeChunk[], error?: unknown) =>
  (async function* () {
    for (const { text, finishReason, blockReason } of chunks) {
      yield {
        text,
        candidates: finishReason ? [{ finishReason }] : [],
        promptFeedback: blockReason ? { blockReason } : undefined,
      };
    }
    if (error) throw error;
  })();

describe('POST /api/generate-tests with Gemini', () => {
  const gemini = { ...valid, provider: 'gemini' };

  it('streams the text with the same prompt and ends with done', async () => {
    geminiStreamMock.mockResolvedValue(
      geminiStream([{ text: '## Summary' }, { text: '\nok', finishReason: FinishReason.STOP }]),
    );

    const response = await post({ ...gemini, images: [{ mediaType: 'image/png', data: 'AAAA' }] });

    expect(await events(response)).toEqual([
      { type: 'text', text: '## Summary' },
      { type: 'text', text: '\nok' },
      { type: 'done', truncated: false },
    ]);
    const [params] = geminiStreamMock.mock.calls[0];
    expect(params.model).toBe('gemini-3.8-flash');
    expect(params.config).toMatchObject({
      systemInstruction: expect.stringContaining('## Test file'),
      maxOutputTokens: 16_000,
      abortSignal: expect.any(AbortSignal),
    });
    expect(params.contents[0]).toEqual({ inlineData: { mimeType: 'image/png', data: 'AAAA' } });
    expect(params.contents[1].text).toContain('<feature>\nLogin\n</feature>');
    expect(streamMock).not.toHaveBeenCalled();
  });

  it('marks an answer cut by MAX_TOKENS as truncated', async () => {
    geminiStreamMock.mockResolvedValue(geminiStream([{ text: 'a', finishReason: FinishReason.MAX_TOKENS }]));
    expect((await events(await post(gemini))).at(-1)).toEqual({ type: 'done', truncated: true });
  });

  it.each([
    ['a blocked answer', [{ text: 'a', finishReason: FinishReason.SAFETY }]],
    ['a blocked prompt', [{ blockReason: 'PROHIBITED_CONTENT' }]],
  ])('turns %s into a refusal', async (_case, chunks) => {
    geminiStreamMock.mockResolvedValue(geminiStream(chunks));
    expect((await events(await post(gemini))).at(-1)).toEqual({
      type: 'error',
      code: 'refused',
      message: 'The AI declined to generate tests for this input.',
    });
  });

  it.each([
    ['rate_limited', new ApiError({ message: 'quota', status: 429 })],
    ['upstream_unavailable', new ApiError({ message: 'API key not valid. Please pass a valid API key.', status: 400 })],
    ['upstream_unavailable', new ApiError({ message: 'forbidden', status: 403 })],
    ['upstream_unavailable', new ApiError({ message: 'boom', status: 503 })],
    ['unknown', new ApiError({ message: 'bad request', status: 400 })],
    ['network', new TypeError('fetch failed')],
    ['unknown', new Error('unexpected')],
  ])('maps the Gemini error to %s and logs it on the server', async (code, error) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    geminiStreamMock.mockResolvedValue(geminiStream([{ text: 'partial' }], error));
    const result = await events(await post(gemini));
    expect(result[0]).toEqual({ type: 'text', text: 'partial' });
    expect(result.at(-1)).toMatchObject({ type: 'error', code });
    expect(log).toHaveBeenCalledWith('[generate-tests] generation failed:', error);
    log.mockRestore();
  });
});
