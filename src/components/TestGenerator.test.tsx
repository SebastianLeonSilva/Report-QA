import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderOption } from '@/lib/providers';
import TestGenerator from './TestGenerator';
import ToastProvider from './toast/ToastProvider';

const { generateTestsMock } = vi.hoisted(() => ({ generateTestsMock: vi.fn() }));

vi.mock('@/lib/generateTests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/generateTests')>()),
  generateTests: generateTestsMock,
}));

const { generationError } = await import('@/lib/generateTests');

const SPEC = "import { test } from '@playwright/test';\n\ntest('loads', async () => {});";
const ANSWER = `## Summary\nCovers login.\n\n| Test | Type |\n|---|---|\n| loads | Smoke |\n\n## Test file\n\`\`\`ts\n${SPEC}\n\`\`\`\n`;

const BOTH_AVAILABLE: ProviderOption[] = [
  { id: 'anthropic', label: 'Claude (Anthropic)', available: true },
  { id: 'gemini', label: 'Gemini (Google)', available: true },
];

const renderGenerator = (providers: ProviderOption[] = BOTH_AVAILABLE) =>
  render(<TestGenerator providers={providers} />, { wrapper: ToastProvider });

const result = () => screen.getByRole('region', { name: 'Generated tests' });
const notifications = () => screen.getByRole('region', { name: 'Notifications' });

const fillRequired = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText('Feature'), 'Login');
  await user.type(screen.getByLabelText('What the feature does'), 'Signs in with email and password.');
};

const deferred = () => {
  let resolve!: (value: { truncated: boolean }) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<{ truncated: boolean }>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  generateTestsMock.mockReset();
});

describe('TestGenerator', () => {
  it('starts idle and only enables Generate once the feature and its description are filled in', async () => {
    const user = userEvent.setup();
    renderGenerator();

    expect(screen.getByText('The summary and the test file will appear here.')).toBeInTheDocument();
    const generate = screen.getByRole('button', { name: 'Generate tests' });
    expect(generate).toBeDisabled();

    await user.type(screen.getByLabelText('Feature'), 'Login');
    expect(generate).toBeDisabled();
    await user.type(screen.getByLabelText('What the feature does'), 'Signs in.');
    expect(generate).toBeEnabled();
  });

  it('sends only the fields that were filled in', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockResolvedValue({ truncated: false });
    renderGenerator();

    await fillRequired(user);
    await user.type(screen.getByLabelText(/Where to focus the tests/), 'Wrong passwords');
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));

    expect(generateTestsMock).toHaveBeenCalledWith(
      {
        provider: 'anthropic',
        feature: 'Login',
        description: 'Signs in with email and password.',
        focus: 'Wrong passwords',
        acceptanceCriteria: undefined,
        images: [],
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  describe('AI provider', () => {
    const provider = () => screen.getByRole('combobox', { name: 'AI provider' });

    it('sends the provider chosen in the select and warns about the Gemini free tier', async () => {
      const user = userEvent.setup();
      generateTestsMock.mockResolvedValue({ truncated: false });
      renderGenerator();

      expect(provider()).toHaveValue('anthropic');
      expect(screen.queryByText(/Gemini's free tier/)).not.toBeInTheDocument();

      await user.selectOptions(provider(), 'gemini');
      expect(screen.getByText(/On Gemini's free tier, Google may use what you send/)).toBeInTheDocument();

      await fillRequired(user);
      await user.click(screen.getByRole('button', { name: 'Generate tests' }));

      expect(generateTestsMock).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'gemini' }),
        expect.anything(),
      );
    });

    it('shows a provider without a key as not available and starts on one that has it', () => {
      renderGenerator([
        { id: 'anthropic', label: 'Claude (Anthropic)', available: false },
        { id: 'gemini', label: 'Gemini (Google)', available: true },
      ]);

      expect(provider()).toHaveValue('gemini');
      expect(screen.getByRole('option', { name: 'Claude (Anthropic) (not available)' })).toBeDisabled();
      expect(screen.getByRole('option', { name: 'Gemini (Google)' })).toBeEnabled();
    });

    it('explains that no provider is configured and keeps Generate disabled', async () => {
      const user = userEvent.setup();
      renderGenerator(BOTH_AVAILABLE.map((option) => ({ ...option, available: false })));

      expect(screen.getByRole('alert')).toHaveTextContent('No AI provider is configured on the server.');
      expect(provider()).toBeDisabled();

      await fillRequired(user);
      expect(screen.getByRole('button', { name: 'Generate tests' })).toBeDisabled();
    });
  });

  it('shows loading, then streams the answer, then offers the test file', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    let onText: (text: string) => void = () => {};
    generateTestsMock.mockImplementation((_request, options) => {
      onText = options.onText;
      return pending.promise;
    });
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));

    expect(screen.getByText('Sending the feature…')).toBeInTheDocument();
    expect(screen.getByLabelText('Feature')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    onText('## Summary\nCovers ');
    expect(await screen.findByRole('heading', { name: 'Summary' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy test file' })).not.toBeInTheDocument();

    onText(ANSWER.slice('## Summary\nCovers '.length));
    pending.resolve({ truncated: false });

    expect(await screen.findByRole('button', { name: 'Copy test file' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download login.spec.ts' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Playwright test file login.spec.ts' })).toHaveTextContent(
      "from '@playwright/test'",
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(notifications()).getByRole('status')).toHaveTextContent('The tests are ready.');
  });

  it('copies the test file to the clipboard', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockImplementation(async (_request, { onText }) => {
      onText(ANSWER);
      return { truncated: false };
    });
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));
    await user.click(await screen.findByRole('button', { name: 'Copy test file' }));

    expect(await navigator.clipboard.readText()).toBe(`${SPEC}\n`);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(within(notifications()).getByText('Test file copied.')).toBeInTheDocument();
  });

  it('explains when the browser blocks the clipboard', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    generateTestsMock.mockImplementation(async (_request, { onText }) => {
      onText(ANSWER);
      return { truncated: false };
    });
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));
    await user.click(await screen.findByRole('button', { name: 'Copy test file' }));

    const message = 'The browser blocked the clipboard. Use the download button instead.';
    expect(within(result()).getByRole('alert')).toHaveTextContent(message);
    expect(within(notifications()).getByRole('alert')).toHaveTextContent(message);
  });

  describe('download', () => {
    const answerReady = async (user: ReturnType<typeof userEvent.setup>) => {
      generateTestsMock.mockImplementation(async (_request, { onText }) => {
        onText(ANSWER);
        return { truncated: false };
      });
      renderGenerator();
      await fillRequired(user);
      await user.click(screen.getByRole('button', { name: 'Generate tests' }));
      return screen.findByRole('button', { name: 'Download login.spec.ts' });
    };

    afterEach(() => vi.restoreAllMocks());

    it('downloads the test file and confirms it', async () => {
      const user = userEvent.setup();
      URL.createObjectURL = vi.fn(() => 'blob:spec');
      URL.revokeObjectURL = vi.fn();
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      await user.click(await answerReady(user));

      expect(click).toHaveBeenCalled();
      expect(within(notifications()).getByText('Downloaded login.spec.ts.')).toBeInTheDocument();
      await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:spec'));
    });

    it('shows an error toast when the file cannot be created', async () => {
      const user = userEvent.setup();
      URL.createObjectURL = vi.fn(() => {
        throw new Error('Blob URLs are blocked');
      });

      await user.click(await answerReady(user));

      expect(within(notifications()).getByRole('alert')).toHaveTextContent(
        'The file could not be downloaded. Copy it instead.',
      );
    });
  });

  describe('Clear results', () => {
    const clearButton = () => within(result()).queryByRole('button', { name: 'Clear results' });

    it('empties the result panel, keeps the form and confirms it', async () => {
      const user = userEvent.setup();
      generateTestsMock.mockImplementation(async (_request, { onText }) => {
        onText(ANSWER);
        return { truncated: false };
      });
      renderGenerator();

      expect(clearButton()).not.toBeInTheDocument();
      await fillRequired(user);
      await user.click(screen.getByRole('button', { name: 'Generate tests' }));
      expect(within(result()).getByRole('button', { name: 'Copy test file' })).toBeInTheDocument();

      await user.click(clearButton()!);

      expect(screen.getByText('The summary and the test file will appear here.')).toBeInTheDocument();
      expect(within(result()).queryByText('Covers login.')).not.toBeInTheDocument();
      expect(within(result()).queryByRole('button', { name: 'Copy test file' })).not.toBeInTheDocument();
      expect(clearButton()).not.toBeInTheDocument();
      expect(screen.getByLabelText('Feature')).toHaveValue('Login');
      expect(within(notifications()).getByText('Results cleared.')).toBeInTheDocument();
    });

    it('also clears an error', async () => {
      const user = userEvent.setup();
      generateTestsMock.mockRejectedValue(generationError('rate_limited', 'Too many requests right now.'));
      renderGenerator();

      await fillRequired(user);
      await user.click(screen.getByRole('button', { name: 'Generate tests' }));
      expect(within(result()).getByRole('alert')).toHaveTextContent('Too many requests right now.');

      await user.click(clearButton()!);

      expect(within(result()).queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('warns when the answer was cut short', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockImplementation(async (_request, { onText }) => {
      onText('## Summary\nPartial');
      return { truncated: true };
    });
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));

    expect(await screen.findByText(/the test file may be incomplete/)).toBeInTheDocument();
    expect(screen.getByText('No test file was found in the answer.')).toBeInTheDocument();
    expect(within(notifications()).getByRole('status')).toHaveTextContent('The answer was cut short');
  });

  it('shows the error message from the server', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockRejectedValue(generationError('rate_limited', 'Too many requests right now.'));
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));

    expect(await within(result()).findByRole('alert')).toHaveTextContent('Too many requests right now.');
    expect(within(notifications()).getByRole('alert')).toHaveTextContent('Too many requests right now.');
    expect(screen.getByRole('button', { name: 'Generate tests' })).toBeEnabled();
  });

  it('cancels the generation', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockImplementation(
      (_request, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
        ),
    );
    renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await within(result()).findByText('Generation cancelled.')).toBeInTheDocument();
    expect(within(notifications()).getByRole('status')).toHaveTextContent('Generation cancelled.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never renders raw HTML or javascript: links from the answer', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockImplementation(async (_request, { onText }) => {
      onText(
        '## Summary\n<script>window.hacked = true</script><img src=x onerror="alert(1)">\n\n[click me](javascript:alert(1))',
      );
      return { truncated: false };
    });
    const { container } = renderGenerator();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));
    await screen.findByRole('heading', { name: 'Summary' });

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img[onerror]')).toBeNull();
    expect((window as Window & { hacked?: boolean }).hacked).toBeUndefined();
    const link = screen.getByText('click me').closest('a');
    expect(link?.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
  });

  it('shows the state of the generation in the result header', async () => {
    const user = userEvent.setup();
    generateTestsMock.mockImplementation(async (_request, { onText }) => {
      onText(ANSWER);
      return { truncated: false };
    });
    renderGenerator();
    expect(result()).toHaveTextContent('Idle');
    await fillRequired(user);
    await user.type(screen.getByLabelText(/Acceptance criteria/), '1. Signs in');
    await user.click(screen.getByRole('button', { name: 'Generate tests' }));

    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(generateTestsMock.mock.calls[0][0]).toMatchObject({ acceptanceCriteria: '1. Signs in' });
  });

  it('only asks for what a tester knows: no URL or source code fields', () => {
    renderGenerator();
    expect(screen.queryByLabelText(/URL/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Source code/)).not.toBeInTheDocument();
  });
});
