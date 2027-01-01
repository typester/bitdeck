// The map itself: two canvases one over the other, and what they are drawn from. The ground and the many marks are the
// graphics card's, names and the few characters watched are on the upper canvas. One map lasts as long as the page, so
// that coming back to it is at once.

import { Watched } from "#lib/watched.ts";
import { me } from "#me.ts";
import { sailing, type End } from "#sail/sailing.ts";
import { BadgeDrawing } from "./badges.ts";
import { leastScale, regionAt, regionsIn, toScreen, toTiles, zoomed, type Camera, type Size } from "./camera.ts";
import { Ground, loadWorld, regionName, type WorldFile } from "./ground.ts";
import { hands } from "./hands.ts";
import { ROW } from "./hex.ts";
import { under, type Hit, type Pin } from "./hits.ts";
import { loadKinds, type Kind, type Kinds } from "./kinds.ts";
import { clock, MapLive } from "./live.ts";
import { BADGE, HOLE, INK, MARK, RIM, type Figure } from "./look.ts";
import { MarkDrawing } from "./marks.ts";
import { OTHERS, type Layer, type Person, type Wanted, type Whereabouts } from "./messages.ts";
import { drawOver, type Winds } from "./over.ts";
import { offer, offered, same, saved, type Saved } from "./saved.ts";
import { change, keepCamera, lastCamera, settings, type Seen } from "./settings.ts";
import { levelOf, spotsAt, type Level, type Spot } from "./spots.ts";
import { awayAt, statusOf, type Mine, type Status } from "./status.ts";

/** All the regions there are, from so far out that a window shows them all (`fit`). */
const START: Camera = { e: 6400, n: 6400, scale: 0 };
/** Close enough to see a town's paving. */
const NEAR_BY = Math.max(2, 3 / devicePixelRatio);
/** So close to a character: the lines between the tiles show on any screen (`gridAlpha`), and the paving. */
const beside = () => Math.max(8, 16 / devicePixelRatio);
/** A map this wide has a panel beside what it shows, and the voyage's card beside its way, which takes so much. */
const [WIDE, VOYAGE] = [900, 360];
/** What the map's own buttons take from the right with no panel beside them, on a wide window with room for a name. */
const TOOLS = { wide: 100, narrow: 64 };
/** Between two arrows of the wind, in pixels, about. */
const WINDS_APART = 60;
/** How close a click takes in what is there, by mouse and by finger, in pixels. */
const REACH = { mouse: 11, finger: 24 };
/** From this many pixels a tile on, a region's players and the places as they are now are asked for. */
export const CLOSE = 0.3;
/** A region stays live this long after it leaves the screen, and a change is taken once it has held for a while. */
const [LINGER_MS, SETTLE_MS] = [30_000, 1500];
const [LOOK_MS, AGAIN_MS, SLEEP_MS, MINUTE_MS] = [500, 15_000, 60_000, 60_000];
/** Between two pictures while things glide by themselves: a drag draws as often as the screen does. */
const GLIDE_MS = 50;
/** Close enough to see a town. */
const TOWN = 1.2;

const minuteNow = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

export interface Pointed {
  x: number;
  y: number;
  e: number;
  n: number;
  hits: Hit[];
}

export type Without = Record<"ground" | "wind" | "kinds", "no" | "busy" | "failed">;

/** Somebody the site itself looks out for, on the map while signed in. */
export interface Guest extends Person {
  name: string;
  /** What they are, told before how they are. */
  note: string;
  colour: string;
  figure?: Figure;
}

export class MapView {
  readonly pin = new Watched<Pin | null>(null);
  readonly pointed = new Watched<Pointed | null>(null);
  readonly camera = new Watched<Camera>(lastCamera() ?? START);
  readonly world = new Watched<WorldFile | null>(null);
  readonly kinds = new Watched<Kinds | null>(null);
  readonly me = me;
  readonly mine = new Watched<Mine>({ at: null, region: null });
  readonly guests = new Watched<Guest[]>([]);
  /** The time to the minute, for what is told as so long ago. */
  readonly minute = new Watched(minuteNow());
  /** What the map is still without: the ground in the middle of the view, the wind, the kinds to pick from. */
  readonly without = new Watched<Without>({ ground: "busy", wind: "no", kinds: "busy" });
  /** False where the browser cannot draw it. */
  readonly drawable: boolean;
  readonly live = new MapLive((layer, region) => this.heard(layer, region));
  /** Told of every picture whose view has moved, for what lies over the map and moves with it. */
  onMove: (() => void) | null = null;
  /** How much of the map a panel covers, from the right (`cover`). */
  covered = 0;
  /** Whether the map itself is wide, whatever the window is: it may have a part of the page. */
  readonly wide = new Watched(true);

  private readonly canvas = document.createElement("canvas");
  private readonly over = document.createElement("canvas");
  private size: Size = { width: 1, height: 1 };
  private dpr = 1;
  private gl: WebGL2RenderingContext | null = null;
  private ground: Ground | null = null;
  private marks: MarkDrawing | null = null;
  private badges: BadgeDrawing | null = null;
  private box: HTMLElement | null = null;
  private frame = 0;
  private gliding: ReturnType<typeof setTimeout> | undefined;
  private keeping: ReturnType<typeof setTimeout> | undefined;
  private sleeping: ReturnType<typeof setTimeout> | undefined;
  private picks: { kind: Kind; colour: string }[] = [];
  private spots: Spot[] = [];
  private level: Level | null = null;
  private shown: unknown[] = [];
  private asked: Record<string, string> = {};
  /** When each region was last on screen. */
  private readonly seen = new Map<number, number>();
  private regions = { live: "", next: "", since: 0 };
  /** Those seen signed in since the page began. */
  private readonly online = new Set<string>();
  private groundTurn = 0;
  private winds: Winds | null = null;
  private blowing = "";
  private shownWhole = "";
  /** Whoever is followed is gone close to, once it is known where they are. */
  private nearing = false;

  constructor() {
    for (const c of [this.canvas, this.over]) c.className = "absolute inset-0 size-full";
    this.over.classList.add("pointer-events-none");
    this.canvas.style.touchAction = "none";
    this.canvas.role = "img";
    this.canvas.ariaLabel = "Map";
    this.gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    this.drawable = this.gl !== null;
    if (!this.gl) return;
    hands(this.canvas, {
      pan: (dx, dy) => this.pan(dx, dy),
      zoom: (by, x, y) => this.zoom(by, x, y),
      click: (x, y, finger) => this.click(x, y, finger),
      point: (at) => this.point(at),
    });
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => this.begin());
    settings.subscribe(() => this.chosen());
    me.subscribe(() => this.named());
    this.guests.subscribe(() => (this.watch(), this.again()));
    sailing.voyage.subscribe(() => this.planned());
    sailing.bound.subscribe(() => this.redraw());
    for (const stars of [saved, offered]) stars.subscribe(() => this.redraw());
    this.live.people.subscribe(() => this.sight());
    if (me.get() && !lastCamera()) {
      this.nearing = true;
      change({ follow: me.get()!.id });
    }
    document.addEventListener("visibilitychange", () => this.rest());
    setInterval(() => this.look(), LOOK_MS);
    // Names on a canvas do not wait for their font by themselves.
    void document.fonts.load('800 13px "Nunito Variable"').then(() => this.again());
    this.begin();
    void this.readKinds();
    this.chosen();
  }

  private async readKinds() {
    try {
      this.kinds.set(await loadKinds());
      this.lack({ kinds: "no" });
      this.chosen();
    } catch {
      this.lack({ kinds: "failed" });
      setTimeout(() => void this.readKinds(), AGAIN_MS);
    }
  }

  /** A voyage just planned is shown whole. */
  private planned() {
    const v = sailing.voyage.get();
    const key = v && v.way && v.way !== "none" ? [v.to.e, v.to.n, v.from?.e, v.from?.n].join() : "";
    if (key && key !== this.shownWhole && !v?.quiet && v?.way && v.way !== "none") this.showAll([[v.to.e, v.to.n], ...v.way.turns.map((t): [number, number] => [t.e, t.n])]);
    if (key || !v) this.shownWhole = key;
    this.redraw();
  }

  private lack(over: Partial<Without>) {
    const held = this.without.get();
    const next = { ...held, ...over };
    if (next.ground !== held.ground || next.wind !== held.wind || next.kinds !== held.kinds) this.without.set(next);
  }

  /** Goes to a character just named, and along with them; one taken back is let go. */
  private named() {
    const who = me.get();
    this.nearing = who !== null;
    change({ follow: who?.id ?? null });
  }

  /** Everything on the graphics card, again when the browser took it away. */
  private begin() {
    const gl = this.gl!;
    this.marks = new MarkDrawing(gl);
    this.badges = new BadgeDrawing(gl);
    for (const [layer, regions] of Object.entries(this.live.marks)) for (const [r, m] of regions) this.marks.set(layer as Layer, r, m);
    this.level = null;
    this.ground = null;
    void this.readGround();
  }

  private async readGround() {
    const turn = ++this.groundTurn;
    try {
      const world = await loadWorld();
      if (turn !== this.groundTurn) return;
      if (!this.world.get()) this.live.ask({ type: "world", regions: world.regions.map((r) => r.id), places: world.places });
      this.world.set(world);
      this.ground?.free();
      this.ground = new Ground(this.gl!, world, () => (this.footing(), this.redraw()));
      this.look();
      const { e, n } = this.camera.get();
      const far = (id: number) => Math.hypot(((id - 1) % world.side) + 0.5 - e / world.size, Math.floor((id - 1) / world.side) + 0.5 - n / world.size);
      await this.ground.load(world.regions.map((r) => r.id).sort((a, b) => far(a) - far(b)));
    } catch {
      if (turn === this.groundTurn) this.footing(true);
      // A newer build has other files, which the page finds by asking for the list again.
      setTimeout(() => turn === this.groundTurn && void this.readGround(), AGAIN_MS);
    }
  }

  /** Whether there is ground in the middle of the view yet. */
  private footing(failed = false) {
    const world = this.world.get();
    const { e, n } = this.camera.get();
    const here = world && regionAt(e, n, world.side, world.size);
    const there = !!world && !!this.ground && (!world.regions.some((r) => r.id === here) || this.ground.has(here!));
    this.lack({ ground: there ? "no" : failed || this.without.get().ground === "failed" ? "failed" : "busy" });
  }

  /** Puts the map in a box on the page, until the returned function takes it out again. */
  attach(box: HTMLElement): () => void {
    this.box = box;
    box.prepend(this.canvas, this.over);
    const observer = new ResizeObserver(() => this.fit());
    observer.observe(box);
    this.fit();
    this.rest();
    return () => {
      observer.disconnect();
      this.box = null;
      this.pointed.set(null);
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.rest();
    };
  }

  /** Out of sight for a minute, the map lets go of the relays; it takes them up again at once. */
  private rest() {
    clearTimeout(this.sleeping);
    if (this.box && document.visibilityState === "visible") {
      this.live.ask({ type: "sleep", asleep: false });
      this.look();
      this.again();
    } else this.sleeping = setTimeout(() => this.live.ask({ type: "sleep", asleep: true }), SLEEP_MS);
  }

  private fit() {
    if (!this.box) return;
    const { width, height } = this.box.getBoundingClientRect();
    if (!width || !height) return;
    this.size = { width, height };
    // At the next frame, not while the browser tells of sizes: whoever watches it draws at once, which Chrome then calls a loop.
    if (this.wide.get() !== width >= WIDE) requestAnimationFrame(() => this.wide.get() !== this.size.width >= WIDE && this.wide.set(this.size.width >= WIDE));
    this.dpr = devicePixelRatio;
    for (const c of [this.canvas, this.over]) {
      c.width = Math.round(width * this.dpr);
      c.height = Math.round(height * this.dpr);
    }
    if (!this.camera.get().scale) this.camera.set({ ...START, scale: leastScale(this.size, this.world.get()?.size ?? 2560) });
    this.shown = [];
    this.paint();
  }

  private askOnce(ask: Parameters<MapLive["ask"]>[0]) {
    const text = JSON.stringify(ask);
    if (text === this.asked[ask.type]) return;
    this.asked[ask.type] = text;
    this.live.ask(ask);
  }

  private chosen() {
    const kinds = this.kinds.get();
    this.picks = settings.get().picks.flatMap((p) => {
      const kind = kinds?.by.get(p.key);
      return kind && p.shown ? [{ kind, colour: p.colour }] : [];
    });
    if (kinds) {
      const of = (layer: Kind["layer"]) => this.picks.filter((p) => p.kind.layer === layer).map((p) => p.kind);
      const wanted = of("resources").flatMap((k): Wanted[] => k.ids.map((id) => ({ id, group: k.key.startsWith("g:") ? k.key : null })));
      this.askOnce({ type: "kinds", creatures: of("creatures").flatMap((k) => k.ids), resources: wanted });
    }
    this.askOnce({ type: "others", shown: settings.get().others.shown });
    this.watch();
    this.locate();
    this.level = null;
    this.redraw();
  }

  private watch() {
    const me = this.me.get();
    const { tracked } = settings.get();
    const watched = [...(me ? [me] : []), ...tracked.filter((t) => t.id !== me?.id)];
    const guests = this.guests.get().filter((g) => !watched.some((p) => p.id === g.id));
    this.askOnce({ type: "people", people: [...watched.map(({ id, identity }) => ({ id, identity })), ...guests.map(({ id, identity }) => ({ id, identity, guest: true }))] });
  }

  private heard(layer: Layer | null, region: number) {
    if (layer) this.marks?.set(layer, region, this.live.marks[layer].get(region));
    else this.level = null;
    this.redraw();
  }

  private whereabouts = (id: string): Whereabouts | undefined => this.live.people.get().get(id);

  /** Keeps where those watched were last seen, now and then and as they sign out. */
  private sight() {
    const { seen, tracked } = settings.get();
    const me = this.me.get();
    const now: Record<string, Seen> = {};
    for (const { id } of me ? [me, ...tracked] : tracked) {
      const w = this.whereabouts(id);
      if (!w) continue;
      const left = w.online === false && this.online.delete(id);
      if (w.online) this.online.add(id);
      if (w.path && (left || (w.online && Date.now() - (seen[id]?.at ?? 0) > MINUTE_MS))) now[id] = { e: w.path[2], n: w.path[3], at: Date.now() };
    }
    if (Object.keys(now).length) change({ seen: { ...seen, ...now } });
    else this.locate();
  }

  private locate() {
    const me = this.me.get();
    const w = me ? this.whereabouts(me.id) : undefined;
    const last = me && settings.get().seen[me.id];
    const at: Mine["at"] = w?.path && w.online !== false ? [w.path[2], w.path[3]] : awayAt(w, last ?? null);
    const region = w?.region ?? null;
    const lost = !at && w?.online === false && !w.sought;
    const held = this.mine.get();
    if (String(at) === String(held.at) && region === held.region && lost === !!held.lost) return;
    this.mine.set({ at, region, lost });
    sailing.here(at, region, lost);
  }

  private status(id: string): Status {
    const { at, region } = this.mine.get();
    const from = { at: id === this.me.get()?.id ? null : at, region, regionName: (r: number) => regionName(this.world.get(), r) };
    return statusOf(this.whereabouts(id), settings.get().seen[id] ?? null, from, clock(), Date.now());
  }

  /** The character, the tracked ones shown, and the guests signed in. */
  private people(): (Pick<Guest, "id" | "name" | "colour" | "figure"> & { status: Status })[] {
    const s = settings.get();
    const me = this.me.get();
    const tracked = s.tracked.filter((t) => t.shown && t.id !== me?.id);
    const guests = this.guests.get().filter((g) => g.id !== me?.id && !tracked.some((t) => t.id === g.id) && this.whereabouts(g.id)?.online);
    const noted = (status: Status, note: string): Status => ({ ...status, text: `${note} · ${status.text}` });
    return [
      ...(me ? [{ id: me.id, name: me.name, colour: s.me, status: this.status(me.id) }] : []),
      ...tracked.map((t) => ({ id: t.id, name: t.name, colour: t.colour, status: this.status(t.id) })),
      ...guests.map((g) => ({ id: g.id, name: g.name, colour: g.colour, figure: g.figure, status: noted(this.status(g.id), g.note) })),
    ];
  }

  private stars(): (Saved & { kept: boolean })[] {
    return [...(settings.get().saved ? saved.get().map((p) => ({ ...p, kept: true })) : []), ...offered.get().map((p) => ({ ...p, kept: false }))];
  }

  /** Draws again soon. */
  redraw() {
    if (!this.box || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  /** All of it, though nothing seems to have changed. */
  private again() {
    this.shown = [];
    this.redraw();
  }

  /** The camera, with whoever is followed in its middle. */
  now(): Camera {
    const { follow } = settings.get();
    const held = this.camera.get();
    const at = follow === null ? null : this.status(follow).at;
    if (!at) return held;
    const next = { e: at[0], n: at[1], scale: this.nearing ? Math.max(held.scale, beside()) : held.scale };
    this.nearing = false;
    if (Math.abs(next.e - held.e) + Math.abs(next.n - held.n) < 1e-4 && next.scale === held.scale) return held;
    this.stand(next);
    return next;
  }

  private paint() {
    const { gl, box } = this;
    if (!gl || !box || gl.isContextLost()) return;
    if (devicePixelRatio !== this.dpr) return this.fit();
    const { dpr } = this;
    const s = settings.get();
    const camera = this.now();
    const now = clock();
    const level = levelOf(camera.scale);
    if (level !== this.level) {
      this.level = level;
      this.spots = spotsAt(level, this.live.places.get().values(), s, this.live.known.get());
      this.badges!.set(this.spots);
      this.shown = [];
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (this.ground) this.ground.draw(camera, s, dpr);
    else {
      gl.clearColor(0.106, 0.208, 0.314, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const rim = RIM * Math.min(s.size, 1) * dpr;
    this.badges!.draw(camera, dpr, Math.round(BADGE * s.size * dpr), rim);
    const marks = this.marks!;
    const size = MARK * s.size * dpr;
    marks.begin(camera, dpr, now);
    for (const { kind, colour } of [...this.picks].reverse()) {
      marks.draw(kind.layer, kind.ids, { shape: kind.shape, size, rim, fill: colour, ink: INK });
      if (kind.layer !== "resources") continue;
      marks.draw("caves", kind.ids, { shape: "circle", size: size * 2, rim, ...HOLE });
      marks.draw("caves", kind.ids, { shape: kind.shape, size, rim: 0, fill: colour, ink: colour });
    }
    if (s.others.shown) marks.draw("players", [OTHERS], { shape: "circle", size, rim, fill: s.others.colour, ink: INK });
    this.paintOver(camera, now);

    clearTimeout(this.gliding);
    if (this.live.moving > now) this.gliding = setTimeout(() => this.redraw(), GLIDE_MS - 6);
  }

  /** Names are dear to draw: again only when something they stand by has moved or changed. */
  private paintOver(camera: Camera, now: number) {
    const s = settings.get();
    const { live } = this;
    const gliding = [...live.people.get().values()].some((w) => w.path && w.path[4] + w.path[5] > now - 0.1);
    const voyage = sailing.voyage.get();
    this.blow(camera);
    const next = [camera, s, live.people.get(), live.places.get(), live.near.get(), this.pin.get(), this.world.get(), this.me.get(), voyage, sailing.bound.get(), this.winds, saved.get(), offered.get()];
    if (!gliding && next.every((x, i) => x === this.shown[i])) return;
    this.shown = next;
    const pin = this.pin.get();
    const mine = voyage && !voyage.from && this.me.get() ? this.status(this.me.get()!.id).at : null;
    drawOver(this.over, {
      camera,
      size: this.size,
      dpr: this.dpr,
      marks: s.size,
      world: this.world.get(),
      people: this.people().map((p) => ({ name: p.id === s.follow && p.id === this.me.get()?.id ? null : p.name, colour: p.colour, figure: p.figure, status: p.status, toward: this.whereabouts(p.id)?.toward ?? null })),
      voyage: voyage && { ...voyage, at: mine ?? (voyage.from && [voyage.from.e, voyage.from.n]), marked: sailing.byHand },
      bound: sailing.bound.get(),
      winds: s.wind ? this.winds : null,
      stars: this.stars(),
      markets: this.spots.filter((x) => x.badge === "market"),
      square: live.near.get().square,
      pin: pin && { e: pin.e, n: pin.n, empty: ![...pin.hits, ...this.stars()].some((x) => same(x, pin)) },
    });
    this.onMove?.();
  }

  /** Has the wind told over what is on screen and some way round it, once the view leaves what was told. */
  private blow({ e, n, scale }: Camera) {
    if (!settings.get().wind) return;
    const step = 2 ** Math.round(Math.log2(WINDS_APART / scale));
    const rise = step / ROW;
    const [halfE, halfN] = [this.size.width / 2 / scale, this.size.height / 2 / scale / ROW];
    const w = this.winds;
    if (w && w.step[0] === step && w.from[0] <= e - halfE && w.from[1] <= n - halfN && w.from[0] + step * w.across >= e + halfE && w.from[1] + rise * w.up >= n + halfN) return;
    const from: [number, number] = [Math.floor((e - halfE * 1.5) / step) * step, Math.floor((n - halfN * 1.5) / rise) * rise];
    const [across, up] = [Math.ceil((halfE * 3) / step) + 2, Math.ceil((halfN * 3) / rise) + 2];
    const key = [...from, step, across, up].join();
    if (key === this.blowing) return;
    this.blowing = key;
    if (!this.winds) this.lack({ wind: "busy" });
    void sailing.windOver(from, [step, rise], across, up).then((degrees) => {
      if (key !== this.blowing) return;
      this.lack({ wind: "no" });
      this.winds = { from, step: [step, rise], across, up, degrees };
      this.redraw();
    });
  }

  /** Which regions to keep live: those on screen, and for a while those that were; and where the view's middle is. */
  private look() {
    if (minuteNow() !== this.minute.get()) this.minute.set(minuteNow());
    const world = this.world.get();
    if (!world || !this.box || document.visibilityState !== "visible") return;
    const c = this.now();
    this.footing();
    const now = Date.now();
    const ids = world.regions.map((r) => r.id);
    const close = c.scale >= CLOSE;
    // From close by those no longer in sight are let go of at once: they would each send all that moves there.
    if (close && !this.regions.live.endsWith("close")) this.seen.clear();
    for (const id of regionsIn(c, this.size, ids, world.side, world.size)) this.seen.set(id, now);
    const next = ids.filter((id) => now - (this.seen.get(id) ?? 0) < LINGER_MS);
    const { regions } = this;
    const key = `${next.join()}${close ? " close" : ""}`;
    if (key !== regions.next) Object.assign(regions, { next: key, since: now });
    this.live.move(regions.next !== regions.live);
    if (regions.next !== regions.live && (!regions.live || now - regions.since >= SETTLE_MS)) {
      regions.live = regions.next;
      this.live.ask({ type: "regions", regions: next, close });
    }
    this.askOnce({ type: "middle", e: Math.round(c.e), n: Math.round(c.n), region: regionAt(c.e, c.n, world.side, world.size) });
  }

  private keep() {
    clearTimeout(this.keeping);
    this.keeping = setTimeout(() => keepCamera(this.camera.get()), 400);
  }

  private stand(camera: Camera) {
    if (camera.scale >= CLOSE && !this.regions.live.endsWith("close")) this.live.move(true);
    this.camera.set(camera);
    this.keep();
  }

  private moveTo(camera: Camera) {
    this.stand(camera);
    this.redraw();
  }

  zoom(by: number, x = this.size.width / 2, y = this.size.height / 2) {
    this.nearing = false;
    const { width, height } = this.size;
    const at: [number, number] = settings.get().follow === null ? [x, y] : [width / 2, height / 2];
    this.moveTo(zoomed(this.now(), this.size, ...at, by, leastScale(this.size, this.world.get()?.size ?? 2560)));
  }

  /** A drag lets go of whoever was followed. */
  private pan(dx: number, dy: number) {
    const c = this.now();
    this.nearing = false;
    if (settings.get().follow !== null) change({ follow: null });
    const [e, n] = toTiles(c, this.size, this.size.width / 2 - dx, this.size.height / 2 - dy);
    this.moveTo({ ...c, e, n });
  }

  /** So far out that all these places show, beside a voyage's card, which covers the map from the left or from above. */
  showAll(places: [e: number, n: number][]) {
    if (settings.get().follow !== null) change({ follow: null });
    const { width, height } = this.size;
    const voyage = sailing.voyage.get();
    const [left, top] = !voyage || voyage.quiet ? [0, 0] : width >= WIDE ? [VOYAGE, 0] : [0, height * 0.42];
    const [es, ns] = [places.map((p) => p[0]), places.map((p) => p[1])];
    const [e0, e1, n0, n1] = [Math.min(...es), Math.max(...es), Math.min(...ns), Math.max(...ns)];
    const right = this.covered || TOOLS[width >= WIDE ? "wide" : "narrow"];
    const [w, h] = [width - left - right - (width >= WIDE ? 140 : 80), height - top - 110];
    const scale = Math.min(Math.max(Math.min(w / Math.max(e1 - e0, 40), h / Math.max((n1 - n0) * ROW, 40)), leastScale(this.size, this.world.get()?.size ?? 2560)), NEAR_BY * 2);
    this.moveTo({ e: (e0 + e1) / 2 - (left - right) / 2 / scale, n: (n0 + n1) / 2 + top / 2 / scale / ROW, scale });
  }

  /** To a place, in the middle of what is uncovered and close enough to see a town, with its card open. */
  show(e: number, n: number) {
    if (settings.get().follow !== null) change({ follow: null });
    const scale = Math.max(this.camera.get().scale, TOWN);
    this.moveTo({ e: e + this.covered / 2 / scale, n, scale });
    this.pin.set({ ...this.under(...toScreen(this.camera.get(), this.size, e, n), REACH.mouse), e, n });
  }

  /** To places from elsewhere, a link's or copied ones: one with its card open, several so that all show. */
  open(places: Saved[]) {
    offer(places.length > 1 ? places : places.filter((p) => p.name));
    if (places.length === 1) this.show(places[0].e, places[0].n);
    else this.showAll(places.map((p) => [p.e, p.n]));
  }

  cover(pixels: number) {
    this.covered = pixels;
    this.onMove?.();
  }

  close() {
    this.pin.set(null);
    this.redraw();
  }

  private under(x: number, y: number, reach: number): Pin {
    const camera = this.now();
    return under(
      {
        camera,
        size: this.size,
        now: clock(),
        settings: settings.get(),
        live: this.live,
        kinds: this.kinds.get(),
        picked: this.picks,
        spots: spotsAt(levelOf(camera.scale), this.live.places.get().values(), settings.get(), this.live.known.get()),
        people: this.people().map((p) => ({ id: p.id, name: p.name, colour: p.colour, figure: p.figure, at: p.status.at, note: p.status.text })),
        stars: this.stars(),
      },
      x,
      y,
      reach,
    );
  }

  /** With a card open a click only closes it; while a voyage wants to know where it starts, it says so. */
  private click(x: number, y: number, finger: boolean) {
    if (sailing.picking.get()) {
      const { e, n, hits } = this.under(x, y, finger ? REACH.finger : REACH.mouse);
      return sailing.sailFrom(endOf(e, n, hits));
    }
    if (this.pin.get()) return this.close();
    this.pointed.set(null);
    this.pin.set(this.under(x, y, finger ? REACH.finger : REACH.mouse));
    this.redraw();
  }

  private point(at: [number, number] | null) {
    if (!at || !this.box) return this.pointed.set(null);
    const [x, y] = at;
    const [e, n] = toTiles(this.now(), this.size, x, y);
    const { hits } = this.under(x, y, REACH.mouse);
    this.canvas.style.cursor = hits.length ? "pointer" : "";
    this.pointed.set({ x, y, e, n, hits });
  }

  /** Where a place is on the screen now. */
  screen(e: number, n: number): [number, number] {
    return toScreen(this.now(), this.size, e, n);
  }
}

/** A place clicked as one end of a voyage, by the name of what is there. */
export function endOf(e: number, n: number, hits: Hit[]): End {
  const named = hits.find((h) => h.what === "star" && same(h, { e, n })) ?? hits.find((h) => h.place) ?? hits.find((h) => h.stone || h.what === "bank") ?? hits[0];
  const name = named && (named.place || !named.note ? named.name : named.stone || named.what === "bank" ? named.note : named.name);
  return { e, n, name: name || `${Math.round(n)}, ${Math.round(e)}` };
}

let map: MapView | null = null;
export const getMap = (): MapView => (map ??= new MapView());

if (import.meta.env.DEV) Object.assign(globalThis, { map: getMap });
