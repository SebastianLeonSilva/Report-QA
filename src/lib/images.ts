import { LIMITS, type ImageInput, type ImageMediaType } from './testGeneration';

// Claude works best with screenshots up to ~1568 px on the long edge; larger ones are scaled down anyway.
export const MAX_IMAGE_EDGE = 1568;

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type SelectedImage = ImageInput & { name: string; previewUrl: string };

export const fitWithin = (width: number, height: number, maxEdge = MAX_IMAGE_EDGE) => {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
};

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

// Scales the screenshot down and re-encodes it until it fits the per-image limit:
// PNG first (sharpest text), then JPEG at decreasing quality.
export const prepareImage = async (file: File): Promise<SelectedImage> => {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`${file.name}: use a PNG, JPEG or WebP image.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name}: the image could not be read. It may be damaged; try another screenshot.`);
  }

  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    // Without a 2D context the canvas would stay blank and an empty image would be sent.
    throw new Error(`${file.name}: this browser could not process the image.`);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const attempts: [ImageMediaType, number | undefined][] = [
    ['image/png', undefined],
    ['image/jpeg', 0.85],
    ['image/jpeg', 0.7],
    ['image/jpeg', 0.55],
  ];

  for (const [mediaType, quality] of attempts) {
    const blob = await toBlob(canvas, mediaType, quality);
    if (blob && blob.size <= LIMITS.imageBytes) {
      return { name: file.name, mediaType, data: await blobToBase64(blob), previewUrl: URL.createObjectURL(blob) };
    }
  }

  throw new Error(`${file.name}: the image is too large even after compressing it.`);
};
