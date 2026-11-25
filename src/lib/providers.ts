// The AI providers the generator can use. Shared by the server and the browser:
// it only holds ids and labels, never keys.

export const PROVIDER_IDS = ['anthropic', 'gemini'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const DEFAULT_PROVIDER: ProviderId = 'anthropic';

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: 'Claude (Anthropic)',
  gemini: 'Gemini (Google)',
};

/** What the browser knows about a provider: whether the server has a key for it, not the key. */
export type ProviderOption = { id: ProviderId; label: string; available: boolean };

export const isProviderId = (value: unknown): value is ProviderId =>
  typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value);
