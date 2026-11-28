import { useLayoutEffect, useRef } from "react";
import { anchorTop } from "./memory";
import type { WallFilter } from "./model";

/** The first cover on screen below the pinned row: where it sat, how wide, and the scroll it was measured at. */
type Seen = { filter: WallFilter; scrollY: number; copyId: string; top: number; width: number };

// Chrome, Firefox and Safari from 27 keep what's on screen still themselves; a correction on top of theirs moves it.
// Asked once: the answer never changes for a page.
let anchors: boolean | undefined;
const browserAnchors = () =>
  (anchors ??= typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto"));

const tiles = () => document.querySelectorAll<HTMLElement>(".wall-tile[data-copy-id]");

function measure(filter: WallFilter): Seen | null {
  // Above the anchor (at the top, say), whatever is new above the chips is news: it may push the covers down.
  const anchor = anchorTop();
  if (anchor === null || window.scrollY <= anchor) return null;
  // The pinned row covers the top of the screen; a cover wholly under it isn't one the person sees.
  const floor = document.querySelector(".wall-chips")?.getBoundingClientRect().bottom ?? 0;
  for (const el of tiles()) {
    const r = el.getBoundingClientRect();
    if (r.bottom > floor) return { filter, scrollY: window.scrollY, copyId: el.dataset.copyId!, top: r.top, width: r.width };
  }
  return null;
}

/**
 * A refresh that lands new covers (or a taller block) above the screen would push the ones in view down. Where the
 * browser anchors scrolling it keeps them still itself, except when the covers change width (the rail's room coming
 * or going, which changes padding above them and turns its anchoring off); there, and where it never anchors, this
 * keeps the first cover in view where it was. A filter change never scrolls (the find box and the chips have their
 * own rules), nor does a commit after any scroll this hasn't measured: one whose event hasn't arrived, or the
 * browser's own adjustment.
 */
export function useKeepInView(filter: WallFilter, loading: boolean): void {
  const seen = useRef<Seen | null>(null);
  const latest = useRef(filter);
  latest.current = filter;

  // After every commit: hold the cover measured last where it was, then measure again from there.
  useLayoutEffect(() => {
    if (loading) {
      seen.current = null;
      return;
    }
    const last = seen.current;
    const el = last && last.filter === filter ? [...tiles()].find((t) => t.dataset.copyId === last.copyId) : undefined;
    if (last && el) {
      // Measured first: the layout this forces is where any browser applies its own anchoring, seen in scrollY next.
      const r = el.getBoundingClientRect();
      if (window.scrollY === last.scrollY && (!browserAnchors() || r.width !== last.width) && r.top !== last.top) {
        window.scrollBy(0, r.top - last.top);
      }
    }
    seen.current = measure(filter);
  });

  // A layout effect, so it listens before the screen restores the wall's place (in its own layout effect, after this
  // one); that scroll's event can fire before passive effects run.
  useLayoutEffect(() => {
    if (loading) return;
    const onScroll = () => {
      seen.current = measure(latest.current);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [loading]);
}
