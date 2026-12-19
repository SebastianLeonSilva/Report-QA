'use client';

import { useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { generateTests, isGenerationError } from '@/lib/generateTests';
import type { SelectedImage } from '@/lib/images';
import { isProviderId, type ProviderId, type ProviderOption } from '@/lib/providers';
import { extractSpec, specFileName } from '@/lib/specFile';
import { LIMITS } from '@/lib/testGeneration';
import ScreenshotPicker from './ScreenshotPicker';
import { useToast } from './toast/useToast';
import styles from './TestGenerator.module.css';

export type GenerationStatus = 'idle' | 'loading' | 'streaming' | 'done' | 'error' | 'cancelled';

const STATUS_BADGE: Record<GenerationStatus, { label: string; tone: string }> = {
  idle: { label: 'Idle', tone: styles.badgeNeutral },
  loading: { label: 'Sending', tone: styles.badgeInfo },
  streaming: { label: 'Writing', tone: styles.badgeInfo },
  done: { label: 'Done', tone: styles.badgeSuccess },
  error: { label: 'Error', tone: styles.badgeDanger },
  cancelled: { label: 'Cancelled', tone: styles.badgeNeutral },
};

const TS_CLASSES = ['language-ts', 'language-typescript'];

// The generated spec is a TypeScript code block; a label on top makes clear it is a Playwright file, not a unit test.
const isTypeScriptBlock = (node: ExtraProps['node']) => {
  const code = node?.children[0];
  const className = code?.type === 'element' ? code.properties.className : undefined;
  return Array.isArray(className) && className.some((name) => TS_CLASSES.includes(String(name)));
};

const markdownComponents = (fileName: string): Components => ({
  pre: ({ node, children }) =>
    isTypeScriptBlock(node) ? (
      <figure className={styles.codeBlock} aria-label={`Playwright test file ${fileName}`}>
        <figcaption className={styles.codeHeader}>
          <span className={styles.frameworkBadge}>Playwright</span>
          <span className={styles.fileName}>{fileName}</span>
        </figcaption>
        <pre>{children}</pre>
      </figure>
    ) : (
      <pre>{children}</pre>
    ),
});

type Props = {
  /** The AI providers and whether the server has a key for each one. */
  providers: ProviderOption[];
};

export default function TestGenerator({ providers }: Props) {
  // Starts on the first provider the server can use; null when none has a key.
  const [provider, setProvider] = useState<ProviderId | null>(
    () => providers.find((option) => option.available)?.id ?? null,
  );
  const [feature, setFeature] = useState('');
  const [description, setDescription] = useState('');
  const [focus, setFocus] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');
  const [images, setImages] = useState<SelectedImage[]>([]);

  const [output, setOutput] = useState('');
  const [status, setStatus] = useState<GenerationStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const toast = useToast();

  const isBusy = status === 'loading' || status === 'streaming';
  const canGenerate = provider !== null && feature.trim().length > 0 && description.trim().length > 0;
  const spec = useMemo(() => (status === 'done' ? extractSpec(output) : null), [status, output]);
  const badge = STATUS_BADGE[status];
  // Something to clear: a finished, failed or cancelled generation (never while it is running).
  const hasResults = status === 'done' || status === 'error' || status === 'cancelled';
  const components = useMemo(() => markdownComponents(specFileName(feature)), [feature]);

  const generate = async () => {
    if (!provider) return;
    controller.current = new AbortController();
    setOutput('');
    setError(null);
    setTruncated(false);
    setCopied(false);
    setStatus('loading');

    try {
      const result = await generateTests(
        {
          provider,
          feature,
          description,
          focus: focus || undefined,
          acceptanceCriteria: acceptanceCriteria || undefined,
          images: images.map(({ mediaType, data }) => ({ mediaType, data })),
        },
        {
          signal: controller.current.signal,
          onText: (text) => {
            setStatus('streaming');
            setOutput((current) => current + text);
          },
        },
      );
      setTruncated(result.truncated);
      setStatus('done');
      if (result.truncated) toast.info('The answer was cut short; check that the test file is complete.');
      else toast.success('The tests are ready.');
    } catch (caught) {
      if (controller.current?.signal.aborted) {
        setStatus('cancelled');
        toast.info('Generation cancelled.');
        return;
      }
      const message = isGenerationError(caught) ? caught.message : 'Something went wrong. Try again.';
      setError(message);
      setStatus('error');
      toast.error(message);
    }
  };

  const copySpec = async () => {
    if (!spec) return;
    try {
      await navigator.clipboard.writeText(spec);
      setCopied(true);
      toast.success('Test file copied.');
    } catch {
      const message = 'The browser blocked the clipboard. Use the download button instead.';
      setError(message);
      toast.error(message);
    }
  };

  // Empties the result panel; the form keeps what was typed so the tester can tweak it and generate again.
  const clearResults = () => {
    setOutput('');
    setError(null);
    setTruncated(false);
    setCopied(false);
    setStatus('idle');
    toast.info('Results cleared.');
  };

  const downloadSpec = () => {
    if (!spec) return;
    const fileName = specFileName(feature);
    let url: string | null = null;
    try {
      url = URL.createObjectURL(new Blob([spec], { type: 'text/plain' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      toast.success(`Downloaded ${fileName}.`);
    } catch {
      toast.error('The file could not be downloaded. Copy it instead.');
    } finally {
      const created = url;
      // Revoked on the next tick: revoking right after click() can cancel the download in some browsers.
      if (created) setTimeout(() => URL.revokeObjectURL(created), 0);
    }
  };

  return (
    <div className={styles.generator}>
      <section className={`${styles.card} ${styles.form}`} aria-label="Feature to test">
        <div className={styles.field}>
          <label className={styles.label} htmlFor="feature">
            Feature
          </label>
          <input
            id="feature"
            className={styles.input}
            value={feature}
            maxLength={LIMITS.featureChars}
            onChange={(event) => setFeature(event.target.value)}
            placeholder="Create a course"
            disabled={isBusy}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="description">
            What the feature does
          </label>
          <textarea
            id="description"
            className={styles.input}
            value={description}
            maxLength={LIMITS.descriptionChars}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="From Courses → New course, a manager fills in the title and uploads a file; the course appears in the list and a success toast is shown."
            rows={4}
            disabled={isBusy}
          />
        </div>

        <ScreenshotPicker images={images} onChange={setImages} disabled={isBusy} />

        <div className={styles.field}>
          <label className={styles.label} htmlFor="focus">
            Where to focus the tests <span className={styles.optional}>(optional)</span>
          </label>
          <textarea
            id="focus"
            className={styles.input}
            value={focus}
            maxLength={LIMITS.focusChars}
            onChange={(event) => setFocus(event.target.value)}
            placeholder="Mostly the form validation and what happens when the upload fails."
            rows={3}
            disabled={isBusy}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="criteria">
            Acceptance criteria <span className={styles.optional}>(optional, from the ticket)</span>
          </label>
          <textarea
            id="criteria"
            className={styles.input}
            value={acceptanceCriteria}
            maxLength={LIMITS.criteriaChars}
            onChange={(event) => setAcceptanceCriteria(event.target.value)}
            placeholder={'1. The title is required.\n2. The new course shows in the list.'}
            rows={4}
            disabled={isBusy}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="provider">
            AI provider
          </label>
          <select
            id="provider"
            className={styles.input}
            value={provider ?? ''}
            onChange={(event) => {
              if (isProviderId(event.target.value)) setProvider(event.target.value);
            }}
            disabled={isBusy || provider === null}
            aria-describedby="provider-hint"
          >
            {provider === null && <option value="">No provider available</option>}
            {providers.map((option) => (
              <option key={option.id} value={option.id} disabled={!option.available}>
                {option.available ? option.label : `${option.label} (not available)`}
              </option>
            ))}
          </select>
          <span id="provider-hint" className={styles.fieldHint}>
            A provider is available when the server has its API key.
          </span>
        </div>

        {provider === null && (
          <p role="alert" className={styles.warning}>
            No AI provider is configured on the server. Add ANTHROPIC_API_KEY or GEMINI_API_KEY to its environment
            variables and reload the page.
          </p>
        )}

        <p className={styles.notice}>
          Everything you add is sent to the AI service. Don&apos;t include real user data, passwords or secrets.
          {provider === 'gemini' && " On Gemini's free tier, Google may use what you send to improve its products."}
        </p>

        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={generate} disabled={isBusy || !canGenerate}>
            Generate tests
          </button>
        </div>
      </section>

      <section
        className={`${styles.card} ${styles.result}`}
        aria-label="Generated tests"
        aria-live="polite"
        aria-busy={isBusy}
      >
        <div className={styles.resultHeader}>
          <div className={styles.resultTitle}>
            <span className={styles.label}>Result</span>
            <span className={`${styles.badge} ${badge.tone}`}>{badge.label}</span>
          </div>
          <div className={styles.actions}>
            {isBusy && (
              <button type="button" className={styles.secondary} onClick={() => controller.current?.abort()}>
                Cancel
              </button>
            )}
            {spec && (
              <>
                <button type="button" className={styles.primary} onClick={copySpec}>
                  {copied ? 'Copied' : 'Copy test file'}
                </button>
                <button type="button" className={styles.secondary} onClick={downloadSpec}>
                  Download {specFileName(feature)}
                </button>
              </>
            )}
            {hasResults && (
              <button type="button" className={styles.secondary} onClick={clearResults}>
                Clear results
              </button>
            )}
          </div>
        </div>

        <div className={styles.resultBody}>
          {status === 'idle' && <p className={styles.empty}>The summary and the test file will appear here.</p>}
          {status === 'loading' && (
            <div className={styles.loading}>
              <p className={styles.hint}>Sending the feature…</p>
              <span className={styles.skeleton} />
              <span className={styles.skeleton} />
              <span className={styles.skeleton} />
            </div>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          {status === 'cancelled' && <p className={styles.empty}>Generation cancelled.</p>}

          {output && (
            <div className={styles.markdown}>
              {/* skipHtml: raw HTML in the model output is never rendered; links go through react-markdown's safe URL filter.
                  remark-gfm adds tables, which the summary uses. */}
              <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
                {output}
              </ReactMarkdown>
            </div>
          )}

          {status === 'done' && !output && <p className={styles.hint}>The AI returned no tests.</p>}
          {status === 'done' && truncated && (
            <p role="status" className={styles.warning}>
              The answer was cut short because it was too long; the test file may be incomplete.
            </p>
          )}
          {status === 'done' && output && !spec && <p className={styles.hint}>No test file was found in the answer.</p>}
        </div>
      </section>
    </div>
  );
}
