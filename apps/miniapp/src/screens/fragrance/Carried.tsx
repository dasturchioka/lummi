import { carriedPhoto } from '../../lib/page-motion';

/** The photo of the card this page was opened from, under the page's own, which fades in over it. */
export function Carried({ slug }: { slug: string }) {
  const src = carriedPhoto(slug);
  return src ? (
    <img src={src} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover" />
  ) : null;
}
