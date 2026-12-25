import { useSortable } from "@dnd-kit/react/sortable";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Busy } from "#components/Busy.tsx";
import { MoveBoard, Players, RemoveBoard, SkillPicker } from "#components/race/Controls.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip.tsx";
import type { ActivityText } from "#race/activity.ts";
import { getRace } from "#race/board.ts";
import type { BoardKind, BoardRow, BoardView, Unranked } from "#race/ranking.ts";
import type { Skill } from "#race/descs.ts";
import { count, short } from "#format.ts";
import { cn } from "#lib/utils.ts";
import { skillColor } from "#skillColors.ts";

const card =
  "overflow-hidden rounded-[20px] border-[1.5px] border-border bg-card shadow-[0_3px_0_var(--shade)] transition-[rotate,box-shadow] data-[dnd-dragging]:shadow-[0_18px_40px_-12px_rgb(0_0_0/0.28)]";

function Dot({ online }: { online: boolean | null }) {
  return (
    <i
      className={cn("size-2 shrink-0 rounded-full", online ? "bg-ok" : "bg-faint/60")}
      aria-label={online ? "Online" : online === false ? "Offline" : undefined}
    />
  );
}

function Bar({ pct, color, className }: { pct: number; color: string; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-track", className)}>
      <i className="block h-full rounded-full" style={{ width: `${Math.round(pct * 100)}%`, background: color }} />
    </div>
  );
}

function Rate({ row, windowMin, suffix = "" }: { row: BoardRow; windowMin: number; suffix?: string }) {
  if (row.perHour === null) {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="font-bold text-faint" />}>…</TooltipTrigger>
        <TooltipContent>Measuring: XP an hour shows after a minute</TooltipContent>
      </Tooltip>
    );
  }
  const text = `${short(row.perHour)}${suffix}`;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn("tabular-nums", row.perHour > 0 ? "font-black" : "font-bold text-muted-foreground")} />}>
        {text}
        {row.measuring ? <span className="ml-0.5 text-faint">*</span> : null}
      </TooltipTrigger>
      <TooltipContent>
        {row.measuring ? "Measuring: counted over the time this page has been open" : `Gained in the last ${windowMin} minutes, as an hourly rate`}
      </TooltipContent>
    </Tooltip>
  );
}

function Activity({ a, className }: { a: ActivityText | null; className?: string }) {
  if (!a) return <span className={className} />;
  const full = a.detail ? `${a.label} ${a.detail}` : a.label;
  return (
    <span title={full} className={cn("min-w-0 truncate text-[14px]", a.quiet ? "font-bold text-faint" : "text-muted-foreground", className)}>
      <b className={cn(!a.quiet && "font-extrabold text-foreground")}>{a.label}</b>
      {a.detail ? ` ${a.detail}` : ""}
    </span>
  );
}

function behindText(row: BoardRow, kind: BoardKind, long: boolean): string {
  if (row.behind === null) return "—";
  const amount = kind === "total-level" ? `${count(row.behind)} lv` : short(row.behind);
  return long ? `${amount} behind` : amount;
}

const head = "text-[11.5px] font-black tracking-[0.06em] text-faint uppercase";

/** Takes a player off the board: on a row's hover or focus with a mouse, always (faint) on a touch screen. */
function RemovePlayer({ index, rowKey, name }: { index: number; rowKey: string; name: string }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${name}`}
      title={`Remove ${name}`}
      onClick={() => getRace().removePlayer(index, rowKey)}
      className="grid size-6 shrink-0 place-items-center justify-self-end rounded-full text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-soft hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-70"
    >
      <X className="size-3.5" strokeWidth={2.6} />
    </button>
  );
}

function unrankedText(u: Unranked): ReactNode {
  if (u.state === "missing") return "No player named";
  return u.state === "waiting" ? <Busy label="Loading" /> : null;
}

function UnrankedName({ u }: { u: Unranked }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2 font-black", u.state === "missing" && "text-faint")}>
      {u.state === "missing" ? null : <Dot online={null} />}
      <span className="truncate">{u.name}</span>
    </span>
  );
}

/** One board alone: a row a player across the page's width. */
function WideRows({ index, view, kind, windowMin }: { index: number; view: BoardView; kind: BoardKind | null; windowMin: number }) {
  const color = skillColor(view.title ?? "");
  const total = kind !== "skill";
  return (
    <>
      {kind !== null ? (
        <div className={cn("board-grid border-b-[1.5px] border-border px-5 pt-3.5 pb-2.5", head)}>
          <span />
          <span>Player</span>
          <span>{total ? "Total level" : "Level"}</span>
          <span className="text-right">{total ? "Total XP" : "XP"}</span>
          <span className="text-right">Behind</span>
          <span className="text-right">XP/h</span>
          <span>Now</span>
          <span />
        </div>
      ) : null}
      {kind !== null
        ? view.rows.map((r, i) => (
            <div key={r.key} className="group board-grid border-b-[1.5px] border-border px-5 py-3.5 last:border-b-0">
              <span className="font-black text-muted-foreground tabular-nums">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-2 font-black">
                <Dot online={r.online} />
                <span className="truncate">{r.name}</span>
              </span>
              <span>
                <span className="font-black tabular-nums">{r.level}</span>
                {r.pct !== null ? (
                  <>
                    <span className="ml-1.5 text-[13px] font-bold text-muted-foreground tabular-nums">{Math.floor(r.pct * 100)}%</span>
                    <Bar pct={r.pct} color={color} className="mt-1.5 max-w-[120px]" />
                  </>
                ) : null}
              </span>
              <span className="text-right font-black tabular-nums">{count(r.xp)}</span>
              <span className="text-right font-bold text-muted-foreground tabular-nums">{behindText(r, kind, false)}</span>
              <span className="text-right">
                <Rate row={r} windowMin={windowMin} />
              </span>
              <Activity a={r.activity} />
              <RemovePlayer index={index} rowKey={r.key} name={r.name} />
            </div>
          ))
        : null}
      {view.unranked.map((u) => (
        <div key={u.key} className="group board-grid border-b-[1.5px] border-border px-5 py-3.5 last:border-b-0">
          <span />
          <UnrankedName u={u} />
          <span className="col-span-5 text-[14px] font-bold text-faint">{unrankedText(u)}</span>
          <RemovePlayer index={index} rowKey={u.key} name={u.name} />
        </div>
      ))}
    </>
  );
}

/** A board on a phone or beside others: three lines a player. */
function CompactRows({ index, view, kind, windowMin }: { index: number; view: BoardView; kind: BoardKind | null; windowMin: number }) {
  const color = skillColor(view.title ?? "");
  return (
    <>
      {kind !== null
        ? view.rows.map((r, i) => (
            <div key={r.key} className="group flex flex-col gap-2 border-b-[1.5px] border-border px-4 py-3.5 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 font-black">
                  <span className="text-muted-foreground tabular-nums">{i + 1}</span>
                  <Dot online={r.online} />
                  <span className="truncate">{r.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Rate row={r} windowMin={windowMin} suffix="/h" />
                  <RemovePlayer index={index} rowKey={r.key} name={r.name} />
                </span>
              </div>
              {r.pct !== null ? (
                <div className="flex items-center gap-2.5">
                  <span className="font-black tabular-nums">{r.level}</span>
                  <Bar pct={r.pct} color={color} className="flex-1" />
                  <span className="text-[13px] font-bold text-muted-foreground tabular-nums">{Math.floor(r.pct * 100)}%</span>
                </div>
              ) : (
                <div className="text-[13.5px] font-bold text-muted-foreground">
                  Total level <span className="font-black text-foreground tabular-nums">{count(r.level)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 text-[14px]">
                <span className="shrink-0 font-black tabular-nums">
                  {short(r.xp)}
                  <span className="font-bold text-muted-foreground"> · {behindText(r, kind, true)}</span>
                </span>
                <Activity a={r.activity} className="text-right" />
              </div>
            </div>
          ))
        : null}
      {view.unranked.map((u) => (
        <div key={u.key} className="group flex items-center justify-between gap-3 border-b-[1.5px] border-border px-4 py-3 last:border-b-0">
          <span className="flex min-w-0 items-center gap-2">
            <UnrankedName u={u} />
            {unrankedText(u) ? <span className="flex shrink-0 items-center gap-1.5 text-[13.5px] font-bold text-faint">· {unrankedText(u)}</span> : null}
          </span>
          <RemovePlayer index={index} rowKey={u.key} name={u.name} />
        </div>
      ))}
    </>
  );
}

/** What a board says above its rows: before it has players, and before it has a skill to rank them by. */
function notice(view: BoardView, skills: Skill[]): string | null {
  if (!view.chips.length) return "Add players by their character names to race them.";
  if (view.kind === null) return skills.length ? "Pick a skill to rank the players by." : "Loading the skills…";
  return null;
}

/**
 * A board across the page's width, the only one or one under another: its skill, players and remove button above the
 * wide table, in one card (three lines a player on phones).
 */
export function WideBoard({
  index,
  view,
  skills,
  full,
  windowMin,
  several,
}: {
  index: number;
  view: BoardView;
  skills: Skill[];
  full: boolean;
  windowMin: number;
  several: boolean;
}) {
  const note = notice(view, skills);
  const { ref, handleRef } = useSortable({ id: view.id, index, disabled: !several });
  return (
    <div ref={ref} className={card}>
      <div className="flex items-start gap-3 border-b-[1.5px] border-border p-4 last:border-b-0 sm:items-center sm:px-5">
        {several ? <MoveBoard handleRef={handleRef} title={view.title} /> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
          <SkillPicker index={index} skills={skills} skill={view.skill} showLabel />
          <Players index={index} chips={view.chips} full={full} />
        </div>
        {several ? <RemoveBoard index={index} title={view.title} /> : null}
      </div>
      {note ? <p className="border-b-[1.5px] border-border px-5 py-4 text-[14px] font-extrabold text-muted-foreground last:border-b-0">{note}</p> : null}
      <div className="hidden sm:block">
        <WideRows index={index} view={view} kind={view.kind} windowMin={windowMin} />
      </div>
      <div className="sm:hidden">
        <CompactRows index={index} view={view} kind={view.kind} windowMin={windowMin} />
      </div>
    </div>
  );
}

/** A board beside others: its skill, players and rows in one card. */
export function BoardCard({
  index,
  view,
  skills,
  full,
  windowMin,
}: {
  index: number;
  view: BoardView;
  skills: Skill[];
  full: boolean;
  windowMin: number;
}) {
  const note = notice(view, skills);
  const { ref, handleRef } = useSortable({ id: view.id, index });
  return (
    <div ref={ref} className={cn(card, "data-[dnd-dragging]:rotate-[1.2deg]")}>
      <div className="flex items-center gap-2 px-4 pt-3.5 pb-2.5">
        <MoveBoard handleRef={handleRef} title={view.title} />
        <SkillPicker index={index} skills={skills} skill={view.skill} />
        <span className="flex-1" />
        <RemoveBoard index={index} title={view.title} />
      </div>
      <div className="border-b-[1.5px] border-border px-4 pb-3">
        <Players index={index} chips={view.chips} full={full} compact />
      </div>
      {note ? <p className="border-b-[1.5px] border-border px-5 py-4 text-center text-[14px] font-extrabold text-muted-foreground last:border-b-0">{note}</p> : null}
      <CompactRows index={index} view={view} kind={view.kind} windowMin={windowMin} />
    </div>
  );
}
