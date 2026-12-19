import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId, type ProviderOption } from '@/lib/providers';

// Server only: reads the environment. The keys live in .env (locally) or in the host's
// environment variables (deploy); this file only checks that they are set.

export const PROVIDER_KEY_ENV: Record<ProviderId, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
};

export const hasProviderKey = (provider: ProviderId): boolean =>
  Boolean(process.env[PROVIDER_KEY_ENV[provider]]?.trim());

export const listProviders = (): ProviderOption[] =>
  PROVIDER_IDS.map((id) => ({ id, label: PROVIDER_LABELS[id], available: hasProviderKey(id) }));
