import type { MouseEvent, ReactNode } from "react";
import { useWatched } from "#lib/watched.ts";
import { go, hrefOf, page, type Page } from "#page.ts";

/** Another page of this one: opened in place, or as any link in a tab of its own. */
export function PageLink({ to, className, label, children }: { to: Page; className?: string; label?: string; children: ReactNode }) {
  const here = useWatched(page) === to;
  const open = (e: MouseEvent) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(to);
  };
  return (
    <a href={hrefOf(to)} onClick={open} aria-label={label} aria-current={here ? "page" : undefined} className={className}>
      {children}
    </a>
  );
}
