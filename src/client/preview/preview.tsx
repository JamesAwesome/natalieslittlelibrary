// Development only: screens and parts rendered from fixtures, with no API.
// Open /src/client/preview/preview.html?view=<name>. Not linked from the app and not in the production build.
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Book, Cover, Name, type CoverSize } from "../screens/BookCard";
import { BookBack, BookHead, Copy, PublicBook } from "../screens/CopyPage";
import { LendBox } from "../screens/LendBox";
import { MeTools } from "../screens/Me";
import { MeStats } from "../screens/MeStats";
import { Holding } from "../screens/Holding";
import { FriendRows, OffAppRows } from "../screens/Members";
import { TabBar } from "../TabBar";
import "../styles/index.css";
import { CoverWall, type WallKind } from "../wall/CoverWall";
import { useWallPlace, wallKey } from "../wall/memory";
import { ALL, type Status, type WallFilter, type WallSort } from "../wall/model";
import { useLoaded } from "../screens/useLoaded";
import type { CopyView, PersonSummary, ShelfItem } from "../../shared/types";
import { tabRoot, type Tab } from "../shell";
import {
  BOOK_COLLECTIONS, BOOK_FRIEND, BOOK_GOOGLE, BOOK_GOOGLE_SHORT, BOOK_LONG, BOOK_OWNER, BOOK_OWNERLESS, BOOK_VIEWER, FAILED, FAILED_LONG, LOADED, LONG_TITLE,
  ME_EMPTY, ME_FEW, ME_FULL, NO_COVER, NO_COVER_LONG,
  WALL, WALL_COLLECTIONS, type FixtureBook,
} from "./fixtures";

const SIZES: CoverSize[] = ["wall", "row", "card", "hero"];
const STATES: [string, FixtureBook][] = [
  ["loaded", LOADED[0]],
  ["loaded", LOADED[1]],
  ["no cover", NO_COVER],
  ["no cover, 90-character title", NO_COVER_LONG],
  ["failed", FAILED],
  ["failed, 90-character title", FAILED_LONG],
];

function Covers() {
  return (
    <main className="preview">
      <h1>Covers</h1>
      {SIZES.map((size) => (
        <section key={size}>
          <h2>{size}</h2>
          <div className={`preview-grid preview-${size}`}>
            {STATES.map(([label, b], i) => (
              <figure key={i}>
                <Cover url={b.coverUrl} title={b.title} authors={b.authors} size={size} />
                <figcaption>{label}</figcaption>
              </figure>
            ))}
            {size === "hero" && LOADED.slice(2).map((b) => (
              <figure key={b.title}>
                <Cover url={b.coverUrl} title={b.title} authors={b.authors} size={size} />
                <figcaption>loaded</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
      <section>
        <h2>Pair’s book card</h2>
        <Book title={LONG_TITLE} authors={NO_COVER_LONG.authors} coverUrl={null} />
        <Book title={LOADED[3].title} authors={LOADED[3].authors} coverUrl={LOADED[3].coverUrl} />
      </section>
    </main>
  );
}

function TabBarView() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  return (
    <>
      <main className="preview">
        <h1>Tab bar</h1>
        {Array.from({ length: 30 }, (_, i) => <p key={i}>Filler line {i + 1}, so the bar sits over content.</p>)}
      </main>
      <TabBar active="holding" />
    </>
  );
}

// &kind=friend|holding|… picks another wall, &loading shows the skeleton, &empty shows an empty wall,
// &status=out|home|unlabelled, &collection=<id>, &q=<words> and &sort=author|added start with that filter.
// &open=sort opens Sort ▾ once the wall is drawn.
// &loadfor=<ms> shows the skeleton for that long, then the wall (&loading alone shows it forever).
// &owned, on a collection kind, gives the wall the top line Shelf gives it: a hidden line while loading, then "Owned by Ann".
// &remember loads it instead as a screen does: drawn from the read memory, refreshed 600ms later, its place kept.
function WallView() {
  return new URLSearchParams(location.search).has("remember") ? <RememberedWall /> : <FixtureWall />;
}

// With &grow the refresh answers with twelve more covers, titled "Aa…", which sort above anything scrolled into view.
const GROWN: ShelfItem[] = WALL.slice(0, 12).map((it, i) => ({ ...it, copyId: `g${i + 1}`, book: { ...it.book, title: `Aa ${i + 1}` } }));
const loadWall = () => new Promise<ShelfItem[]>((resolve) => {
  setTimeout(() => resolve(new URLSearchParams(location.search).has("grow") ? [...GROWN, ...WALL] : WALL), 600);
});

function RememberedWall() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  const { state } = useLoaded(loadWall, true, { key: "read:preview:wall", member: "preview" });
  const ready = state.status === "ok";
  const [filter, setFilter] = useWallPlace(wallKey({ id: "preview" }), ready, WALL_COLLECTIONS.map((c) => c.id));
  return (
    <>
      <main>
        <CoverWall
          kind="mine" title="My books" items={ready ? state.data : []} collections={WALL_COLLECTIONS} filter={filter} onFilter={setFilter}
          onNewCollection={() => {}} loading={!ready} empty={<p>You haven’t added any books yet.</p>}
        />
      </main>
      <TabBar active="books" />
    </>
  );
}

function FixtureWall() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  const params = new URLSearchParams(location.search);
  const kind = (params.get("kind") ?? "mine") as WallKind;
  const [filter, setFilter] = useState<WallFilter>({
    status: (params.get("status") as Status | null) ?? ALL.status, collectionId: params.get("collection") ?? ALL.collectionId,
    q: params.get("q") ?? undefined, sort: (params.get("sort") as WallSort | null) ?? undefined,
  });
  useEffect(() => {
    if (params.get("open") !== "sort") return;
    const timer = setInterval(() => {
      const button = document.querySelector<HTMLButtonElement>(".wall-sort > .chip");
      if (!button) return;
      clearInterval(timer);
      button.click();
    }, 50);
    return () => clearInterval(timer);
  }, []);
  const loadFor = Number(params.get("loadfor"));
  const [waiting, setWaiting] = useState(loadFor > 0);
  useEffect(() => {
    if (!(loadFor > 0)) return;
    const timer = setTimeout(() => setWaiting(false), loadFor);
    return () => clearTimeout(timer);
  }, [loadFor]);
  // Screens pass no items and no collections while loading, so the preview does too.
  const loading = params.has("loading") || waiting;
  return (
    <>
      <main>
        <CoverWall
          kind={kind} title={kind === "holding" ? "Loans" : kind === "mine" ? "My books" : "Ann"}
          items={params.has("empty") || loading ? [] : WALL} collections={loading ? [] : WALL_COLLECTIONS} filter={filter} onFilter={setFilter}
          onNewCollection={() => {}} loading={loading}
          top={params.has("owned") && kind.endsWith("collection") ? (loading ? <p aria-hidden="true">{"\u00a0"}</p> : <p>Owned by <Name>Ann</Name></p>) : undefined}
          empty={<p>You haven’t added any books yet.</p>}
        />
      </main>
      <TabBar active="books" />
    </>
  );
}

// People off the app: two holding books, one holding none, a long name and a right-to-left one.
const OFF_APP = [
  { id: "p1", name: "Sarah", linked: null, holding: [{}, {}] },
  { id: "p2", name: "Grandad", linked: null, holding: [] },
  { id: "p3", name: "سارة", linked: null, holding: [{}] },
  { id: "p4", name: "Aunt Bea from the allotment on Wolfeschlegelsteinhausenbergerdorff Lane", linked: null, holding: [{}, {}, {}] },
] as unknown as PersonSummary[];

function FriendsView() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  const people = [
    { id: "2", name: "Ann", pictureUrl: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#2a7f8f"/><circle cx="20" cy="16" r="7" fill="#f4d58d"/><rect x="8" y="26" width="24" height="14" rx="7" fill="#f4d58d"/></svg>')}` },
    { id: "7", name: "Zed", pictureUrl: "data:image/png;base64,AAAA" },
    { id: "3", name: "Bob", pictureUrl: null },
    { id: "4", name: "W".repeat(60), pictureUrl: null },
    { id: "5", name: "Sam", pictureUrl: null, removed: true as const },
    { id: "6", name: "Émile", pictureUrl: null },
  ];
  return (
    <>
      <main><div className="shelf-page"><h1>Friends</h1>
        <section className="friend-group"><h2>On the app</h2><FriendRows people={people} counts={{ "2": 12, "3": 1, "4": 0, "5": 3 }} /></section>
        <section className="friend-group"><h2>Not on the app</h2><OffAppRows people={OFF_APP} /></section>
      </div></main>
      <TabBar active="friends" />
    </>
  );
}

// &v=owner|friend|public|ownerless|long|google|google-short shows one book page; with none, all of them one after another.
const BOOKS: Record<string, { copy: CopyView | null; viewer: string | null; tab: Tab | null; back: { href: string; label: string } | null }> = {
  owner: { copy: BOOK_OWNER, viewer: BOOK_VIEWER.natalie, tab: "books", back: tabRoot.books },
  friend: { copy: BOOK_FRIEND, viewer: BOOK_VIEWER.ann, tab: "friends", back: { href: "/members/1", label: "Natalie’s books" } },
  public: { copy: null, viewer: null, tab: null, back: null },
  ownerless: { copy: BOOK_OWNERLESS, viewer: BOOK_VIEWER.ann, tab: "friends", back: tabRoot.friends },
  long: { copy: BOOK_LONG, viewer: BOOK_VIEWER.ann, tab: "friends", back: { href: "/collections/k3", label: WALL_COLLECTIONS[2].name } },
  google: { copy: BOOK_GOOGLE, viewer: BOOK_VIEWER.ann, tab: "friends", back: { href: "/members/1", label: "Natalie’s books" } },
  "google-short": { copy: BOOK_GOOGLE_SHORT, viewer: BOOK_VIEWER.ann, tab: "friends", back: { href: "/members/1", label: "Natalie’s books" } },
};

function BookPage({ name }: { name: string }) {
  const { copy, viewer, back } = BOOKS[name];
  return (
    <div className="copy-page">
      {back && <BookBack {...back} />}
      {copy ? (
        <Copy
          copy={copy} viewerId={viewer} busy={false} choices={BOOK_COLLECTIONS} choicesFailed={false}
          onAction={() => {}} onMove={() => {}} onLend={() => {}} onGive={() => {}} onRelease={() => {}}
        />
      ) : <PublicBook book={LOADED[2]} returnTo="/b/abc" />}
    </div>
  );
}

function BookView() {
  const v = new URLSearchParams(location.search).get("v");
  const names = v !== null && v in BOOKS ? [v] : Object.keys(BOOKS);
  const tab = names.length === 1 ? BOOKS[names[0]].tab : "books";
  if (tab !== null) document.getElementById("root")?.classList.add("has-tab-bar");
  return (
    <>
      <main>
        {names.map((n, i) => (
          <section key={n} className="preview-book">
            {names.length > 1 && <p className="preview-caption">{i + 1}. {n}</p>}
            <BookPage name={n} />
          </section>
        ))}
      </main>
      {tab !== null && <TabBar active={tab} />}
    </>
  );
}

// The lend step of a book page, open, with the people and members loads stubbed (no API here).
// &typed=<text> types that text once the lists are in; &pick=<name> then taps (and scrolls to) the row of that name.
const LEND_MEMBERS = ["Natalie", "Sam", "Kim", "Wolfeschlegelsteinhausenbergerdorff"].map((name, i) => ({ id: String(i + 1), name, pictureUrl: null }));
// &many adds twelve more people, for a list longer than the screen.
const MORE = new URLSearchParams(location.search).has("many") ? ["Aunt Bea", "Bill", "Carol", "Dev", "Eve", "Finn", "Gus", "Hana", "Ivy", "Jo", "Ken", "Zora"] : [];
const LEND_PEOPLE = ["Sarah", "سارة", "Grandad", ...MORE].map((name, i) => ({ id: `p${i + 1}`, name, linked: null, holding: [] }));
const realFetch = window.fetch.bind(window);
function stubLendFetch() {
  window.fetch = (input, init) => {
    const path = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (path === "/api/members") return Promise.resolve(Response.json({ members: LEND_MEMBERS }));
    if (path === "/api/people") return Promise.resolve(Response.json({ people: LEND_PEOPLE }));
    return realFetch(input, init);
  };
}

function LendView() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  useState(stubLendFetch);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const typed = params.get("typed");
    const pick = params.get("pick");
    if (!typed && !pick) return;
    const timer = setInterval(() => {
      const box = document.querySelector<HTMLInputElement>(".lend-box input[type=text]");
      if (!box || !document.querySelector(".lend-box input[type=radio]")) return;
      clearInterval(timer);
      if (typed) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, typed);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (pick) setTimeout(() => {
        const row = [...document.querySelectorAll<HTMLInputElement>(".lend-box input[type=radio]")].find((r) => r.closest("label")?.textContent?.startsWith(pick));
        row?.scrollIntoView({ block: "center" });
        row?.click();
      }, 50);
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <main>
        <div className="copy-page">
          <BookBack {...tabRoot.books} />
          <BookHead book={BOOK_OWNER.book} />
          <div className="book-flow"><LendBox ownerId="1" holder={null} busy={false} onLend={() => {}} onCancel={() => {}} /></div>
        </div>
      </main>
      <TabBar active="books" />
    </>
  );
}

// Me as it is once the stats have landed: &v=empty shows a member with nothing yet, &v=few three years of books, else
// the full ledger. &chart=monthly opens the growth chart on Monthly.
function MeView() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  const v = new URLSearchParams(location.search).get("v");
  const stats = v === "empty" ? ME_EMPTY : v === "few" ? ME_FEW : ME_FULL;
  return (
    <>
      <main><div className="me-page"><h1>Me</h1><MeStats stats={stats} initialView={new URLSearchParams(location.search).get("chart") === "monthly" ? "monthly" : "yearly"} /><MeTools onLogout={() => {}} /></div></main>
      <TabBar active="me" />
    </>
  );
}

// The shared form controls in every state, as the tool screens use them.
function FormsView() {
  const focused = useRef<HTMLInputElement>(null);
  useEffect(() => focused.current?.focus(), []);
  return (
    <main className="preview pair-page labels-page import-page">
      <h1>Form controls</h1>
      <p><label htmlFor="f-default">Default</label><input id="f-default" type="text" defaultValue="The Secret Garden" /><span className="field-error" id="f-default-e" /></p>
      <p><label htmlFor="f-focus">Focused (focus-visible)</label><input id="f-focus" ref={focused} type="text" defaultValue="Frances Hodgson Burnett" /><span className="field-error" /></p>
      <p><label htmlFor="f-disabled">Disabled</label><input id="f-disabled" type="text" disabled defaultValue="Not now" /><span className="field-error" /></p>
      <p><label htmlFor="f-invalid">Invalid</label><input id="f-invalid" type="text" aria-invalid="true" aria-describedby="f-invalid-e" defaultValue="12345" /><span className="field-error" id="f-invalid-e">That isn’t a book ISBN.</span></p>
      <p><label htmlFor="f-select">Select</label><select id="f-select" defaultValue="b"><option value="a">Rectangle</option><option value="b">Round</option></select><span className="field-error" /></p>
      <p><label htmlFor="f-select-d">Select, disabled</label><select id="f-select-d" disabled><option>Letter</option></select><span className="field-error" /></p>
      <p><label htmlFor="f-select-i">Select, invalid</label><select id="f-select-i" aria-invalid="true" aria-describedby="f-select-ie"><option>Pick one</option></select><span className="field-error" id="f-select-ie">Choose a collection.</span></p>
      <fieldset>
        <legend>If the print lands off the sheet</legend>
        <p><label htmlFor="f-nudge">Nudge right/left</label><select id="f-nudge"><option>0 mm</option></select></p>
      </fieldset>
      <p className="toggle"><input id="f-check" type="checkbox" defaultChecked /><label htmlFor="f-check">Also print labels already on my books</label></p>
      <p className="toggle"><input id="f-check2" type="checkbox" /><label htmlFor="f-check2">Unchecked</label></p>
      <p className="toggle"><input id="f-check3" type="checkbox" disabled /><label htmlFor="f-check3">Disabled</label></p>
      <p><button type="button">Button</button><button type="button" disabled>Disabled</button></p>
      <p role="alert" className="refusal">Couldn’t make labels. Try again.</p>
      <p className="label-code">Label 4F7K2</p>
    </main>
  );
}


// The Loans tab with its reads stubbed: half the wall held from Ann and Sarah's family, a third of it lent out.
// &side=loaned opens on Loaned; &failmine fails the read of your own wall.
const L_ANN = { id: "2", name: "Ann", pictureUrl: null };
const L_ME = { id: "1", name: "Natalie", pictureUrl: null };
const PREVIEW_MEMBER = { ...L_ME, email: "n@example.com", isAdmin: true };
function LoansView() {
  document.getElementById("root")?.classList.add("has-tab-bar");
  useState(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("side") === "loaned") history.replaceState(null, "", `${location.pathname}?loaned&${params}`);
    const held = WALL.slice(0, 7).map((it, i) => ({ ...it, copyId: `h${i}`, home: false, owner: i % 2 ? L_ANN : { id: "5", name: "Sarah’s dad", pictureUrl: null } }));
    const mine = WALL.slice(7).map((it, i) => (i % 3 !== 0 ? { ...it, owner: L_ME, home: true, holder: null }
      : { ...it, owner: L_ME, home: false, holder: i % 2 ? { kind: "member" as const, person: L_ANN } : { kind: "person" as const, id: "p1", name: "Sarah" } }));
    window.fetch = (input) => {
      const path = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      if (path === "/api/holding") return Promise.resolve(Response.json({ items: held }));
      if (path === "/api/collections/mine") {
        return params.has("failmine") ? Promise.resolve(new Response("", { status: 500 }))
          : Promise.resolve(Response.json({ owner: L_ME, collections: BOOK_COLLECTIONS.slice(0, 1) }));
      }
      if (path.startsWith("/api/collections/")) return Promise.resolve(Response.json({ collection: BOOK_COLLECTIONS[0], owner: L_ME, items: mine }));
      return Promise.reject(new Error(path));
    };
  });
  return (
    <>
      <main><Holding member={PREVIEW_MEMBER} returnTo="/holding" /></main>
      <TabBar active="holding" />
    </>
  );
}

const VIEWS: Record<string, () => React.JSX.Element> = { book: BookView, friends: FriendsView, covers: Covers, tabbar: TabBarView, wall: WallView, forms: FormsView, me: MeView, lend: LendView, loans: LoansView };
const name = new URLSearchParams(location.search).get("view") ?? "";
const View = VIEWS[name];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <style>{`
      .preview { padding: var(--space-4); }
      .preview-grid { display: grid; gap: var(--space-4); align-items: start; }
      .preview-wall { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
      .preview-row, .preview-card, .preview-hero { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
      .preview figure { margin: 0; min-width: 0; }
      .preview-book + .preview-book { margin-top: var(--space-8); padding-top: var(--space-6); border-top: 4px solid var(--color-rule); }
      .preview-caption { font-size: var(--text-sm); color: var(--color-muted); margin: 0 0 var(--space-4); }
      .preview figcaption { font-size: var(--text-sm); color: var(--color-muted); margin-top: var(--space-1); overflow-wrap: anywhere; }
    `}</style>
    {View ? <View /> : <main className="preview"><p>Views: {Object.keys(VIEWS).join(", ")}. Add ?view=&lt;name&gt;.</p></main>}
  </StrictMode>,
);
