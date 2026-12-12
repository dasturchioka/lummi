import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Photo, PHOTO_RETRY_DELAYS } from './Photo';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Photo', () => {
  it('tries a failed photo again, and gives up only after the last try', () => {
    const onError = vi.fn();
    const { container } = render(
      <Photo
        src="/m/a-400.webp"
        srcSet="/m/a-400.webp 400w, /m/a-800.webp 800w"
        alt=""
        onError={onError}
      />,
    );
    const img = () => container.querySelector('img')!;
    PHOTO_RETRY_DELAYS.forEach((delay, i) => {
      fireEvent.error(img());
      act(() => vi.advanceTimersByTime(delay));
      expect(img().getAttribute('src')).toBe(`/m/a-400.webp?retry=${i + 1}`);
      expect(img().getAttribute('srcset')).toBe(
        `/m/a-400.webp?retry=${i + 1} 400w, /m/a-800.webp?retry=${i + 1} 800w`,
      );
    });
    expect(onError).not.toHaveBeenCalled();
    fireEvent.error(img());
    expect(onError).toHaveBeenCalledOnce();
  });

  it('starts over for another photo in the same slot', () => {
    const { container, rerender } = render(<Photo src="/m/a-400.webp" alt="" />);
    fireEvent.error(container.querySelector('img')!);
    act(() => vi.advanceTimersByTime(PHOTO_RETRY_DELAYS[0]!));
    rerender(<Photo src="/m/b-400.webp" alt="" />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/m/b-400.webp');
  });
});
