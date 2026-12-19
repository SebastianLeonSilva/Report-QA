'use client';

import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import Toaster from './Toaster';
import type { Toast, ToastApi, ToastTone } from './types';

export const MAX_TOASTS = 3;

export const ToastContext = createContext<ToastApi | null>(null);

export default function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((tone: ToastTone, message: string) => {
    nextId.current += 1;
    const toast = { id: nextId.current, tone, message };
    // The newest toast goes last; the oldest is dropped when the stack is full.
    setToasts((current) => [...current, toast].slice(-MAX_TOASTS));
    return toast.id;
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => show('success', message),
      error: (message) => show('error', message),
      info: (message) => show('info', message),
      dismiss,
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Toaster toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}
