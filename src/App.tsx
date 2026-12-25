import { Activity, lazy, Suspense, useEffect, useState } from "react";
import { Busy } from "#components/Busy.tsx";
import { Header } from "#components/Header.tsx";
import { TooltipProvider } from "#components/ui/tooltip.tsx";
import { useWatched } from "#lib/watched.ts";
import { page, type Page } from "#page.ts";
import { TITLES } from "#titles.ts";

/** Each is loaded, and asks the relays for anything, only once it is first looked at, and then keeps running. */
const PAGES: Record<Page, ReturnType<typeof lazy>> = {
  map: lazy(() => import("#components/map/MapPage.tsx")),
  race: lazy(() => import("#components/race/RacePage.tsx")),
  about: lazy(() => import("#components/AboutPage.tsx")),
};

export function App() {
  const now = useWatched(page);
  const [opened, setOpened] = useState<Page[]>([now]);
  if (!opened.includes(now)) setOpened([...opened, now]);
  useEffect(() => {
    document.title = TITLES[now].title;
  }, [now]);
  return (
    <TooltipProvider>
      <div className={now === "map" ? "flex h-dvh flex-col" : undefined}>
        <Header />
        {opened.map((p) => {
          const Content = PAGES[p];
          return (
            <Activity key={p} mode={p === now ? "visible" : "hidden"}>
              <Suspense
                fallback={
                  <div className="grid min-h-60 flex-1 place-items-center text-primary">
                    <Busy label="Loading" />
                  </div>
                }
              >
                <Content />
              </Suspense>
            </Activity>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
