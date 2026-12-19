'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './Toast.module.css';
import type { Toast, ToastTone } from './types';

// Errors stay longer: they usually need to be read before acting.
export const TOAST_DURATION: Record<ToastTone, number> = { success: 4000, info: 4000, error: 6000 };

const TONE_CLASS: Record<ToastTone, string> = {
  success: styles.success,
  error: styles.error,
  info: styles.info,
};

const ICONS: Record<ToastTone, ReactNode> = {
  success: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5M12 16h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
};

type ItemProps = { toast: Toast; onDismiss: (id: number) => void };

function ToastItem({ toast, onDismiss }: ItemProps) {
  // Hovering or focusing the toast pauses it, so it doesn't vanish while someone reads it or reaches the close button.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const remaining = useRef(TOAST_DURATION[toast.tone]);

  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      // Keep the time left, so resuming doesn't restart the full duration.
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused, onDismiss, toast.id]);

  return (
    <li
      className={`${styles.toast} ${TONE_CLASS[toast.tone]}`}
      // Errors interrupt the screen reader; success and info wait until it finishes what it is reading.
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <svg
        className={styles.icon}
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {ICONS[toast.tone]}
      </svg>
      <p className={styles.message}>{toast.message}</p>
      <button
        type="button"
        className={styles.close}
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
        </svg>
      </button>
    </li>
  );
}

type Props = { toasts: Toast[]; onDismiss: (id: number) => void };

export default function Toaster({ toasts, onDismiss }: Props) {
  return (
    // The region is always in the page, so screen readers already watch it when the first toast arrives.
    <section className={styles.region} aria-label="Notifications">
      <ol className={styles.list}>
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
        ))}
      </ol>
    </section>
  );
}
