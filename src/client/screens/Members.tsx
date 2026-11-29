import { useEffect, useId, useState } from "react";
import type { Member, Person, PersonSummary } from "../../shared/types";
import { ApiError, listMembers, listPeople, memberCollections } from "../api";
import { CoverWall } from "../wall/CoverWall";
import { loadShelves } from "../wall/load";
import { useWallPlace, wallKey } from "../wall/memory";
import { Avatar } from "./Avatar";
import { BackLink } from "./BackLink";
import { BookCount, Name, personLabel } from "./BookCard";
import { APP_NAME } from "../shell";
import { SignIn } from "./SignIn";
import { SomeFailed, Trouble } from "./Trouble";
import { useLoaded } from "./useLoaded";

const others = (people: Person[], selfId: string) => people.filter((p) => p.id !== selfId);

type Props = { member: Member | null; returnTo: string; id?: string };

// Keyed on the id so moving between members starts from nothing. The list and a friend's wall are separate
// components, so only the wall keeps a place (and takes over scroll restoration).
export function Members(props: Props) {
  return props.id === undefined
    ? <List member={props.member} returnTo={props.returnTo} />
    : <FriendWall key={props.id} id={props.id} member={props.member} returnTo={props.returnTo} />;
}

// Rows show at once; each count arrives on its own, and a read that fails leaves that row without one.
// People with no entry yet, or a failed read, are simply absent from the map.
export function FriendRows({ people, counts }: { people: Person[]; counts: Record<string, number> }) {
  return (
    <ul className="friend-list">
      {people.map((p) => <FriendRow key={p.id} person={p} count={counts[p.id]} />)}
    </ul>
  );
}

function FriendRow({ person, count }: { person: Person; count: number | undefined }) {
  const countId = useId();
  return (
    <li>
      <a className="friend-row" href={`/members/${encodeURIComponent(person.id)}`} aria-describedby={count === undefined ? undefined : countId}>
        <Avatar person={person} size={40} />
        <span className="friend-name">
          <span className="friend-name-text"><Name>{person.name}</Name></span>
          {person.removed && <>{" "}<span className="friend-name-note">(no longer a member)</span></>}
        </span>
        {count !== undefined && <span id={countId} aria-hidden="true"><BookCount n={count} /></span>}
      </a>
    </li>
  );
}

// People the viewer has lent to who aren't on the app: their own private names, so they open in People, not a wall.
// A linked one is the member it was linked to, already listed above. The count is the books they have now, as People
// lists them (nearly always the viewer's; a copy given away or released while out stays counted).
export function OffAppRows({ people }: { people: PersonSummary[] }) {
  return (
    <ul className="friend-list">
      {people.map((p) => <OffAppRow key={p.id} person={p} />)}
    </ul>
  );
}

function OffAppRow({ person }: { person: PersonSummary }) {
  const countId = useId();
  const n = person.holding.length;
  return (
    <li>
      <a className="friend-row" href={`/people#person-${encodeURIComponent(person.id)}`} aria-describedby={n === 0 ? undefined : countId}>
        <Avatar person={{ id: person.id, name: person.name, pictureUrl: null }} size={40} off />
        <span className="friend-name"><span className="friend-name-text"><Name>{person.name}</Name></span></span>
        {n > 0 && <span id={countId} aria-hidden="true"><span className="count">has {n} {n === 1 ? "book" : "books"}</span></span>}
      </a>
    </li>
  );
}

function List({ member, returnTo }: Omit<Props, "id">) {
  const { state, retry, lose } = useLoaded(async () => (await listMembers()).members, member !== null,
    member && { key: "read:members", member: member.id });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const people = state.status === "ok" && member !== null ? others(state.data, member.id) : null;
  const key = people?.map((p) => p.id).join("\n");
  // Read beside the members under People's own key, so a return visit draws both groups at once. The list waits for
  // this read to settle, so the group never arrives late and pushes the rows down; a failed read leaves it out.
  const off = useLoaded(async () => (await listPeople()).people, member !== null,
    member && { key: "read:people", member: member.id });
  const offApp = off.state.status === "ok" ? off.state.data.filter((p) => p.linked === null) : [];
  const lost = state.status === "lost" || off.state.status === "lost";

  useEffect(() => {
    if (people === null) return;
    let live = true;
    setCounts({});
    for (const p of people) {
      memberCollections(p.id).then(
        ({ collections }) => { if (live) setCounts((c) => ({ ...c, [p.id]: collections.reduce((n, k) => n + k.count, 0) })); },
        (e: unknown) => { if (live && e instanceof ApiError && e.status === 401) lose(); },
      );
    }
    return () => { live = false; };
    // Reads start when the set of people changes, not on every render.
  }, [key]);

  return (
    <div className="shelf-page">
      <h1>{member === null || lost ? APP_NAME : "Friends"}</h1>
      {member === null || lost ? (
        <SignIn returnTo={returnTo} />
      ) : state.status === "gone" ? (
        <><p>That member isn't here.</p><BackLink /></>
      ) : state.status === "failed" ? (
        <Trouble onRetry={retry} />
      ) : people && off.state.status !== "loading" ? (
        offApp.length === 0 ? (
          people.length === 0 ? <p>No one else is here yet.</p> : <FriendRows people={people} counts={counts} />
        ) : (
          <>
            <section className="friend-group">
              <h2>On the app</h2>
              {people.length === 0 ? <p>No one else is here yet.</p> : <FriendRows people={people} counts={counts} />}
            </section>
            <section className="friend-group">
              <h2>Not on the app</h2>
              <OffAppRows people={offApp} />
            </section>
          </>
        )
      ) : null}
    </div>
  );
}

function FriendWall({ id, member, returnTo }: Props & { id: string }) {
  const { state, retry } = useLoaded(async () => {
    const { owner, collections } = await memberCollections(id);
    return { owner, collections, ...(await loadShelves(collections)) };
  }, member !== null, member && { key: `read:member:${id}`, member: member.id, keep: (w) => w.failed === 0 });
  const ready = state.status === "ok";
  const [filter, setFilter] = useWallPlace(wallKey(member), ready, ready ? state.data.collections.map((c) => c.id) : []);
  // The friend's name once known, kept through a failed read and Try again, so the h1 never flickers back.
  const name = ready ? personLabel(state.data.owner) : null;
  const [known, setKnown] = useState<string | null>(null);
  if (name !== null && name !== known) setKnown(name);
  const title = name ?? known ?? "Friends";

  if (member === null || state.status === "lost") {
    return (
      <div className="shelf-page">
        <h1>{APP_NAME}</h1>
        <SignIn returnTo={returnTo} />
      </div>
    );
  }
  if (state.status === "gone" || state.status === "failed") {
    return (
      <div className="shelf-page">
        <h1><Name>{title}</Name></h1>
        {state.status === "gone" ? <><p>That member isn't here.</p><BackLink /></> : <Trouble onRetry={retry} />}
      </div>
    );
  }
  const wall = ready ? state.data : null;
  const failed = wall?.failed ?? 0;
  return (
    <CoverWall
      kind="friend"
      title={title}
      loading={!ready}
      items={wall?.items ?? []}
      collections={wall?.collections ?? []}
      incomplete={failed > 0}
      top={failed > 0 && <SomeFailed onRetry={retry} />}
      filter={filter}
      onFilter={setFilter}
      empty={failed > 0 ? null : <p>No books here yet.</p>}
    />
  );
}
