// The hands on the map: a drag moves it, two fingers or the wheel zoom, and a press that stays where it is is a click.

const SLACK = 4;
const POINT_MS = 40;

export interface Hands {
  pan(dx: number, dy: number): void;
  /** By a factor, about a point. */
  zoom(by: number, x: number, y: number): void;
  click(x: number, y: number, finger: boolean): void;
  /** What the mouse is over now and then; null once it has left or drags. */
  point(at: [number, number] | null): void;
}

export function hands(canvas: HTMLCanvasElement, on: Hands) {
  const down = new Map<number, [number, number]>();
  let from: [number, number] = [0, 0];
  let moved = false;
  let over: [number, number] | null = null;
  let soon: ReturnType<typeof setTimeout> | undefined;

  const at = (e: MouseEvent): [number, number] => {
    const { left, top } = canvas.getBoundingClientRect();
    return [e.clientX - left, e.clientY - top];
  };
  const pointSoon = () => {
    soon ??= setTimeout(() => {
      soon = undefined;
      if (over && !down.size) on.point(over);
    }, POINT_MS);
  };
  const spread = () => {
    const [a, b] = [...down.values()];
    return { far: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
  };

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, at(e));
    moved = down.size > 1;
    from = at(e);
  });
  canvas.addEventListener("pointermove", (e) => {
    const here = at(e);
    const last = down.get(e.pointerId);
    if (!last) {
      if (e.pointerType !== "mouse") return;
      over = here;
      return pointSoon();
    }
    if (down.size > 1) {
      const before = spread();
      down.set(e.pointerId, here);
      const after = spread();
      on.pan(after.x - before.x, after.y - before.y);
      return on.zoom(after.far / before.far, after.x, after.y);
    }
    if (!moved) {
      if (Math.hypot(here[0] - from[0], here[1] - from[1]) < SLACK) return;
      moved = true;
      canvas.style.cursor = "grabbing";
      on.point(null);
    }
    down.set(e.pointerId, here);
    on.pan(here[0] - last[0], here[1] - last[1]);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    canvas.style.cursor = "";
    if (!moved && e.type === "pointerup") on.click(...at(e), e.pointerType !== "mouse");
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => {
    over = null;
    on.point(null);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const far = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
      // A pinch on a trackpad comes as a wheel with Control.
      on.zoom(Math.exp(-far * (e.ctrlKey ? 0.01 : 0.0022)), ...at(e));
      on.point(null);
      pointSoon();
    },
    { passive: false },
  );
}
