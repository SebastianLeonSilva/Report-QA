export type ToastTone = 'success' | 'error' | 'info';

export type Toast = { id: number; tone: ToastTone; message: string };

export type ToastApi = {
  success: (message: string) => number;
  error: (message: string) => number;
  info: (message: string) => number;
  dismiss: (id: number) => void;
};
