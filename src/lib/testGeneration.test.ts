import { describe, expect, it } from 'vitest';
import { base64Bytes, encodeEvent, LIMITS, validateGenerationRequest } from './testGeneration';

const valid = { feature: 'Create a course', description: 'A manager creates a course and sees it in the list.' };
const png = (bytes: number) => ({ mediaType: 'image/png', data: 'A'.repeat(Math.ceil((bytes * 4) / 3)) });

describe('validateGenerationRequest', () => {
  it('accepts the required fields and trims them', () => {
    const result = validateGenerationRequest({ feature: '  Login ', description: ' Signs in. ' });
    expect(result).toEqual({
      ok: true,
      request: {
        provider: 'anthropic',
        feature: 'Login',
        description: 'Signs in.',
        focus: undefined,
        acceptanceCriteria: undefined,
        images: [],
      },
    });
  });

  it('keeps the chosen provider', () => {
    expect(validateGenerationRequest({ ...valid, provider: 'gemini' })).toMatchObject({
      ok: true,
      request: { provider: 'gemini' },
    });
  });

  it.each(['openai', 42, ''])('rejects a provider that does not exist (%s)', (provider) => {
    expect(validateGenerationRequest({ ...valid, provider })).toEqual({
      ok: false,
      code: 'invalid_request',
      message: 'Choose one of the available AI providers.',
    });
  });

  it.each([null, 'text', 42])('rejects a body that is not an object (%s)', (body) => {
    expect(validateGenerationRequest(body)).toMatchObject({ ok: false, code: 'invalid_request' });
  });

  it.each([
    [{ description: 'x' }, 'Add the name of the feature.'],
    [{ feature: 'x', description: '   ' }, 'Describe what the feature does.'],
  ])('asks for the missing field', (body, message) => {
    expect(validateGenerationRequest(body)).toEqual({ ok: false, code: 'missing_field', message });
  });

  it('rejects fields over their limit', () => {
    expect(validateGenerationRequest({ ...valid, feature: 'x'.repeat(LIMITS.featureChars + 1) })).toMatchObject({
      code: 'field_too_long',
    });
    expect(validateGenerationRequest({ ...valid, focus: 'x'.repeat(LIMITS.focusChars + 1) })).toMatchObject({
      code: 'field_too_long',
      message: 'The focus can have up to 1,000 characters.',
    });
    expect(
      validateGenerationRequest({ ...valid, acceptanceCriteria: 'x'.repeat(LIMITS.criteriaChars + 1) }),
    ).toMatchObject({ code: 'field_too_long' });
  });

  it('accepts the focus and the acceptance criteria, trimmed', () => {
    expect(
      validateGenerationRequest({ ...valid, focus: ' The upload errors ', acceptanceCriteria: '1. Title required\n' }),
    ).toMatchObject({ ok: true, request: { focus: 'The upload errors', acceptanceCriteria: '1. Title required' } });
  });

  it('treats empty optional fields as missing', () => {
    expect(validateGenerationRequest({ ...valid, focus: ' ', acceptanceCriteria: '' })).toMatchObject({
      ok: true,
      request: { focus: undefined, acceptanceCriteria: undefined },
    });
  });

  it.each([{ focus: ['validation'] }, { acceptanceCriteria: 42 }])(
    'rejects optional fields that are not text %#',
    (extra) => {
      expect(validateGenerationRequest({ ...valid, ...extra })).toMatchObject({ ok: false, code: 'invalid_request' });
    },
  );

  it('ignores fields that are not part of the contract', () => {
    const result = validateGenerationRequest({ ...valid, url: '/login', code: '<form />' });
    expect(result.ok && result.request).not.toHaveProperty('url');
    expect(result.ok && result.request).not.toHaveProperty('code');
  });

  it('accepts up to the image limit', () => {
    const images = Array.from({ length: LIMITS.images }, () => png(1_000));
    expect(validateGenerationRequest({ ...valid, images })).toMatchObject({ ok: true });
  });

  it('rejects too many images', () => {
    const images = Array.from({ length: LIMITS.images + 1 }, () => png(1_000));
    expect(validateGenerationRequest({ ...valid, images })).toMatchObject({ code: 'too_many_images' });
  });

  it.each([
    [{ mediaType: 'image/svg+xml', data: 'AAAA' }],
    [{ mediaType: 'image/png', data: 'not base64!' }],
    [{ mediaType: 'image/png' }],
    [null],
  ])('rejects an invalid image %#', (image) => {
    expect(validateGenerationRequest({ ...valid, images: [image] })).toMatchObject({ code: 'invalid_image' });
  });

  it('rejects an image over the size limit', () => {
    expect(validateGenerationRequest({ ...valid, images: [png(LIMITS.imageBytes + 10)] })).toMatchObject({
      code: 'image_too_large',
    });
  });
});

describe('base64Bytes', () => {
  it('counts the decoded bytes, padding included', () => {
    expect(base64Bytes(btoa('abc'))).toBe(3);
    expect(base64Bytes(btoa('ab'))).toBe(2);
    expect(base64Bytes(btoa('a'))).toBe(1);
  });
});

describe('encodeEvent', () => {
  it('writes one JSON object per line', () => {
    expect(encodeEvent({ type: 'text', text: 'a\nb' })).toBe('{"type":"text","text":"a\\nb"}\n');
  });
});
