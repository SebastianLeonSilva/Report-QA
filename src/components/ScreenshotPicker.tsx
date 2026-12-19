'use client';

import { useState, type ChangeEvent } from 'react';
import { prepareImage, ACCEPTED_IMAGE_TYPES, type SelectedImage } from '@/lib/images';
import { LIMITS } from '@/lib/testGeneration';
import { useToast } from './toast/useToast';
import styles from './TestGenerator.module.css';

type Props = {
  images: SelectedImage[];
  onChange: (images: SelectedImage[]) => void;
  disabled?: boolean;
};

export default function ScreenshotPicker({ images, onChange, disabled }: Props) {
  const [errors, setErrors] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const toast = useToast();
  const slotsLeft = LIMITS.images - images.length;
  const canAdd = !disabled && !preparing && slotsLeft > 0;

  const addFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const accepted = files.slice(0, slotsLeft);
    const nextErrors = files.length > slotsLeft ? [`Only ${LIMITS.images} screenshots can be added.`] : [];

    setPreparing(true);
    const results = await Promise.allSettled(accepted.map(prepareImage));
    setPreparing(false);

    const added = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        nextErrors.push(
          result.reason instanceof Error
            ? result.reason.message
            : `${accepted[index].name}: the image could not be added.`,
        );
      }
    });

    setErrors(nextErrors);
    nextErrors.forEach((error) => toast.error(error));
    if (added.length > 0) onChange([...images, ...added]);
  };

  const remove = (index: number) => {
    URL.revokeObjectURL(images[index].previewUrl);
    onChange(images.filter((_, i) => i !== index));
  };

  return (
    <div className={styles.field}>
      <span className={styles.label}>
        Screenshots <span className={styles.optional}>(optional, up to {LIMITS.images})</span>
      </span>
      <ul className={styles.screenshots}>
        {images.map((image, index) => (
          <li key={image.previewUrl} className={styles.screenshot}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, not an optimizable asset */}
            <img src={image.previewUrl} alt={`Screenshot ${index + 1}: ${image.name}`} />
            <button
              type="button"
              className={styles.small}
              onClick={() => remove(index)}
              disabled={disabled}
              aria-label={`Remove ${image.name}`}
            >
              Remove
            </button>
          </li>
        ))}
        {slotsLeft > 0 && (
          <li>
            <label className={`${styles.addTile} ${canAdd ? '' : styles.addTileDisabled}`}>
              <input
                type="file"
                className={styles.visuallyHidden}
                aria-label="Add screenshots"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                multiple
                onChange={addFiles}
                disabled={!canAdd}
              />
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" strokeLinecap="round" />
              </svg>
              {preparing ? 'Preparing…' : 'Add'}
            </label>
          </li>
        )}
      </ul>
      {errors.map((error, index) => (
        <p key={`${index}-${error}`} role="alert" className={styles.error}>
          {error}
        </p>
      ))}
    </div>
  );
}
