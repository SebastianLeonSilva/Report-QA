import { describe, expect, it } from 'vitest';
import { extractSpec, specFileName } from './specFile';

describe('extractSpec', () => {
  it('returns the content of the ts code block', () => {
    const markdown = "## Summary\nText\n\n## Test file\n```ts\nimport { test } from '@playwright/test';\n```\n";
    expect(extractSpec(markdown)).toBe("import { test } from '@playwright/test';\n");
  });

  it('accepts a typescript fence and keeps the last block', () => {
    const markdown = '```ts\nconst first = 1;\n```\n\n```typescript\nconst last = 2;\n```';
    expect(extractSpec(markdown)).toBe('const last = 2;\n');
  });

  it('returns null while the block is still open or when there is none', () => {
    expect(extractSpec('```ts\nconst partial = ')).toBeNull();
    expect(extractSpec('```bash\nnpx playwright test\n```')).toBeNull();
    expect(extractSpec('No code here.')).toBeNull();
  });
});

describe('specFileName', () => {
  it.each([
    ['Create a course', 'create-a-course.spec.ts'],
    ['  Anmeldung für Kurse!  ', 'anmeldung-fur-kurse.spec.ts'],
    ['***', 'feature.spec.ts'],
  ])('builds a file name from "%s"', (feature, expected) => {
    expect(specFileName(feature)).toBe(expected);
  });

  it('keeps long names short', () => {
    expect(specFileName('a'.repeat(200))).toBe(`${'a'.repeat(60)}.spec.ts`);
  });
});
