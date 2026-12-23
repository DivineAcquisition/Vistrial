import Link from "next/link";

import { ChevronRight } from "@/components/icons";

const link = "inline-flex min-h-9 items-center gap-1 rounded-md text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11";

/** Back to the list as it was left: the same filters, search, scroll and row. */
export function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} scroll={false} className={`${link} -ml-1 justify-self-start pr-2`}>
      <ChevronRight aria-hidden className="size-4 rotate-180" />
      <span className="sr-only">Back to </span>
      Agents & Skills
    </Link>
  );
}

/** Where a page sits: the list, then what it belongs to. */
export function Trail({ listHref, parent }: { listHref: string; parent: { href: string; name: string } }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <li>
          <Link href={listHref} scroll={false} className={link}>
            Agents & Skills
          </Link>
        </li>
        <li aria-hidden>/</li>
        <li>
          <Link href={parent.href} className={link}>
            {parent.name}
          </Link>
        </li>
      </ol>
    </nav>
  );
}
