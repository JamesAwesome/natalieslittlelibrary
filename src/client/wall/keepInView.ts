import { useEffect, useLayoutEffect, useRef } from "react";
import { anchorTop } from "./memory";
import type { WallFilter } from "./model";

/** The first cover on screen below the pinned row, where it sat, and the scroll it was measured at. */
type Seen = { filter: WallFilter; scrollY: number; copyId: string; top: number };

// Chrome, Firefox and Safari from 27 keep what's on screen still themselves; a correction on top of theirs moves it.
const browserAnchors = () => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");

const tiles = () => document.querySelectorAll<HTMLElement>(".wall-tile[data-copy-id]");

function measure(filter: WallFilter): Seen | null {
  // Above the anchor (at the top, say), whatever is new above the chips is news: it may push the covers down.
  const anchor = anchorTop();
  if (anchor === null || window.scrollY <= anchor) return null;
  // The pinned row covers the top of the screen; a cover wholly under it isn't one the person sees.
  const floor = document.querySelector(".wall-chips")?.getBoundingClientRect().bottom ?? 0;
  for (const el of tiles()) {
    const r = el.getBoundingClientRect();
    if (r.bottom > floor) return { filter, scrollY: window.scrollY, copyId: el.dataset.copyId!, top: r.top };
  }
  return null;
}

/**
 * Where the browser doesn't anchor scrolling, a refresh that lands new covers (or a taller block) above the screen
 * would push the ones in view down. This keeps the first cover in view where it was. A filter change never scrolls
 * (the find box and the chips have their own rules), nor does a commit after a scroll whose event hasn't arrived.
 */
export function useKeepInView(filter: WallFilter, loading: boolean): void {
  const seen = useRef<Seen | null>(null);
  const latest = useRef(filter);
  latest.current = filter;

  // After every commit: hold the cover measured last where it was, then measure again from there.
  useLayoutEffect(() => {
    if (loading || browserAnchors()) {
      seen.current = null;
      return;
    }
    const last = seen.current;
    if (last && last.filter === filter && window.scrollY === last.scrollY) {
      const el = [...tiles()].find((t) => t.dataset.copyId === last.copyId);
      const moved = el ? el.getBoundingClientRect().top - last.top : 0;
      if (moved !== 0) window.scrollBy(0, moved);
    }
    seen.current = measure(filter);
  });

  useEffect(() => {
    if (loading || browserAnchors()) return;
    const onScroll = () => {
      seen.current = measure(latest.current);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [loading]);
}
