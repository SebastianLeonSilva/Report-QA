import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasProviderKey, listProviders } from './providerKeys';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('provider keys', () => {
  it('lists every provider with whether its key is set, never the key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'secret-value');

    const providers = listProviders();

    expect(providers).toEqual([
      { id: 'anthropic', label: 'Claude (Anthropic)', available: false },
      { id: 'gemini', label: 'Gemini (Google)', available: true },
    ]);
    expect(JSON.stringify(providers)).not.toContain('secret-value');
  });

  it('treats a key made of spaces as missing', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '   ');
    expect(hasProviderKey('anthropic')).toBe(false);
  });
});
