// Moving a list's buttons about with the mouse: the one held follows the pointer, and the rest make way for it. A press that
// stays where it is remains a click.

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

const SLACK = 5;
const SLIDE = { duration: 170, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" };

interface Press {
  key: string;
  x: number;
  y: number;
  /** Where in the button it is held. */
  dx: number;
  dy: number;
}

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(n, high));
const keyOf = (button: HTMLElement) => button.dataset.key!;

/** The room there is in the row, the space between two buttons, and from one line of them to the next. */
interface Room {
  width: number;
  gap: number;
  line: number;
}

/**
 * The place nearest to where a button is held, by where it would be laid out there: the line first, then how far along
 * it. `others` are the widths of the rest in order; `x` and `y` are its corner's.
 */
export function placeOf(width: number, others: number[], room: Room, x: number, y: number): number {
  let [left, top, place, nearest] = [0, 0, 0, Infinity];
  const weigh = (i: number, l: number, t: number) => {
    const far = Math.abs(t - y) * 1e4 + Math.abs(l - x);
    if (far <= nearest) [place, nearest] = [i, far];
  };
  [...others, 0].forEach((other, i) => {
    weigh(i, left, top);
    // Where it does not fit, it begins the next line.
    if (left && left + width > room.width) weigh(i, 0, top + room.line);
    if (left && left + other > room.width) [left, top] = [0, top + room.line];
    left += other + room.gap;
  });
  return place;
}

/**
 * `row` goes on the element the buttons are placed in, and `data-key` on each. While one is held, `held` has its key
 * and the order as it stands. Let go, `onMoved` gets its key and that of the button it is now in front of, or null.
 */
export function useMoving(onMoved: (key: string, before: string | null) => void) {
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const listening = useRef<AbortController>(undefined);
  /** Whether the last press became a move, whose click is then none. */
  const moving = useRef(false);
  /** Each button's width when the move began: a digit more or less changes it on the way. */
  const widths = useRef(new Map<string, number>());
  /** Where each button was drawn before it changes places. */
  const drawn = useRef(new Map<string, DOMRect>());
  const [held, setHeld] = useState<{ key: string; order: string[] } | null>(null);

  const buttons = () => [...box.current!.querySelectorAll<HTMLElement>("[data-key]")];

  function remember() {
    drawn.current = new Map(buttons().map((b) => [keyOf(b), b.getBoundingClientRect()]));
  }

  /** Draws the button held under the pointer, though never outside the row, and tells where its corner would be. */
  function float(button: HTMLElement, { x, y, dx, dy }: Press) {
    const row = box.current!.getBoundingClientRect();
    const corner = { x: x - dx - row.left, y: y - dy - row.top };
    const left = between(0, corner.x, row.width - button.offsetWidth);
    const top = between(0, corner.y, row.height - button.offsetHeight);
    button.style.transform = `translate(${left - button.offsetLeft}px, ${top - button.offsetTop}px)`;
    return corner;
  }

  function carry(p: Press) {
    const all = buttons();
    const button = all.find((b) => keyOf(b) === p.key);
    if (!button) return;
    const { x, y } = float(button, p);
    const width = (key: string) => widths.current.get(key) ?? 0;
    const gap = parseFloat(getComputedStyle(box.current!).columnGap);
    const room = { width: box.current!.clientWidth, gap, line: button.offsetHeight + gap };
    const order = all.map(keyOf).filter((key) => key !== p.key);
    order.splice(placeOf(width(p.key), order.map(width), room, x, y), 0, p.key);
    if (order.every((key, i) => key === keyOf(all[i]))) return;
    remember();
    setHeld({ key: p.key, order });
  }

  function letGo(p: Press, keep: boolean) {
    listening.current?.abort();
    press.current = null;
    const all = buttons();
    const button = all.find((b) => keyOf(b) === p.key);
    if (moving.current && button) {
      remember();
      button.style.transform = "";
      const next = all[all.indexOf(button) + 1];
      if (keep) onMoved(p.key, next ? keyOf(next) : null);
    }
    setHeld(null);
  }

  function onPointerDown(e: PointerEvent) {
    moving.current = false;
    const button = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
    // With Control it is a Mac's right click.
    if (!button || e.button !== 0 || e.ctrlKey || e.pointerType === "touch") return;
    const at = button.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const p: Press = { key: keyOf(button), ...start, dx: start.x - at.left, dy: start.y - at.top };
    press.current = p;
    listening.current?.abort();
    listening.current = new AbortController();
    const { signal } = listening.current;

    function follow(m: globalThis.PointerEvent) {
      // The release was not heard here.
      if (!m.buttons) return letGo(p, false);
      p.x = m.clientX;
      p.y = m.clientY;
      if (!moving.current) {
        if (Math.hypot(p.x - start.x, p.y - start.y) < SLACK) return;
        moving.current = true;
        button!.getAnimations().forEach((a) => a.cancel());
        widths.current = new Map(buttons().map((b) => [keyOf(b), b.offsetWidth]));
        setHeld({ key: p.key, order: buttons().map(keyOf) });
      }
      carry(p);
    }
    addEventListener("pointermove", follow, { signal });
    addEventListener("pointerup", () => letGo(p, true), { signal });
    addEventListener("pointercancel", () => letGo(p, false), { signal });
    addEventListener("keydown", (k) => k.key === "Escape" && letGo(p, false), { signal });
  }

  function onClickCapture(e: MouseEvent) {
    // One from the keyboard counts no presses.
    if (moving.current && e.detail) e.stopPropagation();
    moving.current = false;
  }

  // Slides each button from where it was drawn to its new place.
  useLayoutEffect(() => {
    const before = drawn.current;
    if (!before.size) return;
    drawn.current = new Map();
    const row = box.current!.getBoundingClientRect();
    for (const button of buttons()) {
      if (keyOf(button) === press.current?.key) {
        float(button, press.current);
        continue;
      }
      const was = before.get(keyOf(button));
      if (!was) continue;
      const [x, y] = [was.left - row.left - button.offsetLeft, was.top - row.top - button.offsetTop];
      if (Math.hypot(x, y) > 0.5) button.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], SLIDE);
    }
  });

  useEffect(() => () => listening.current?.abort(), []);

  return { held, row: { ref: box, onPointerDown, onClickCapture } };
}
