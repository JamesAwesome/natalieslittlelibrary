import type { BookInfo, Holder, Member, MyStats, Person } from "../../shared/types";
import { becameOwnerAt, loansOf, summarize, type ReplayEvent } from "./loans";
import { collectionOrder, HOLDING, inCollection, personOf } from "./shelves";

type OwnedRow = {
  id: string; added_at: number | null; created_at: number;
  isbn: string | null; title: string; authors: string; cover_url: string | null;
  out_now: number; labelled: number;
};
type CollectionRow = { id: string; name: string; is_default: number; n: number };
type EventRow = {
  id: number; copy_id: string; at: number; type: string; actor_id: string;
  subject_member_id: string | null; subject_person_id: string | null; linked_member_id: string | null;
  actor_name: string; actor_picture: string | null; actor_removed_at: number | null;
  subject_name: string | null; subject_picture: string | null; subject_removed_at: number | null;
  person_name: string | null;
  linked_name: string | null; linked_picture: string | null; linked_removed_at: number | null;
};

// Each statement binds the member's id and nothing else, so the reads stay far from D1's 100-parameter cap however much
// the member has. The four run in one batch, one transaction, so the numbers agree with each other.
const OWNED = `select c.id, c.added_at, c.created_at, b.isbn, b.title, b.authors, b.cover_url,
    c.owner_id is not c.holder_member_id as out_now,
    exists (select 1 from labels where copy_id = c.id) as labelled
  from copies c join books b on b.id = c.book_id
  where c.owner_id = ?`;
const COLLECTIONS = `select k.id, k.name, k.is_default, (select count(*) from copies c where ${inCollection("c", "k")}) as n
  from collections k where k.owner_id = ?`;
// Every event of every copy the member took part in: as actor, as subject, or through a placeholder now linked to them.
// Not only their own events: the owner at the time of a loan to them comes from the copy's whole history.
const EVENTS = `select e.id, e.copy_id, e.at, e.type, e.actor_id, e.subject_member_id, e.subject_person_id, sp.linked_member_id,
    m.name as actor_name, m.picture_url as actor_picture, m.removed_at as actor_removed_at,
    sm.name as subject_name, sm.picture_url as subject_picture, sm.removed_at as subject_removed_at,
    sp.name as person_name,
    lm.name as linked_name, lm.picture_url as linked_picture, lm.removed_at as linked_removed_at
  from events e
  join members m on m.id = e.actor_id
  left join members sm on sm.id = e.subject_member_id
  left join people sp on sp.id = e.subject_person_id
  left join members lm on lm.id = sp.linked_member_id
  where e.copy_id in (
    select r.copy_id from events r left join people rp on rp.id = r.subject_person_id
    where r.actor_id = ? or r.subject_member_id = ? or rp.linked_member_id = ?)`;

const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

export function createStats(db: D1Database, now: () => number) {
  async function stats(member: Member): Promise<MyStats> {
    const id = member.id;
    const [ownedResult, collectionsResult, holdingResult, eventsResult] = await db.batch([
      db.prepare(OWNED).bind(id),
      db.prepare(COLLECTIONS).bind(id),
      db.prepare(`select count(*) as n from copies c where ${HOLDING}`).bind(id, id),
      db.prepare(EVENTS).bind(id, id, id),
    ]);
    const owned = ownedResult.results as OwnedRow[];
    const rows = eventsResult.results as EventRow[];

    // Everyone the events name, so a loan's people can be shown without another read.
    const members = new Map<string, Person>();
    const placeholders = new Map<string, string>();
    for (const r of rows) {
      members.set(r.actor_id, personOf(r.actor_id, r.actor_name, r.actor_picture, r.actor_removed_at));
      if (r.subject_member_id !== null && r.subject_name !== null) {
        members.set(r.subject_member_id, personOf(r.subject_member_id, r.subject_name, r.subject_picture, r.subject_removed_at));
      }
      if (r.linked_member_id !== null && r.linked_name !== null) {
        members.set(r.linked_member_id, personOf(r.linked_member_id, r.linked_name, r.linked_picture, r.linked_removed_at));
      }
      if (r.subject_person_id !== null && r.person_name !== null) placeholders.set(r.subject_person_id, r.person_name);
    }
    const events: ReplayEvent[] = rows.map((r) => ({
      id: r.id, copyId: r.copy_id, at: r.at, type: r.type, actorId: r.actor_id,
      subjectMemberId: r.subject_member_id, subjectPersonId: r.subject_person_id, linkedMemberId: r.linked_member_id,
    }));

    const ownedNow = new Map(owned.map((c) => [c.id, c]));
    const summary = summarize(id, loansOf(events), new Set(ownedNow.keys()));

    // The date a copy joined the member's shelves: the latest event that made them its owner, else StoryGraph's Date
    // Added, else when it was paired. Never the `added` event's time, which for an import is the time of the import.
    const joined = becameOwnerAt(id, events);
    const perYear = new Map<number, number>();
    const perMonth = new Map<string, { year: number; month: number; count: number }>();
    for (const c of owned) {
      const at = joined.get(c.id) ?? c.added_at ?? c.created_at;
      const year = yearOf(at);
      const month = new Date(at).getUTCMonth() + 1;
      perYear.set(year, (perYear.get(year) ?? 0) + 1);
      const entry = perMonth.get(`${year}-${month}`) ?? { year, month, count: 0 };
      entry.count++;
      perMonth.set(`${year}-${month}`, entry);
    }
    const addedByMonth = [...perMonth.values()].sort((a, b) => a.year - b.year || a.month - b.month);
    const addedByYear: MyStats["addedByYear"] = [];
    if (perYear.size > 0) {
      const last = Math.max(yearOf(now()), ...perYear.keys());
      for (let year = Math.min(...perYear.keys()); year <= last; year++) addedByYear.push({ year, count: perYear.get(year) ?? 0 });
    }

    // Each author counts once per book, however many copies of it the member has. A book is its ISBN, else its exact
    // title and authors, as the import tells one ISBN-less book from another: each typed or imported copy with no ISBN
    // has a books row of its own.
    const authorsByBook = new Map<string, Set<string>>();
    for (const c of owned) {
      const key = c.isbn ?? `${c.title}\u0000${c.authors}`;
      const names = authorsByBook.get(key) ?? new Set<string>();
      for (const a of JSON.parse(c.authors) as string[]) if (a.trim() !== "") names.add(a.trim());
      authorsByBook.set(key, names);
    }
    const books = new Map<string, number>();
    for (const names of authorsByBook.values()) for (const a of names) books.set(a, (books.get(a) ?? 0) + 1);
    const topAuthors = [...books]
      .filter(([, n]) => n >= 2)
      .sort(([a, m], [b, n]) => n - m || a.localeCompare(b, "en"))
      .slice(0, 3)
      .map(([name, n]) => ({ name, books: n }));

    const holder = (to: { member: string } | { person: string }): Holder | null => {
      if ("member" in to) {
        const person = members.get(to.member);
        return person ? { kind: "member", person } : null;
      }
      const name = placeholders.get(to.person);
      return name !== undefined ? { kind: "person", id: to.person, name } : null;
    };
    const borrower = summary.topBorrower && holder(summary.topBorrower.to);
    const lender = summary.topLender && members.get(summary.topLender.ownerId);
    const travelled = summary.mostTravelled && ownedNow.get(summary.mostTravelled.copyId);
    const book = (c: OwnedRow): BookInfo => ({ isbn: c.isbn, title: c.title, authors: JSON.parse(c.authors) as string[], coverUrl: c.cover_url });

    return {
      owned: owned.length,
      collections: (collectionsResult.results as CollectionRow[])
        .map((k) => ({ id: k.id, name: k.name, isDefault: k.is_default === 1, count: k.n }))
        .sort(collectionOrder)
        .map(({ id, name, count }) => ({ id, name, count })),
      outNow: owned.filter((c) => c.out_now === 1).length,
      holdingNow: (holdingResult.results[0] as { n: number }).n,
      lentAllTime: summary.lentAllTime,
      borrowedAllTime: summary.borrowedAllTime,
      addedByYear,
      addedByMonth,
      topAuthors,
      lentTo: summary.lentTo,
      topBorrower: borrower ? { who: borrower, loans: summary.topBorrower!.loans } : null,
      topLender: lender ? { who: lender, loans: summary.topLender!.loans } : null,
      mostTravelled: travelled ? { copyId: travelled.id, book: book(travelled), loans: summary.mostTravelled!.loans } : null,
      labelled: owned.filter((c) => c.labelled === 1).length,
    };
  }

  return { stats };
}
