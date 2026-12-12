import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';

/** Waits before the second and the third try: a weak mobile network often comes back at once. */
export const PHOTO_RETRY_DELAYS = [1000, 3000];

/** A new URL for each try, so the webview asks the network again. */
const again = (url: string, attempt: number) => (attempt ? `${url}?retry=${attempt}` : url);
const againSet = (set: string, attempt: number) =>
  set
    .split(', ')
    .map((part) => {
      const [url = '', width = ''] = part.split(' ');
      return `${again(url, attempt)} ${width}`.trim();
    })
    .join(', ');

/**
 * A product or banner photo: a failed load is tried again before `onError` tells the caller to
 * show its stand-in. With `fade` the photo comes in softly once it has arrived.
 */
export function Photo({
  src,
  srcSet,
  onError,
  onLoad,
  fade = false,
  className = '',
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src: string; fade?: boolean }) {
  const [tries, setTries] = useState({ src, n: 0 });
  const [loaded, setLoaded] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // another photo in the same slot starts over
  const n = tries.src === src ? tries.n : 0;
  useEffect(() => () => clearTimeout(timer.current), [src]);

  return (
    <img
      {...rest}
      src={again(src, n)}
      srcSet={srcSet ? againSet(srcSet, n) : undefined}
      className={fade ? `${className} photo-fade` : className}
      data-loaded={loaded === src || undefined}
      onLoad={(e) => {
        setLoaded(src);
        onLoad?.(e);
      }}
      onError={(e) => {
        const delay = PHOTO_RETRY_DELAYS[n];
        if (delay === undefined) {
          onError?.(e);
          return;
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setTries({ src, n: n + 1 }), delay);
      }}
    />
  );
}
