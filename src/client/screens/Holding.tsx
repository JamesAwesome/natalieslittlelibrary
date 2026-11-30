import { useState } from "react";
import type { Holder, Member, Person, ShelfItem } from "../../shared/types";
import { getHolding } from "../api";
import { CoverWall } from "../wall/CoverWall";
import { useWallPlace, wallKey } from "../wall/memory";
import { APP_NAME } from "../shell";
import { loadWall } from "./Mine";
import { SignIn } from "./SignIn";
import { SomeFailed, Trouble } from "./Trouble";
import { useLoaded, type Loaded } from "./useLoaded";

type Side = "holding" | "loaned";

// The Loans tab: the books you have from other people (Holding) and your own that are out (Loaned). Two summary tiles
// head it and pick which wall shows. The side lives in the address (?loaned), so back and reload keep it.
const sideOf = (): Side => (new URLSearchParams(location.search).has("loaned") ? "loaned" : "holding");

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const holderKey = (h: Holder | null) => (h === null ? "-" : h.kind === "member" ? `m:${h.person.id}` : `p:${h.id}`);
const distinct = <T,>(items: T[], key: (t: T) => string | null) => new Set(items.map(key).filter((k) => k !== null)).size;
const ownerKey = (p: Person | null) => p?.id ?? null; // a copy its owner let go of has no one to be from

type Summary = { n: string; line: string } | { n: null; line: string } | null;

function summarise<T>(state: Loaded<T>, items: ShelfItem[] | null, side: Side, partial = false): Summary {
  if (state.status === "loading") return null;
  if (items === null) return { n: null, line: "couldn’t load" };
  // With a shelf missing the count would be short, so none is given (as Books leaves out its count line).
  if (partial) return { n: null, line: "some couldn’t load" };
  if (items.length === 0) return { n: "0 books", line: side === "holding" ? "nothing right now" : "all at home" };
  const people = side === "holding" ? distinct(items, (i) => ownerKey(i.owner)) : distinct(items, (i) => holderKey(i.holder));
  const line = people === 0 ? "no owner" : `${side === "holding" ? "from" : "with"} ${plural(people, "person", "people")}`;
  return { n: plural(items.length, "book", "books"), line };
}

export function Holding({ member, returnTo }: { member: Member | null; returnTo: string }) {
  const holding = useLoaded(async () => (await getHolding()).items, member !== null,
    member && { key: "read:holding", member: member.id });
  // Your own wall, read and remembered exactly as Books reads it, so a visit to either draws the other at once.
  const mine = useLoaded(loadWall, member !== null,
    member && { key: "read:mine:wall", member: member.id, keep: (w) => w.failed === 0 });
  const [side, setSide] = useState<Side>(sideOf);

  const held = holding.state.status === "ok" ? holding.state.data : null;
  const out = mine.state.status === "ok" ? mine.state.data.items.filter((i) => !i.home) : null;
  const shown = side === "holding" ? holding : mine;
  const ready = shown.state.status === "ok";
  // Each side keeps its own place, so leaving Loaned and coming back to Holding never lands at Loaned's scroll.
  const [filter, setFilter] = useWallPlace(side === "loaned" ? `${wallKey(member)}?loaned` : wallKey(member), ready, []);

  if (member === null || holding.state.status === "lost" || mine.state.status === "lost") {
    return (
      <div className="shelf-page">
        <h1>{APP_NAME}</h1>
        <SignIn returnTo={returnTo} />
      </div>
    );
  }

  function pick(next: Side) {
    if (next === side) return;
    setSide(next);
    try {
      history.replaceState(history.state, "", next === "loaned" ? "/holding?loaned" : "/holding");
    } catch {
      // The side still switches; only the address misses it.
    }
  }

  const partial = mine.state.status === "ok" && mine.state.data.failed > 0;
  const failed = shown.state.status === "failed" || shown.state.status === "gone";
  const someFailed = side === "loaned" && partial;
  const tiles = (
    <div className="loan-tiles" role="group" aria-label="Show">
      <Tile label="Holding" summary={summarise(holding.state, held, "holding")} pressed={side === "holding"} onPick={() => pick("holding")} />
      <Tile label="Loaned" summary={summarise(mine.state, out, "loaned", partial)} pressed={side === "loaned"} onPick={() => pick("loaned")} />
    </div>
  );

  return (
    <CoverWall
      kind={side}
      title="Loans"
      noCount
      loading={!ready && !failed}
      items={side === "holding" ? (held ?? []) : (out ?? [])}
      top={<>{tiles}{someFailed && <SomeFailed onRetry={mine.retry} />}</>}
      filter={filter}
      onFilter={setFilter}
      empty={failed ? <Trouble onRetry={shown.retry} />
        : someFailed ? null
        : <p>{side === "holding" ? "You aren’t holding anyone’s books." : "None of your books are out."}</p>}
    />
  );
}

// A summary that is also the switch: the side's name, its count and who it's with. Pressed shows the wall below.
function Tile({ label, summary, pressed, onPick }: { label: string; summary: Summary; pressed: boolean; onPick: () => void }) {
  return (
    <button type="button" className="loan-tile" aria-pressed={pressed} onClick={onPick}>
      <span className="loan-tile-label">{label}</span>{" "}
      {summary === null ? (
        <span className="loan-tile-wait" aria-hidden="true"><span className="loan-tile-n">{"\u00a0"}</span>{" "}<span className="loan-tile-line">{"\u00a0"}</span></span>
      ) : (
        <>
          {summary.n !== null && <><span className="loan-tile-n">{summary.n}</span>{" "}</>}
          <span className="loan-tile-line">{summary.line}</span>
        </>
      )}
    </button>
  );
}
