import { DragDropProvider } from "@dnd-kit/react";
import { isSortable } from "@dnd-kit/react/sortable";
import { Plus } from "lucide-react";
import { Foot } from "#components/Foot.tsx";
import { BoardCard, WideBoard } from "#components/race/Board.tsx";
import { LayoutPicker, WindowPicker } from "#components/race/Controls.tsx";
import { MAX_BOARDS, MAX_PLAYERS } from "#race/address.ts";
import { getRace } from "#race/board.ts";
import { useRace } from "#race/useRace.ts";
import { useSettings } from "#settings.ts";

export default function RacePage() {
  const snap = useRace();
  const { layout } = useSettings();
  const { selection, boards, skills } = snap;
  const several = boards.length > 1;
  const shared = { skills, full: snap.players >= MAX_PLAYERS, windowMin: selection.windowMin };

  return (
    <main className="mx-auto flex max-w-[1240px] flex-col gap-4 px-4 pt-4 pb-7 sm:px-7 sm:pt-5">
      <div className="flex items-center gap-3 sm:justify-end">
        <WindowPicker value={selection.windowMin} />
        {several ? <LayoutPicker className="hidden min-[760px]:inline-flex" /> : null}
      </div>
      {snap.info.status === "offline" ? <p className="-mt-1 px-1 text-[13px] font-extrabold text-bad">The relays aren't answering. Trying again…</p> : null}
      <DragDropProvider
        onDragEnd={({ canceled, operation: { source } }) => {
          if (!canceled && isSortable(source) && source.index !== source.initialIndex) getRace().moveBoard(source.initialIndex, source.index);
        }}
      >
        {several && layout === "side" ? (
          <div className="boards">
            {boards.map((b, i) => (
              <BoardCard key={b.id} index={i} view={b} {...shared} />
            ))}
          </div>
        ) : (
          boards.map((b, i) => <WideBoard key={b.id} index={i} view={b} several={several} {...shared} />)
        )}
      </DragDropProvider>
      {boards.length < MAX_BOARDS ? (
        <button
          type="button"
          onClick={() => getRace().addBoard()}
          className="flex h-14 items-center justify-center gap-2 rounded-[20px] border-[1.5px] border-dashed border-border font-extrabold text-muted-foreground transition-colors hover:border-faint hover:text-foreground"
        >
          <Plus className="size-4" strokeWidth={2.6} />
          Add a board
        </button>
      ) : null}
      <p className="px-1 text-[12.5px] font-bold text-faint">
        Behind: what each trails the player above by, in XP (in levels on a Total level board). XP/h: what each gained in the last{" "}
        {selection.windowMin} minutes while this page was open (* while it has been open less than that). Totals count every skill but Hexite
        Gathering, as bitjita's leaderboard does.
      </p>
      <Foot />
    </main>
  );
}
