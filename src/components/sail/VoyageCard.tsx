import { Check, ChevronDown, ChevronUp, Copy, CopyCheck, Crosshair, MapPin, Navigation, Route, Sailboat, User, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Busy } from "#components/Busy.tsx";
import { NameField } from "#components/NameField.tsx";
import { floating, Small } from "#components/map/parts.tsx";
import { count } from "#format.ts";
import { useWatched } from "#lib/watched.ts";
import { useSlow } from "#lib/wait.ts";
import { cn } from "#lib/utils.ts";
import { getMap } from "#map/view.ts";
import { me, setMe } from "#me.ts";
import { heading } from "#sail/course.ts";
import type { Turn, Way } from "#sail/messages.ts";
import { sailing } from "#sail/sailing.ts";

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "38 min", "1 h 04 min". */
export function lasting(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under a minute";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** The time so many seconds from now, told again each minute. */
const arrival = (seconds: number, _minute: number) => CLOCK.format(new Date(Date.now() + seconds * 1000));

/** Fewer tiles on foot than this are not worth a word. */
const WALK = 25;

/** The game's own link to a place, north first. */
const linkTo = ({ e, n }: Pick<Turn, "e" | "n">) => `(coord=${Math.round(n)},${Math.round(e)})`;

function CopyButton({ text, label, all = false }: { text: string; label: string; all?: boolean }) {
  const [copied, setCopied] = useState(false);
  const again = () => void navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)));
  return <Small icon={copied ? Check : all ? CopyCheck : Copy} label={copied ? "Copied" : label} tip onClick={again} />;
}

/** A leg: which way, to where, how far and how long. */
function Leg({ from, to, now }: { from: Pick<Turn, "e" | "n">; to: Turn; now: boolean }) {
  const { name, degrees } = heading([from.e, from.n], [to.e, to.n]);
  return (
    <div className={cn("flex items-center gap-1.5 rounded-[10px] px-1.5", now ? "bg-accent py-1.5 text-accent-foreground" : "py-0.5")}>
      <Navigation className={cn("flex-none", now ? "size-[18px]" : "size-3.5 text-muted-foreground")} strokeWidth={2.4} style={{ transform: `rotate(${degrees - 45}deg)` }} fill={now ? "currentColor" : "none"} />
      <span className={cn("w-8 flex-none font-black", now ? "text-[15px]" : "text-[13px]")}>{name}</span>
      <span className="flex-1 text-[13px] font-bold whitespace-nowrap tabular-nums">
        {Math.round(to.n)}, {Math.round(to.e)}
      </span>
      <span className={cn("flex-none text-[12.5px] font-bold tabular-nums", !now && "text-muted-foreground")}>
        {now ? `${count(Math.round(to.tiles))} tiles · ` : ""}
        {to.seconds < 90 ? `${Math.max(10, Math.round(to.seconds / 10) * 10)} s` : `${Math.round(to.seconds / 60)} min`}
      </span>
      <CopyButton text={linkTo(to)} label="Copy" />
    </div>
  );
}

function Turns({ way, at }: { way: Way; at: [number, number] | null }) {
  const [open, setOpen] = useState(false);
  const { turns } = way;
  const next = turns[way.next];
  // The first leg from where the boat is now.
  const here = way.walk[0] > 0 || !at ? turns[way.next - 1] : { e: at[0], n: at[1] };
  const after = turns.slice(way.next + 1);
  const rest = after.reduce((all, t) => ({ seconds: all.seconds + t.seconds, tiles: all.tiles + t.tiles }), { seconds: 0, tiles: 0 });
  const now: Turn = { ...next, seconds: way.seconds - rest.seconds, tiles: way.tiles - rest.tiles };
  return (
    <div className="mt-2 border-t-[1.5px] border-border pt-2">
      <Leg from={here} to={now} now />
      {open ? <div className="mt-1 max-h-[34vh] overflow-y-auto">{after.map((t, i) => <Leg key={`${t.e} ${t.n}`} from={i ? after[i - 1] : next} to={t} now={false} />)}</div> : null}
      <div className="mt-1 flex items-center justify-between pl-1.5">
        {after.length ? (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 rounded-[8px] py-1 pr-2 text-[12.5px] font-extrabold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            {after.length} more {after.length === 1 ? "turn" : "turns"}
          </button>
        ) : (
          <span />
        )}
        <CopyButton text={turns.slice(way.next).map(linkTo).join(" ")} label="Copy every turn" all />
      </div>
    </div>
  );
}

const Line = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <div className="flex min-h-7 items-center gap-1.5 text-[13px] font-bold text-muted-foreground">
    {icon}
    {children}
  </div>
);

/** The boat, and for who has no character here how good a sailor. */
function BoatLine() {
  const boats = useWatched(sailing.boats);
  const sailor = useWatched(sailing.sailor);
  const chosen = useWatched(sailing.chosen);
  const boat = sailing.boatOf(boats, sailor, chosen);
  if (!boat) return null;
  const { kind, level, boost } = boat;
  const own = boats.filter((b) => sailor?.has.includes(b.id));
  const others = boats.filter((b) => !own.includes(b));
  const options = (list: typeof boats) => [...list].reverse().map((b) => <option key={b.id} value={b.id}>{b.name}</option>);
  return (
    <Line icon={<Sailboat className="size-4 flex-none" strokeWidth={2.3} />}>
      <select
        aria-label="Boat"
        value={kind.id}
        onChange={(e) => sailing.choose({ boat: Number(e.target.value) })}
        className="h-7 min-w-0 rounded-[8px] bg-soft px-1.5 text-[13px] font-extrabold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {own.length ? <optgroup label="Yours">{options(own)}</optgroup> : null}
        {own.length ? <optgroup label="Others">{options(others)}</optgroup> : options(others)}
      </select>
      {sailor ? (
        <span className="truncate tabular-nums">
          Sailing {level}
          {boost > 1.001 ? ` · +${Math.round((boost - 1) * 100)}%` : ""}
        </span>
      ) : (
        <label className="flex items-center gap-1.5">
          Sailing
          <input
            type="number"
            min={1}
            max={110}
            value={level}
            onChange={(e) => sailing.choose({ level: Math.min(Math.max(Number(e.target.value) || 1, 1), 110) })}
            className="h-7 w-14 rounded-[8px] bg-soft px-1.5 text-[13px] font-extrabold text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      )}
    </Line>
  );
}

function StartLine() {
  const voyage = useWatched(sailing.voyage);
  const picking = useWatched(sailing.picking);
  const who = useWatched(me);
  const [naming, setNaming] = useState(false);
  if (!voyage) return null;
  if (naming) return <NameField label="Your character's name" without={[]} onPick={(p) => (setMe(p), sailing.sailFrom(null))} onDone={() => setNaming(false)} />;
  const { from } = voyage;
  return (
    <Line icon={<MapPin className="size-4 flex-none" strokeWidth={2.3} />}>
      <span className={cn("min-w-0 flex-1 truncate", picking && "font-extrabold text-accent-foreground")}>{picking ? "Click where you set out" : `From ${from ? from.name : (who?.name ?? "")}`}</span>
      {from || !who ? <Small icon={User} label={who ? `From ${who.name}` : "From your character"} tip onClick={() => (who ? sailing.sailFrom(null) : setNaming(true))} /> : null}
      <Small icon={Crosshair} label="Set out from another place" tip on={picking} onClick={() => sailing.picking.set(!picking)} />
    </Line>
  );
}

/** What the way still waits for. */
function Coming({ from }: { from: string | null }) {
  const who = useWatched(me);
  const { at, lost } = useWatched(getMap().mine);
  const unheard = useWatched(sailing.unheard);
  const link = useWatched(getMap().live.info);
  const slow = useSlow(true);
  const sought = !from && !!who && !at;
  if (!from && (!who || (lost && !at))) return null;
  const what = sought ? who.name : "the way";
  return (
    <div className="mt-1 mb-1.5 flex items-center gap-2.5 text-[14px] font-extrabold text-muted-foreground">
      {unheard || (sought && link?.status === "offline") ? "No answer from the relays, still trying" : `${slow ? "Still finding" : "Finding"} ${what}`}
      <Busy className="text-primary" />
    </div>
  );
}

/** The voyage planned: how long, when it arrives, in what, and where to turn. */
export function VoyageCard() {
  const map = getMap();
  const voyage = useWatched(sailing.voyage);
  const { at: mine } = useWatched(map.mine);
  const minute = useWatched(map.minute);
  if (!voyage) return null;
  const { to, from } = voyage;
  const at = from ? null : mine;
  const way = voyage.way === "none" ? null : voyage.way;
  const saved = way && way.saves !== null ? Math.round(way.saves / 60) : 0;
  const walks = way?.walk.map((w) => (w < WALK ? 0 : count(Math.round(w))));
  return (
    <section aria-label="Voyage" className={cn(floating, "pointer-events-auto w-[336px] max-w-full p-3")}>
      <div className="flex items-center gap-2">
        <span className="grid size-6 flex-none place-items-center rounded-full bg-[#5865e0] text-white">
          <Sailboat className="size-[15px]" strokeWidth={2.5} />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-black">{to.name}</h2>
        {way && !way.there ? <Small icon={Route} label="The whole way" tip onClick={() => map.showAll([[to.e, to.n], ...way.turns.map((t): [number, number] => [t.e, t.n])])} /> : null}
        <Small icon={X} label="End" onClick={() => sailing.end()} />
      </div>
      {way?.there ? (
        <div className="mt-1 text-[22px] leading-8 font-black">
          Arrived
          {walks?.[1] ? <span className="ml-2 text-[13px] font-bold text-muted-foreground tabular-nums">{walks[1]} tiles to go on foot</span> : null}
        </div>
      ) : way ? (
        <div aria-busy={voyage.old} className={cn("transition-opacity", voyage.old && "opacity-45")}>
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-[26px] leading-8 font-black tabular-nums">
              {lasting(way.seconds)}
              {voyage.old ? <Busy label="Finding the way" className="ml-2.5" /> : null}
            </span>
            <span className="text-[14px] font-extrabold tabular-nums">arrives {arrival(way.seconds, minute)}</span>
          </div>
          <div className="mb-1.5 text-[12.5px] font-bold text-muted-foreground tabular-nums">
            {count(Math.round(way.tiles))} tiles{saved > 0 ? ` · ${saved} min less than the shortest way` : ""}
          </div>
        </div>
      ) : voyage.way === "none" ? (
        <div className="mt-1 mb-1.5 flex items-center gap-2.5 text-[14px] font-extrabold text-muted-foreground">
          No way by sea
          {voyage.old ? <Busy className="text-primary" /> : null}
        </div>
      ) : (
        <Coming key={`${to.e} ${to.n}`} from={from?.name ?? null} />
      )}
      {way?.there ? null : (
        <>
          <BoatLine />
          <StartLine />
        </>
      )}
      {way && !way.there && walks?.some(Boolean) ? (
        <div className="pl-[22px] text-[12.5px] font-bold text-muted-foreground tabular-nums">
          On foot: {[walks[0] && `${walks[0]} tiles to the boat`, walks[1] && `${walks[1]} tiles from the landing`].filter(Boolean).join(", ")}
        </div>
      ) : null}
      {way && !way.there && way.turns.length > 1 ? (
        <div className={cn("transition-opacity", voyage.old && "opacity-45")}>
          <Turns way={way} at={at} />
        </div>
      ) : null}
    </section>
  );
}
