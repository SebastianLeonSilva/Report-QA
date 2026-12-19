import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SelectedImage } from '@/lib/images';
import ScreenshotPicker from './ScreenshotPicker';
import ToastProvider from './toast/ToastProvider';

const { prepareImageMock } = vi.hoisted(() => ({ prepareImageMock: vi.fn() }));

vi.mock('@/lib/images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/images')>()),
  prepareImage: prepareImageMock,
}));

function Picker() {
  const [images, setImages] = useState<SelectedImage[]>([]);
  return <ScreenshotPicker images={images} onChange={setImages} />;
}

const renderPicker = () => render(<Picker />, { wrapper: ToastProvider });
const png = (name: string) => new File(['x'], name, { type: 'image/png' });
const notifications = () => screen.getByRole('region', { name: 'Notifications' });

beforeEach(() => {
  prepareImageMock.mockReset();
  URL.revokeObjectURL = vi.fn();
});

describe('ScreenshotPicker', () => {
  it('adds the screenshots that could be prepared', async () => {
    const user = userEvent.setup();
    prepareImageMock.mockImplementation(async (file: File) => ({
      name: file.name,
      mediaType: 'image/png',
      data: 'eA==',
      previewUrl: `blob:${file.name}`,
    }));
    renderPicker();

    await user.upload(screen.getByLabelText('Add screenshots'), [png('form.png')]);

    expect(await screen.findByRole('img', { name: 'Screenshot 1: form.png' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows each rejected screenshot inline and as an error toast', async () => {
    const user = userEvent.setup();
    prepareImageMock.mockRejectedValue(new Error('broken.png: the image could not be read.'));
    renderPicker();

    await user.upload(screen.getByLabelText('Add screenshots'), [png('broken.png')]);

    expect(await within(notifications()).findByRole('alert')).toHaveTextContent(
      'broken.png: the image could not be read.',
    );
    expect(screen.getAllByText('broken.png: the image could not be read.')).toHaveLength(2);
  });

  it('names the file when the failure is not an Error', async () => {
    const user = userEvent.setup();
    prepareImageMock.mockRejectedValue('unexpected');
    renderPicker();

    await user.upload(screen.getByLabelText('Add screenshots'), [png('odd.png')]);

    expect(await within(notifications()).findByRole('alert')).toHaveTextContent(
      'odd.png: the image could not be added.',
    );
  });

  it('warns when more screenshots than allowed are added', async () => {
    const user = userEvent.setup();
    prepareImageMock.mockImplementation(async (file: File) => ({
      name: file.name,
      mediaType: 'image/png',
      data: 'eA==',
      previewUrl: `blob:${file.name}`,
    }));
    renderPicker();

    await user.upload(
      screen.getByLabelText('Add screenshots'),
      ['1', '2', '3', '4'].map((n) => png(`${n}.png`)),
    );

    expect(await within(notifications()).findByRole('alert')).toHaveTextContent('Only 3 screenshots can be added.');
    expect(prepareImageMock).toHaveBeenCalledTimes(3);
  });
});
