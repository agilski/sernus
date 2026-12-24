import { notFound } from 'next/navigation';

/** Any path under a locale that no page matches: the translated not-found page, in the locale's layout. */
export default function CatchAll() {
  notFound();
}
