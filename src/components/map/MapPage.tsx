import { WorldMap } from "./WorldMap.tsx";
import { PageLink } from "#components/PageLink.tsx";

/** With whose data it is. */
export default function MapPage() {
  return (
    <WorldMap
      corner={
        <>
          bitcraftsync · bitjita ·{" "}
          <PageLink to="about" className="underline underline-offset-2">
            About
          </PageLink>
        </>
      }
    />
  );
}
