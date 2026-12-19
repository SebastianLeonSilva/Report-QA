import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ToastProvider, { MAX_TOASTS } from './ToastProvider';
import { TOAST_DURATION } from './Toaster';
import type { ToastApi } from './types';
import { useToast } from './useToast';

let api: ToastApi;

// Hands the toast API to the test once it is available, without side effects during render.
function CaptureApi({ onReady }: { onReady: (value: ToastApi) => void }) {
  const value = useToast();
  useEffect(() => onReady(value), [value, onReady]);
  return null;
}

const captureApi = (value: ToastApi) => {
  api = value;
};

const renderProvider = () =>
  render(
    <ToastProvider>
      <CaptureApi onReady={captureApi} />
    </ToastProvider>,
  );

const notifications = () => screen.getByRole('region', { name: 'Notifications' });
const show = (fn: () => void) => act(fn);

describe('ToastProvider', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the notifications region in the page before any toast', () => {
    renderProvider();
    expect(within(notifications()).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('announces errors as alerts and success or info as status messages', () => {
    renderProvider();
    show(() => {
      api.success('Saved.');
      api.info('Cancelled.');
      api.error('Failed.');
    });

    expect(within(notifications()).getByRole('alert')).toHaveTextContent('Failed.');
    expect(
      within(notifications())
        .getAllByRole('status')
        .map((toast) => toast.textContent),
    ).toEqual(['Saved.', 'Cancelled.']);
  });

  it('closes a toast by itself after its duration', () => {
    renderProvider();
    show(() => {
      api.success('Saved.');
    });

    act(() => vi.advanceTimersByTime(TOAST_DURATION.success - 1));
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('keeps errors on screen longer than success messages', () => {
    renderProvider();
    show(() => {
      api.error('Failed.');
    });

    act(() => vi.advanceTimersByTime(TOAST_DURATION.success));
    expect(screen.getByText('Failed.')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(TOAST_DURATION.error - TOAST_DURATION.success));
    expect(screen.queryByText('Failed.')).not.toBeInTheDocument();
  });

  it('closes a toast with its dismiss button', () => {
    renderProvider();
    show(() => {
      api.info('Cancelled.');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Cancelled.')).not.toBeInTheDocument();
  });

  it('pauses while hovered and resumes with the time that was left', () => {
    renderProvider();
    show(() => {
      api.success('Saved.');
    });
    const toast = screen.getByRole('status');

    act(() => vi.advanceTimersByTime(1000));
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(TOAST_DURATION.success * 2));
    expect(screen.getByText('Saved.')).toBeInTheDocument();

    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(TOAST_DURATION.success - 1000 - 1));
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('pauses while its dismiss button has keyboard focus', () => {
    renderProvider();
    show(() => {
      api.error('Failed.');
    });

    act(() => screen.getByRole('button', { name: 'Dismiss notification' }).focus());
    act(() => vi.advanceTimersByTime(TOAST_DURATION.error * 2));
    expect(screen.getByText('Failed.')).toBeInTheDocument();
  });

  it(`shows at most ${MAX_TOASTS} toasts and drops the oldest`, () => {
    renderProvider();
    show(() => {
      ['1', '2', '3', '4'].forEach((message) => api.info(message));
    });

    expect(
      within(notifications())
        .getAllByRole('status')
        .map((toast) => toast.textContent),
    ).toEqual(['2', '3', '4']);
  });

  it('fails clearly when used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<CaptureApi onReady={captureApi} />)).toThrow('useToast must be used inside <ToastProvider>.');
    vi.restoreAllMocks();
  });
});
