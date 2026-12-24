import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing';

/** Locale-aware Link, redirect and hooks for customer pages (they keep the `/[locale]` prefix). */
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
