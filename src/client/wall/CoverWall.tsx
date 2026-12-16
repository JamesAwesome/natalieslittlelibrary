import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import type { CollectionRef, ShelfItem } from "../../shared/types";
import { Cover, holderLabel, Name, personLabel } from "../screens/BookCard";
import { AlphaRail } from "./AlphaRail";
import { ChipMenu, MenuRadio } from "./ChipMenu";
import { useKeepInView } from "./keepInView";
import { anchorTop, WALL_ANCHOR } from "./memory";
import { ALL, applyFilter, countLine, groupWall, letterId, railLetters, showRail, type Status, type WallFilter, type WallSort } from "./model";

export type WallKind = "mine" | "friend" | "holding" | "loaned" | "my-collection" | "friend-collection";

type Props = {
  kind: WallKind;
  /** The h1. It is often a name (a collection's, a friend's), so it sits in bdi. */
  title: string;
  /** Lets the screen move focus to the h1 (after a rename, say); the h1 then takes tabIndex -1. */
  headingRef?: Ref<HTMLHeadingElement>;
  items: ShelfItem[];
  collections?: CollectionRef[];
  /** Alerts and the requests bar, between the count line and the chips. */
  top?: ReactNode;
  /** The screen gives its own counts (Loans' summary), so the wall's count line is left out. */
  noCount?: boolean;
  /** Some shelves failed to load, so the count would be wrong. */
  incomplete?: boolean;
  onNewCollection?: () => void;
  /** The Collection ▾ button, so the screen can hand focus back to it (closing the form New collection… opened). */
  menuButtonRef?: RefObject<HTMLButtonElement | null>;
  filter: WallFilter;
  onFilter(f: WallFilter): void;
  empty: ReactNode;
  loading?: boolean;
};

const STATUS: Record<"mine" | "friend", [Status, string][]> = {
  mine: [["all", "All"], ["home", "At home"], ["out", "Lent out"], ["unlabelled", "No label"]],
  friend: [["all", "All"], ["home", "At home"]],
};

// Only the walls with chips sort; the rest keep title order. A friend's wall has no Recently added: dates are only
// ever sent for your own copies.
const SORTS: Record<"mine" | "friend", [WallSort, string][]> = {
  mine: [["title", "Title"], ["author", "Author"], ["added", "Recently added"]],
  friend: [["title", "Title"], ["author", "Author"]],
};

/** The order a wall is drawn in: the filter's, when this kind of wall offers it, else title. */
function sortOf(kind: WallKind, filter: WallFilter): WallSort {
  const offered = kind === "mine" || kind === "friend" ? SORTS[kind] : [];
  return offered.some(([s]) => s === filter.sort) ? filter.sort! : "title";
}

// Picking deep in the wall would leave you looking at the gap where covers were: bring the row's top back to where
// the covers start. Only from a handler, so it never fights the place a wall restores to on arrival.
function backToCovers() {
  const top = anchorTop();
  if (top !== null && window.scrollY > top) window.scrollTo({ top, behavior: "instant" });
}

// The one short line under a cover, when it applies. Names go through personLabel and holderLabel.
function note(kind: WallKind, it: ShelfItem): ReactNode {
  if (kind === "holding") return it.owner ? <>From <Name>{personLabel(it.owner)}</Name></> : "No owner";
  if (it.home) return null;
  if ((kind === "mine" || kind === "my-collection" || kind === "loaned") && it.holder) return <>With <Name>{holderLabel(it.holder)}</Name></>;
  return "Out";
}

export function CoverWall(props: Props) {
  const { kind, title, items, filter, onFilter, loading } = props;
  const owner = kind === "mine" || kind === "my-collection";
  const chips = kind === "mine" || kind === "friend";
  const shown = applyFilter(items, filter);
  const sort = sortOf(kind, filter);
  const groups = groupWall(shown, sort);
  // Year headings have no letters to jump to.
  const rail = !loading && items.length > 0 && sort !== "added" && showRail(shown.length, groups.length);
  // The rail's room on the right follows the whole wall, not the filter or the sort, so a tap that hides or shows the
  // rail never slides the chips row and the grid sideways: there is room whenever either letter order would draw it.
  // (What the filter shows is a subset of the wall, so the rail never shows without its room.)
  const letterGroups = useMemo(
    () => (chips ? (["title", "author"] as WallSort[]) : (["title"] as WallSort[])).map((s) => groupWall(items, s).length),
    [items, chips],
  );
  const railRoom = !loading && letterGroups.some((n) => showRail(items.length, n));
  // Your own wall always has its chips, so Collection ▾ (New collection…, Manage) is there even with no books.
  const chipsShown = chips && !loading && (items.length > 0 || kind === "mine");
  // The find box rides in the chips row, under the chips on a phone; with no books there is nothing to find.
  const find = chipsShown && items.length > 0;
  // While loading, items is empty whatever the wall will hold, so the skeleton reserves from the kind alone: the
  // pinned row (with its find box) on the walls that have chips, and the rail's room on Mine, which has the rail
  // with any real library. The rest are short and can't know yet.
  const reserve = !!loading;
  useKeepInView(filter, !!loading);
  const pick = (letter: string) => document.getElementById(letterId(letter))?.scrollIntoView({ block: "start", behavior: "instant" });

  return (
    <div className="wall" data-kind={kind} data-chips={chipsShown || (reserve && chips) ? "" : undefined} data-find={find || (reserve && chips) ? "" : undefined}
      data-rail={railRoom || (reserve && kind === "mine") ? "" : undefined}>
      <h1 ref={props.headingRef} tabIndex={props.headingRef ? -1 : undefined}><Name>{title}</Name></h1>
      {/* While loading: the real boxes, empty, so the first cover lands where it will stay. */}
      {loading && !props.noCount && <p className="wall-count" aria-hidden="true">{"\u00a0"}</p>}
      {!props.noCount && !props.incomplete && !loading && items.length > 0 && <p className="wall-count">{countLine(shown, owner)}</p>}
      {props.top && <div className="wall-top">{props.top}</div>}
      {/* Where the chips row (or the grid) starts in the page: the place a wall restores to is measured from here,
          so what sits above it (an open list, a form) can differ between visits. Not sticky, so never moves. */}
      {!loading && <div {...{ [WALL_ANCHOR]: "" }} />}
      {loading ? (
        <>
          {chips && <div className="wall-chips" aria-hidden="true" />}
          <section className="wall-group" aria-hidden="true">
            <div className="wall-letter">{"\u00a0"}</div>
            <div className="wall-grid wall-skeleton">
              {Array.from({ length: 9 }, (_, i) => <div key={i} className="wall-skeleton-tile" />)}
            </div>
          </section>
        </>
      ) : items.length === 0 && !chipsShown ? <div className="wall-empty">{props.empty}</div> : (
        <>
          {chipsShown && (
            <div className="wall-chips">
              <StatusChips kind={kind as "mine" | "friend"} filter={filter} onFilter={onFilter} />
              <CollectionMenu {...props} />
              {/* Sort and the find box share the second line on an upright phone; wider, they end the chips' line. */}
              {find && (
                <div className="wall-tools">
                  <SortMenu kind={kind as "mine" | "friend"} sort={sort} filter={filter} onFilter={onFilter} />
                  <FindBox filter={filter} onFilter={onFilter} found={shown.length} />
                </div>
              )}
            </div>
          )}
          {items.length === 0 ? <div className="wall-empty">{props.empty}</div> : groups.length === 0 ? (
            <div className="wall-none">
              <p>No books match.</p>
              {/* Clears what narrows the wall, not the order it is in. */}
              <button type="button" onClick={() => onFilter({ ...ALL, sort: filter.sort })}>Show all</button>
            </div>
          ) : groups.map((g) => (
            <section key={g.id} className="wall-group">
              <h2 id={g.id} className="wall-letter">{g.heading}</h2>
              <ul className="wall-grid">
                {g.items.map((it) => <Tile key={it.copyId} kind={kind} item={it} />)}
              </ul>
            </section>
          ))}
          {rail && <AlphaRail present={railLetters(groups)} onPick={pick} onTop={() => window.scrollTo({ top: 0, behavior: "instant" })} />}
        </>
      )}
    </div>
  );
}

// Status toggles in a strip that scrolls sideways. The trailing edge fades while more chips lie past it, and the
// pressed chip is scrolled into the strip (never the page) whenever the filter or the strip's width changes.
function StatusChips({ kind, filter, onFilter }: { kind: "mine" | "friend"; filter: WallFilter; onFilter(f: WallFilter): void }) {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const measure = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    const reveal = () => {
      const chip = el.querySelector('[aria-pressed="true"]');
      if (!chip) return;
      const s = el.getBoundingClientRect();
      const c = chip.getBoundingClientRect();
      // The least scroll that brings the chip clear of the trailing fade (1.5rem in wall.css); none if it fits,
      // so a strip that once had to scroll (fonts loading, a long collection name) settles back to its start.
      const fade = 24;
      const end = c.right - s.left + el.scrollLeft;
      el.scrollLeft = Math.max(0, end - (s.right - s.left - fade));
      measure();
    };
    reveal();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", measure); ro?.disconnect(); };
  }, [filter.status, filter.collectionId]);

  return (
    <div className="wall-status" ref={strip} data-more={more ? "" : undefined}>
      {STATUS[kind].map(([status, label]) => (
        <button key={status} type="button" className="chip" aria-pressed={filter.status === status}
          onClick={() => onFilter({ ...filter, status })}>
          <span className="chip-pill">{label}</span>
        </button>
      ))}
    </div>
  );
}

// Narrows the wall as you type, on top of the chips. It lives in the chips row, so it stays mounted (and keeps
// focus) whatever it matches, "No books match." included.
function FindBox({ filter, onFilter, found }: { filter: WallFilter; onFilter(f: WallFilter): void; found: number }) {
  const input = useRef<HTMLInputElement>(null);
  const q = filter.q ?? "";
  const set = (next: string) => {
    onFilter({ ...filter, q: next });
    backToCovers();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && q !== "") { e.preventDefault(); set(""); }
    // Enter has nothing to submit: it just puts the phone's keyboard away, so the matches show.
    // Not the Enter that commits a word mid-composition (Japanese, Chinese input), which isn't a request to finish.
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); input.current?.blur(); }
  };
  return (
    <div className="wall-find">
      <svg className="wall-find-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
      <input ref={input} type="search" aria-label="Find a book" placeholder="Title or author" value={q}
        autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
        onChange={(e) => set(e.target.value)} onKeyDown={onKeyDown} />
      {q !== "" && (
        <button type="button" className="wall-find-clear" aria-label="Clear" onClick={() => { set(""); input.current?.focus({ preventScroll: true }); }}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
        </button>
      )}
      {/* The count line scrolls away with the h1; this says how many match, to a screen reader, while typing. */}
      <span className="visually-hidden" role="status">{q.trim() === "" ? "" : found === 1 ? "1 book" : `${found} books`}</span>
    </div>
  );
}

function Tile({ kind, item }: { kind: WallKind; item: ShelfItem }) {
  const id = useId();
  const { title, authors, coverUrl } = item.book;
  const n = note(kind, item);
  return (
    <li className="wall-tile" data-copy-id={item.copyId}>
      <a className="wall-link" href={`/copies/${encodeURIComponent(item.copyId)}`} aria-describedby={n ? id : undefined}>
        <span className="visually-hidden">{[title, ...authors].join(", ")}</span>
        <Cover url={coverUrl} title={title} authors={authors} size="wall" />
      </a>
      {n && <p id={id} className="wall-note">{n}</p>}
    </li>
  );
}

function CollectionMenu({ kind, collections = [], filter, onFilter, onNewCollection, menuButtonRef }: Props) {
  const picked = collections.find((c) => c.id === filter.collectionId) ?? null;
  const chip = picked ? (
    <span className="chip-label"><span className="visually-hidden">Collection:</span> <Name>{picked.name}</Name></span>
  ) : (
    <>
      {/* A stack of layers; wall.css shows it in place of the word on a narrow phone. */}
      <svg className="chip-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6l6-3 6 3-6 3zM2 10l6 3 6-3" /></svg>
      <span className="chip-label chip-word">Collection</span>
    </>
  );
  return (
    <ChipMenu className="wall-collection" label="Collection" active={picked !== null} chip={chip} buttonRef={menuButtonRef}>
      {(close) => {
        const radio = (id: string | null, label: ReactNode) => (
          <MenuRadio key={id ?? ""} checked={filter.collectionId === id} onPick={() => { onFilter({ ...filter, collectionId: id }); close(true); }}>
            {label}
          </MenuRadio>
        );
        return (
          <>
            {radio(null, "All collections")}
            {collections.map((c) => radio(c.id, <Name>{c.name}</Name>))}
            {kind === "mine" && picked && (
              <a role="menuitem" tabIndex={-1} className="wall-menu-item" href={`/collections/${encodeURIComponent(picked.id)}`}>
                <span className="wall-menu-label">Manage <Name>{picked.name}</Name></span>
              </a>
            )}
            {kind === "mine" && (
              <button type="button" role="menuitem" tabIndex={-1} className="wall-menu-item"
                onClick={() => { close(true); onNewCollection?.(); }}>
                <span className="wall-menu-label">New collection…</span>
              </button>
            )}
          </>
        );
      }}
    </ChipMenu>
  );
}

// The button reads "Sort" for the title order and names any other ("Sort: Author"). Where the row is tight (wall.css)
// only the order's name shows, or the icon; the words stay as the button's name.
function SortMenu({ kind, sort, filter, onFilter }: { kind: "mine" | "friend"; sort: WallSort; filter: WallFilter; onFilter(f: WallFilter): void }) {
  const name = SORTS[kind].find(([s]) => s === sort)?.[1];
  const chip = (
    <>
      {/* Arrows up and down; wall.css shows it in place of the words where your wall's row is tightest. */}
      <svg className="chip-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" /></svg>
      <span className="chip-label">{sort === "title" ? "Sort" : <><span className="chip-prefix">Sort:</span> {name}</>}</span>
    </>
  );
  return (
    <ChipMenu className="wall-sort" label="Sort" active={sort !== "title"} chip={chip}>
      {(close) => SORTS[kind].map(([s, label]) => (
        <MenuRadio key={s} checked={sort === s} onPick={() => {
          // The order already in force: nothing to redraw, so nothing to scroll back to.
          if (s === sort) { close(true); return; }
          onFilter({ ...filter, sort: s });
          backToCovers();
          close(true);
        }}>
          {label}
        </MenuRadio>
      ))}
    </ChipMenu>
  );
}
