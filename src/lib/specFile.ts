// Pulls the test file out of the generated Markdown, once its code block is closed.
const SPEC_BLOCK = /```(?:ts|typescript)[^\n]*\n([\s\S]*?)\n```/g;

export const extractSpec = (markdown: string): string | null => {
  const blocks = [...markdown.matchAll(SPEC_BLOCK)];
  const last = blocks.at(-1);
  return last ? `${last[1].trimEnd()}\n` : null;
};

export const specFileName = (feature: string): string => {
  const slug = feature
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'feature'}.spec.ts`;
};
