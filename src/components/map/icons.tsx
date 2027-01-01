import { cn } from "#lib/utils.ts";
import { BADGES, type Badge } from "#map/badges.ts";
import type { Hit } from "#map/hits.ts";
import { BOAT, FIGURE, INK, STAR, type Figure, type Shape } from "#map/look.ts";

/** A mark as the map draws it: in the circle that fills the picture. */
export function Mark({ shape, colour, size = 16, className }: { shape: Shape; colour: string; size?: number; className?: string }) {
  const [r, half] = [7.6, 7.6 * Math.SQRT1_2];
  return (
    <svg viewBox="-9 -9 18 18" width={size} height={size} aria-hidden="true" className={cn("flex-none", className)} stroke={INK} strokeWidth={1.8} strokeLinejoin="round" fill={colour}>
      {shape === "circle" ? <circle r={r} /> : null}
      {shape === "square" ? <rect x={-half} y={-half} width={2 * half} height={2 * half} /> : null}
      {shape === "triangle" ? <path d={`M0 ${-r}L${r * 0.866} ${r / 2}H${-r * 0.866}Z`} /> : null}
      {shape === "diamond" ? <path d={`M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z`} /> : null}
    </svg>
  );
}

export function BadgeIcon({ badge, size = 18 }: { badge: Badge; size?: number }) {
  const { name, colour, glyph, box, ink = "#ffffff" } = BADGES[badge];
  const s = (18 * 0.62) / (box ?? 960);
  return (
    <svg viewBox="-9 -9 18 18" width={size} height={size} role="img" aria-label={name} className="flex-none">
      <circle r={9} fill={INK} />
      <circle r={8} fill={colour} />
      <path d={glyph} fill={ink} transform={`scale(${s}) translate(${box ? "-12 -12" : "-480 480"})`} />
    </svg>
  );
}

/** A kept place's, hollow for one only offered. */
export function StarIcon({ kept = true, size = 18 }: { kept?: boolean; size?: number }) {
  return (
    <svg viewBox="-1 -1 26 26" width={size} height={size} aria-hidden="true" className="flex-none">
      <path d={STAR.path} fill={INK} stroke={INK} strokeWidth={4} strokeLinejoin="round" />
      <path d={STAR.path} fill={kept ? STAR.fill : INK} stroke={STAR.fill} strokeWidth={kept ? 0 : 2} strokeLinejoin="round" />
    </svg>
  );
}

/** Where the boat is bound for. */
export function BoatIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} aria-hidden="true" className="flex-none" fill="none" stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <circle r={12} fill={BOAT.fill} stroke="none" />
      <g transform="scale(0.62) translate(-12 -12)">{BOAT.paths.map((d) => <path key={d} d={d} />)}</g>
    </svg>
  );
}

export function FigureIcon({ figure: [body, ...lines], colour, size = 18, className }: { figure: Figure; colour: string; size?: number; className?: string }) {
  return (
    <svg viewBox="-1 -1 26 26" width={size} height={size} aria-hidden="true" className={cn("flex-none", className)} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={body} fill={colour} stroke={INK} strokeWidth={2.4} />
      <g stroke={FIGURE.line} strokeWidth={FIGURE.width}>{lines.map((d) => <path key={d} d={d} />)}</g>
    </svg>
  );
}

export function HitIcon({ icon }: { icon: Hit["icon"] }) {
  if ("star" in icon) return <StarIcon kept={icon.star === "kept"} />;
  if ("badge" in icon) return <BadgeIcon badge={icon.badge} />;
  if ("figure" in icon) return <FigureIcon {...icon} />;
  return (
    <span className="grid size-[18px] flex-none place-items-center">
      <Mark {...icon} size={14} />
    </span>
  );
}
