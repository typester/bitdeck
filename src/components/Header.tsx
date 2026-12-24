import { Popover } from "@base-ui/react/popover";
import { Flag, Map as MapIcon, MoonIcon, SunIcon, User } from "lucide-react";
import { useState } from "react";
import { NameField } from "#components/NameField.tsx";
import { PageLink } from "#components/PageLink.tsx";
import { floating } from "#components/map/parts.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip.tsx";
import { useWatched } from "#lib/watched.ts";
import { cn } from "#lib/utils.ts";
import { links } from "#links.ts";
import { me, setMe } from "#me.ts";
import { page, type Page } from "#page.ts";
import type { FeedInfo } from "#relay/feed.ts";
import { useTheme } from "#theme.ts";

const LIVE = {
  live: { text: "Live", badge: "bg-ok-soft text-ok", dot: "bg-ok" },
  connecting: { text: "Connecting", badge: "bg-soft text-muted-foreground", dot: "bg-faint" },
  reconnecting: { text: "Reconnecting", badge: "bg-warn-soft text-warn", dot: "bg-warn" },
  offline: { text: "Offline", badge: "bg-bad-soft text-bad", dot: "bg-bad" },
} satisfies Record<FeedInfo["status"], object>;

function LiveBadge({ of }: { of: Page }) {
  const info = useWatched(links[of]);
  if (!info) return null;
  const { text, badge, dot } = LIVE[info.status];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div aria-label={text} className={cn("flex h-8 flex-none items-center gap-[7px] rounded-full px-3 text-[12.5px] font-extrabold whitespace-nowrap max-sm:px-2.5", badge)}>
            <i className={cn("size-2 rounded-full", dot)} />
            <span className="max-sm:hidden">{text}</span>
          </div>
        }
      />
      <TooltipContent>{info.relay}</TooltipContent>
    </Tooltip>
  );
}

/** A deck of cards, the front one with a wave. */
function Logo() {
  return (
    <div className="grid size-[38px] flex-none place-items-center rounded-[13px] bg-primary">
      <svg viewBox="0 0 24 24" className="size-[25px]" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9.2" y="3.4" width="10.6" height="13.6" rx="2.6" fill="#fff" opacity=".45" transform="rotate(11 14.5 10)" />
        <rect x="4.4" y="5.2" width="11.4" height="14.6" rx="2.8" fill="#fff" />
        <path d="M7 14.6c1.1-1 2.1-1 3.1 0s2 1 3.1 0" fill="none" stroke="#5865e0" strokeWidth="1.7" />
        <path d="M10.1 8v4.2M10.1 8l2.6 3.1" fill="none" stroke="#5865e0" strokeWidth="1.7" />
      </svg>
    </div>
  );
}

const PAGES = [
  { to: "map", name: "Map", icon: MapIcon },
  { to: "race", name: "Race", icon: Flag },
] as const;

function Pages() {
  const now = useWatched(page);
  return (
    <nav className="flex flex-none rounded-[14px] bg-soft p-1">
      {PAGES.map(({ to, name, icon: Icon }) => (
        <PageLink
          key={to}
          to={to}
          label={name}
          className={cn(
            "flex h-8 items-center gap-[7px] rounded-[10px] px-3 text-[14px] font-extrabold transition-colors sm:px-[15px]",
            to === now ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" strokeWidth={2.4} />
          <span className="max-sm:hidden">{name}</span>
        </PageLink>
      ))}
    </nav>
  );
}

/** Whose page it is: asked for by the character's name, on the page alone. */
function MeButton() {
  const who = useWatched(me);
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <button
            type="button"
            aria-label={who ? who.name : "Your character"}
            className={cn(
              "flex h-9 min-w-0 items-center gap-2 rounded-xl px-3 text-[13.5px] font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring",
              who ? "bg-soft hover:bg-track" : "bg-primary text-primary-foreground hover:brightness-105",
            )}
          />
        }
      >
        <User className="size-4 flex-none" strokeWidth={2.5} />
        {who ? (
          <span className="truncate max-sm:max-w-24">{who.name}</span>
        ) : (
          <span>
            You<span className="max-sm:hidden">r character</span>
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="end" className="z-50">
          <Popover.Popup className={cn(floating, "w-[280px] p-2.5 outline-none")}>
            <NameField label="Your character's name" without={who ? [who.name] : []} onPick={setMe} onDone={() => setOpen(false)} />
            {who ? (
              <button type="button" onClick={() => (setMe(null), setOpen(false))} className="mt-1 h-8 w-full rounded-[10px] text-[13px] font-extrabold text-muted-foreground outline-none hover:bg-soft hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                Forget {who.name}
              </button>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// The icon shows the colours in use; the label says what a click does.
function ThemeButton() {
  const [theme, toggle] = useTheme();
  const label = theme === "dark" ? "Switch to light" : "Switch to dark";
  const Icon = theme === "dark" ? MoonIcon : SunIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={toggle}
            className="grid size-9 flex-none place-items-center rounded-xl border-[1.5px] border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
          />
        }
      >
        <Icon className="size-[17px]" strokeWidth={2.2} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Header() {
  const now = useWatched(page);
  return (
    <header className="sticky top-0 z-30 flex-none border-b-[1.5px] border-border bg-background">
      <div className="flex h-[60px] items-center justify-between gap-2.5 px-4 sm:h-[66px] sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <h1 className="text-[18px] font-black max-sm:hidden">BitDeck</h1>
          <div className="sm:ml-2">
            <Pages />
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2.5">
          <LiveBadge key={now} of={now} />
          <MeButton />
          <ThemeButton />
        </div>
      </div>
    </header>
  );
}
