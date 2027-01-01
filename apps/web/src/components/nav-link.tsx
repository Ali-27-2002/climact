'use client';

import type { ReactNode } from 'react';
import { Link, usePathname } from '@/i18n/routing';

/** Shows which part of the organization is open. */
export function NavLink({ href, exact = false, children }: { href: string; exact?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const here = pathname === href || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      aria-current={here ? 'true' : undefined}
      className="border-b-4 border-transparent px-1 py-3 hover:border-line aria-[current]:border-sun aria-[current]:font-semibold"
    >
      {children}
    </Link>
  );
}
