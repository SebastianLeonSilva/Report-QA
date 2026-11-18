import styles from './page.module.css';

export default function Home() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1>Report QA</h1>
        <p>
          Paste a QA report from an automated browser run and get a short analysis of what failed and what to check
          next.
        </p>
      </header>
    </main>
  );
}
