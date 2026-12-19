import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitWithin, MAX_IMAGE_EDGE, prepareImage } from './images';

describe('fitWithin', () => {
  it('keeps images that already fit', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('scales the long edge down to the limit and keeps the aspect ratio', () => {
    expect(fitWithin(3136, 1764)).toEqual({ width: MAX_IMAGE_EDGE, height: 882 });
    expect(fitWithin(1000, 4000, 2000)).toEqual({ width: 500, height: 2000 });
  });
});

describe('prepareImage', () => {
  it('rejects file types other than PNG, JPEG and WebP', async () => {
    const file = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    await expect(prepareImage(file)).rejects.toThrow('logo.svg: use a PNG, JPEG or WebP image.');
  });

  describe('when the browser cannot process the file', () => {
    const png = () => new File(['x'], 'shot.png', { type: 'image/png' });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('explains that a damaged image could not be read', async () => {
      vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new DOMException('decode failed')));
      await expect(prepareImage(png())).rejects.toThrow(
        'shot.png: the image could not be read. It may be damaged; try another screenshot.',
      );
    });

    it('refuses to send a blank image when there is no 2D canvas context', async () => {
      const close = vi.fn();
      vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 800, height: 600, close }));
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      await expect(prepareImage(png())).rejects.toThrow('shot.png: this browser could not process the image.');
      expect(close).toHaveBeenCalled();
    });
  });
});
