import { PageLink } from "#components/PageLink.tsx";

export const LINK = "text-primary underline-offset-2 hover:underline";

/** Whose work the page stands on, under the pages that have an end. */
export function Foot() {
  return (
    <footer className="mt-2 flex flex-col gap-1 border-t-[1.5px] border-border pt-[18px] text-xs font-bold text-faint sm:flex-row sm:justify-between sm:gap-5">
      <span>Live from the community relays, relay.bitcraftsync.app and relay.bitjita.com.</span>
      <span className="sm:text-right">
        Not affiliated with Clockwork Labs.{" "}
        <PageLink to="about" className={LINK}>
          About BitDeck
        </PageLink>
      </span>
    </footer>
  );
}
