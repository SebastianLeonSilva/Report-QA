import { connection } from 'next/server';
import { Suspense } from 'react';
import TestGenerator from '@/components/TestGenerator';
import { listProviders } from '@/lib/server/providerKeys';
import styles from './page.module.css';

// Read on each request, so a key added to the host's environment shows up without a rebuild.
// Only whether each key is set reaches the browser, never the key itself.
async function Generator() {
  await connection();
  return <TestGenerator providers={listProviders()} />;
}

export default function Home() {
  return (
    <>
      <header className={styles.topBar}>
        <div className={styles.topBarInner}>
          <div className={styles.brand}>
            <span className={styles.logo} aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M9 11l3 3 8-8" strokeLinecap="round" strokeLinejoin="round" />
                <path
                  d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className={styles.brandName}>QA Test Generator</span>
          </div>
          <span className={styles.tagline}>Playwright smoke + monkey tests · nothing is executed</span>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <h1>Generate tests for a feature</h1>
          <p>
            Describe a feature, add screenshots and where to focus, and get Playwright smoke and monkey tests with a
            summary of what each test does.
          </p>
        </div>
        {/* The header and intro are prerendered; only the generator waits for the request. */}
        <Suspense fallback={<p className={styles.loading}>Loading the generator…</p>}>
          <Generator />
        </Suspense>
      </main>
    </>
  );
}
