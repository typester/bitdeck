import type { ReactNode } from "react";
import { LINK } from "#components/Foot.tsx";
import { PageLink } from "#components/PageLink.tsx";

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2 className="mb-1 text-[17px] font-black">{title}</h2>
    <div className="flex flex-col gap-2">{children}</div>
  </section>
);
const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={to} target="_blank" rel="noreferrer" className={LINK}>
    {children}
  </a>
);

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-[720px] px-4 pt-6 pb-10 sm:px-7">
      <div className="flex flex-col gap-6 rounded-[20px] border-[1.5px] border-border bg-card p-5 text-[15px] leading-[23px] shadow-[0_3px_0_var(--shade)] sm:p-7">
        <div>
          <h1 className="mb-1 text-[24px] font-black">BitDeck</h1>
          <p>A map and a skill race for BitCraft Online, live from the game's public data.</p>
        </div>
        <Part title="What is here">
          <p>
            <PageLink to="map" className={LINK}>
              Map
            </PageLink>
            : the whole world with its roads. Put a whole tier of trees, ore or creatures on it, find claims by name, tier, market, bank or waystone, follow
            players, keep places by names of your own, and plan the quickest way by sea for your boat and the wind. A place copied in the game opens when you
            paste it on the map.
          </p>
          <p>
            <PageLink to="race" className={LINK}>
              Race
            </PageLink>
            : a live skill race between the players you pick. The address holds the boards, so a link opens the same race.
          </p>
          <p>
            See also <Out to="https://bds.typester.dev">BDS</Out>, a dressing simulator.
          </p>
        </Part>
        <Part title="Where it comes from">
          <p>Everything live comes from two community relays, relay.bitcraftsync.app and relay.bitjita.com. There would be no BitDeck without them.</p>
          <p>
            The wind is worked out with the game's published code. Checked against 39 boats at sea, the times were 0.2% off in all; gusts and your steering come
            on top.
          </p>
        </Part>
        <Part title="What it keeps">
          <p>
            Your character's name, your picks and the places you save stay in this browser. A link to your places holds them behind its #, which is sent to no
            server. BitDeck has none: a name you type goes to the relays alone.
          </p>
        </Part>
        <Part title="Who made it">
          <p>
            typester. The source, and the place to report a problem, is on <Out to="https://github.com/typester/bitdeck">GitHub</Out>. A fan project, not
            affiliated with or endorsed by Clockwork Labs.
          </p>
        </Part>
      </div>
    </main>
  );
}
