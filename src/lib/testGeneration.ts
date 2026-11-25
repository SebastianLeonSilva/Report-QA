import { DEFAULT_PROVIDER, isProviderId, type ProviderId } from './providers';

// Contract shared by the API route and the browser.
// The route answers with NDJSON: one GenerationEvent per line.

export const LIMITS = {
  featureChars: 120,
  descriptionChars: 4_000,
  focusChars: 1_000,
  criteriaChars: 4_000,
  images: 3,
  // Vercel functions accept request bodies up to 4.5 MB, so images are compressed in the browser first.
  imageBytes: 1_000_000,
  totalImageBytes: 3_000_000,
} as const;

export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

export type ImageInput = {
  mediaType: ImageMediaType;
  /** Base64 without the `data:` prefix. */
  data: string;
};

export type GenerationRequest = {
  /** Which AI provider writes the tests. Defaults to Claude. */
  provider?: ProviderId;
  feature: string;
  description: string;
  /** Where the tests should focus, in the tester's own words. */
  focus?: string;
  acceptanceCriteria?: string;
  images?: ImageInput[];
};

export type GenerationErrorCode =
  | 'invalid_request'
  | 'missing_field'
  | 'field_too_long'
  | 'too_many_images'
  | 'invalid_image'
  | 'image_too_large'
  | 'rate_limited'
  | 'upstream_unavailable'
  | 'refused'
  | 'network'
  | 'unknown';

export type GenerationEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; truncated: boolean }
  | { type: 'error'; code: GenerationErrorCode; message: string };

export type GenerationValidation =
  { ok: true; request: GenerationRequest } | { ok: false; code: GenerationErrorCode; message: string };

const fail = (code: GenerationErrorCode, message: string): GenerationValidation => ({ ok: false, code, message });

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export const base64Bytes = (data: string): number => {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
};

const optionalText = (value: unknown): string | undefined | null => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export const validateGenerationRequest = (body: unknown): GenerationValidation => {
  if (typeof body !== 'object' || body === null) return fail('invalid_request', 'The request body must be an object.');
  const input = body as Record<string, unknown>;

  const provider = input.provider ?? DEFAULT_PROVIDER;
  if (!isProviderId(provider)) return fail('invalid_request', 'Choose one of the available AI providers.');

  const feature = typeof input.feature === 'string' ? input.feature.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (!feature) return fail('missing_field', 'Add the name of the feature.');
  if (!description) return fail('missing_field', 'Describe what the feature does.');
  if (feature.length > LIMITS.featureChars) {
    return fail('field_too_long', `The feature name can have up to ${LIMITS.featureChars} characters.`);
  }
  if (description.length > LIMITS.descriptionChars) {
    return fail(
      'field_too_long',
      `The description can have up to ${LIMITS.descriptionChars.toLocaleString('en')} characters.`,
    );
  }

  const focus = optionalText(input.focus);
  const acceptanceCriteria = optionalText(input.acceptanceCriteria);
  if (focus === null || acceptanceCriteria === null) {
    return fail('invalid_request', 'The focus and the acceptance criteria must be text.');
  }
  if (focus && focus.length > LIMITS.focusChars) {
    return fail('field_too_long', `The focus can have up to ${LIMITS.focusChars.toLocaleString('en')} characters.`);
  }
  if (acceptanceCriteria && acceptanceCriteria.length > LIMITS.criteriaChars) {
    return fail(
      'field_too_long',
      `The acceptance criteria can have up to ${LIMITS.criteriaChars.toLocaleString('en')} characters.`,
    );
  }

  const rawImages = input.images ?? [];
  if (!Array.isArray(rawImages)) return fail('invalid_image', 'Images must be a list.');
  if (rawImages.length > LIMITS.images) return fail('too_many_images', `Add up to ${LIMITS.images} screenshots.`);

  const images: ImageInput[] = [];
  let totalBytes = 0;
  for (const raw of rawImages) {
    const image = raw as Partial<ImageInput> | null;
    if (
      !image ||
      typeof image.data !== 'string' ||
      !IMAGE_MEDIA_TYPES.includes(image.mediaType as ImageMediaType) ||
      !BASE64.test(image.data)
    ) {
      return fail('invalid_image', 'Screenshots must be PNG, JPEG, WebP or GIF images.');
    }
    const bytes = base64Bytes(image.data);
    totalBytes += bytes;
    if (bytes > LIMITS.imageBytes || totalBytes > LIMITS.totalImageBytes) {
      return fail('image_too_large', 'The screenshots are too large. Use smaller images.');
    }
    images.push({ mediaType: image.mediaType as ImageMediaType, data: image.data });
  }

  return { ok: true, request: { provider, feature, description, focus, acceptanceCriteria, images } };
};

export const encodeEvent = (event: GenerationEvent): string => `${JSON.stringify(event)}\n`;
