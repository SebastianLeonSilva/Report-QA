'use client';

import { useContext } from 'react';
import { ToastContext } from './ToastProvider';
import type { ToastApi } from './types';

export const useToast = (): ToastApi => {
  const api = useContext(ToastContext);
  if (!api) {
    // A missing provider is a wiring mistake in the app, so it fails loudly in development and tests.
    throw new Error('useToast must be used inside <ToastProvider>.');
  }
  return api;
};
