import { LABEL_ALPHABET, LABEL_LENGTH, parseLabelLink } from "../../shared/labelCode";
import { cleanBookFacts } from "../../shared/bookFacts";
import { toIsbn13 } from "../../shared/isbn";
import { cleanPersonName } from "../../shared/name";
import type { BookInfo, Candidates, CollectionSummary, CopyView, Holder, ImportResult, ImportRow, Shelf, ShelfItem, HistoryEntry, LabelView, LendTo, Member, MyStats, Person, Rejection, PersonSummary, RequestItem, SheetSummary } from "../../shared/types";
import { ACTIVE, createCollectionWrites, DEFAULT_OF, ensureDefault } from "./collections";
import { CLEAR_REMOVED_ASKER, stateColumns, stateGuard, stateOf, type StateColumns } from "./copyState";
import { availableActions, decide, type Change, type Target } from "./rules";
import { createPeople } from "./people";
import { createRelabel } from "./relabel";
import { createSheetReads } from "./sheets";
import { createStats } from "./stats";
import { createShelfReads, holderOf, inCollection, personOf, type HolderColumns } from "./shelves";
import { BLANK, cleanText, createUnlabelled, MAX_AUTHOR, MAX_AUTHORS, MAX_TITLE, oldestUnlabelledFor } from "./unlabelled";

export type AddInput = {
  code: string;
  book: { isbn: string } | { title: string; authors: string[] };
  collectionId?: string | null; // one of the adder's own; absent or null means their default
};

// Claim and adopt reach the copy by the label in hand; the rest by its id.
export type ActInput =
  | { type: "claim" | "adopt"; code: string }
  | { type: "return" | "request" | "withdraw" | "decline" | "approve" | "release"; copyId: string }
  | { type: "lend"; copyId: string; to: LendTo }
  | { type: "give"; copyId: string; to: string };

// A lend target of exactly one string field, or null. The name is cleaned later, by act.
export function parseLendTo(raw: unknown): LendTo | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length !== 1) return null;
  const [key, value] = entries[0];
  if (typeof value !== "string") return null;
  if (key === "member") return { member: value };
  if (key === "person") return { person: value };
  if (key === "name") return { name: value };
  return null;
}

export type AddUnlabelledInput = {
  copyId: string; // made by the client and kept across retries, so a repeat answers with the copy instead of making another
  // A typed title may carry the ISBN that was scanned, so a later scan of it finds this copy.
  book: { isbn: string } | { title: string; authors: string[]; isbn?: string };
  collectionId?: string | null; // one of the adder's own; absent or null means their default
};

const COPY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Fragment = { sql: string; binds: unknown[] };

export interface Ledger {
  mintLabels(member: Member, count: number): Promise<{ code: string; url: string }[] | Rejection>;
  add(owner: Member, input: AddInput): Promise<CopyView | Rejection>;
  // Makes one unlabelled copy, owned and held by the adder; a repeat of the copy id, or an ISBN they already have unlabelled, answers with that copy.
  addUnlabelled(owner: Member, input: AddUnlabelledInput): Promise<CopyView | Rejection>;
  view(code: string, viewer: Member | null): Promise<LabelView>;
  act(viewer: Member, action: ActInput): Promise<CopyView | Rejection>;
  viewCopy(copyId: string, viewer: Member): Promise<CopyView | Rejection>; // code null, no claim
  collectionsOf(ownerId: string): Promise<{ owner: Person; collections: CollectionSummary[] } | Rejection>;
  shelf(collectionId: string, viewerId: string | null): Promise<Shelf | Rejection>;
  holding(member: Member): Promise<ShelfItem[]>;
  moveCopy(member: Member, copyId: string, collectionId: string): Promise<CopyView | Rejection>; // answers with code null
  createCollection(member: Member, name: string): Promise<CollectionSummary | Rejection>;
  renameCollection(member: Member, id: string, name: string): Promise<CollectionSummary | Rejection>;
  deleteCollection(member: Member, id: string): Promise<{ deleted: true } | Rejection>;
  makeDefault(member: Member, id: string): Promise<CollectionSummary[] | Rejection>; // the member's collections after
  // 1 to 20 rows, unlabelled copies owned and held by the importer; rows they already have are skipped inside the write.
  importCopies(owner: Member, input: { collectionId: string | null; rows: ImportRow[] }): Promise<ImportResult | Rejection>;
  sheets(member: Member): Promise<SheetSummary[]>; // the member's mints, newest first
  sheetCodes(member: Member, sheetId: string, opts: { includeMine: boolean }): Promise<{ code: string; url: string }[] | Rejection>;
  labelCopy(owner: Member, copyId: string, code: string): Promise<CopyView | Rejection>; // answers with the code the request carried
  // Retires `replacing`, the copy's live label, and binds the blank `code` in its place; answers with the new code in hand.
  replaceLabel(owner: Member, copyId: string, input: { code: string; replacing: string }): Promise<CopyView | Rejection>;
  people(member: Member): Promise<PersonSummary[]>; // the member's own placeholders, by name
  renamePerson(member: Member, personId: string, name: string): Promise<PersonSummary | Rejection>;
  linkPerson(member: Member, personId: string, memberId: string): Promise<PersonSummary | Rejection>;
  requests(member: Member): Promise<RequestItem[]>; // open requests on copies the member owns, newest first
  candidates(owner: Member, query: { isbn?: string; title?: string }): Promise<Candidates | Rejection>; // never a label code
  stats(member: Member): Promise<MyStats>; // the Me tab's numbers, from the member's copies and their whole histories
}

export type LedgerDeps = {
  db: D1Database;
  siteUrl: string;
  lookup: (isbn: string) => Promise<BookInfo | null>;
  lookupMany: (isbns: string[]) => Promise<Map<string, BookInfo>>;
  now?: () => number;
  randomBytes?: (n: number) => Uint8Array;
};

const MAX_MINT = 100;
const MAX_MINT_ROUNDS = 10;
// The largest multiple of the alphabet size that fits in a byte; bytes at or above it would bias the draw.
const BYTE_LIMIT = 248;

type CopyRow = StateColumns & {
  copy_id: string | null;
  isbn: string | null;
  title: string | null;
  authors: string | null;
  cover_url: string | null;
  requested_at: number | null;
  collection_id: string | null;
  code: string | null;
};
const COPY_SELECT = `select c.id as copy_id, b.isbn, b.title, b.authors, b.cover_url, ${stateColumns("c")},
    c.requested_at, hp.name as holder_person_name, c.collection_id, l.code
  from copies c
  join books b on b.id = c.book_id
  left join people hp on hp.id = c.holder_person_id
  left join labels l on l.copy_id = c.id and l.retired_at is null`;
type PersonRow = { id: string; name: string; picture_url: string | null; removed_at: number | null };

function person(r: PersonRow): Person {
  return personOf(r.id, r.name, r.picture_url, r.removed_at);
}

type HistoryRow = PersonRow & {
  at: number;
  type: HistoryEntry["type"];
  subject_member_id: string | null;
  subject_member_name: string | null;
  subject_member_picture: string | null;
  subject_member_removed_at: number | null;
  subject_person_id: string | null;
  subject_person_name: string | null;
  linked_member_id: string | null;
  linked_name: string | null;
  linked_picture: string | null;
  linked_removed_at: number | null;
};

// An event's subject: its member; else its placeholder, shown as the member the placeholder is now linked to, if any.
function subjectOf(r: HistoryRow): Holder | null {
  if (r.subject_member_id !== null && r.subject_member_name !== null) {
    return { kind: "member", person: personOf(r.subject_member_id, r.subject_member_name, r.subject_member_picture, r.subject_member_removed_at) };
  }
  if (r.linked_member_id !== null && r.linked_name !== null) {
    return { kind: "member", person: personOf(r.linked_member_id, r.linked_name, r.linked_picture, r.linked_removed_at) };
  }
  if (r.subject_person_id !== null && r.subject_person_name !== null) return { kind: "person", id: r.subject_person_id, name: r.subject_person_name };
  return null;
}

export function createLedger(deps: LedgerDeps): Ledger {
  const { db, lookup, lookupMany } = deps;
  const now = deps.now ?? Date.now;
  const randomBytes = deps.randomBytes ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));

  function newCode(): string {
    let code = "";
    while (code.length < LABEL_LENGTH) {
      for (const b of randomBytes(16)) {
        if (b >= BYTE_LIMIT) continue;
        code += LABEL_ALPHABET[b % LABEL_ALPHABET.length];
        if (code.length === LABEL_LENGTH) break;
      }
    }
    return code;
  }

  // A copy as its owner sees it with a label of the request's in hand (labelling from a shelf, scanning an imported copy,
  // or replacing a label).
  const renderWithCode = async (copyId: string, viewer: Member, code: string): Promise<CopyView | null> => {
    const v = await renderCopy(copyId, viewer, code);
    return v?.kind === "copy" ? v.copy : null;
  };
  const unlabelled = createUnlabelled(db, now, lookup, lookupMany, renderWithCode);

  async function mintLabels(member: Member, count: number) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_MINT) return { rejected: "invalid" } as const;
    const sheetId = crypto.randomUUID();
    const minted: string[] = [];
    let needed = count;
    for (let round = 0; needed > 0; round++) {
      if (round === MAX_MINT_ROUNDS) throw new Error("could not mint distinct label codes");
      const codes = Array.from({ length: needed }, newCode);
      const results = await db.batch(
        codes.map((code) =>
          db
            .prepare("insert into labels (code, minted_by, minted_at, sheet_id) values (?, ?, ?, ?) on conflict(code) do nothing")
            .bind(code, member.id, now(), sheetId),
        ),
      );
      codes.forEach((code, i) => {
        if (results[i].meta.changes === 1) minted.push(code);
      });
      needed = count - minted.length;
    }
    return minted.map((code) => ({ code, url: new URL("/b/" + code, deps.siteUrl).toString() }));
  }

  async function view(rawCode: string, viewer: Member | null): Promise<LabelView> {
    const code = parseLabelLink(rawCode);
    if (code === null) return { kind: "unknown" };
    const label = await db.prepare("select copy_id, retired_at from labels where code = ?").bind(code).first<{ copy_id: string | null; retired_at: number | null }>();
    if (!label) return { kind: "unknown" };
    if (label.retired_at !== null) return { kind: "retired" };
    if (label.copy_id === null) return { kind: "blank", code };
    return (await renderCopy(label.copy_id, viewer, code)) ?? { kind: "unknown" };
  }

  // The copy, its people, and its history are read in one batch, which is one transaction, so a view agrees with itself.
  // `codeInHand`: the code the request carried, if any. The view carries that code (never the joined row's) and offers a claim.
  async function renderCopy(copyId: string, viewer: Member | null, codeInHand: string | null): Promise<LabelView | null> {
    const statements = [
      db
        .prepare(
          `select x.*, o.name as owner_name, o.picture_url as owner_picture, o.removed_at as owner_removed_at,
             h.name as holder_name, h.picture_url as holder_picture, h.removed_at as holder_removed_at,
             a.name as asker_name, a.picture_url as asker_picture, a.removed_at as asker_removed_at,
             ${viewer === null ? "null" : "k.id"} as shown_collection_id, ${viewer === null ? "null" : "k.name"} as shown_collection_name
           from (${COPY_SELECT} where c.id = ?) x
           left join members o on o.id = x.owner_id
           left join members h on h.id = x.holder_member_id
           left join members a on a.id = x.requested_by
           ${viewer === null ? "" : `left join collections k on ${inCollection("x", "k")}`}`,
        )
        .bind(copyId),
    ];
    if (viewer !== null) {
      statements.push(
        db
          .prepare(
            `select e.at, e.type, m.id, m.name, m.picture_url, m.removed_at,
               e.subject_member_id, sm.name as subject_member_name, sm.picture_url as subject_member_picture, sm.removed_at as subject_member_removed_at,
               e.subject_person_id, sp.name as subject_person_name,
               sp.linked_member_id, lm.name as linked_name, lm.picture_url as linked_picture, lm.removed_at as linked_removed_at
             from events e
             join members m on m.id = e.actor_id
             left join members sm on sm.id = e.subject_member_id
             left join people sp on sp.id = e.subject_person_id
             left join members lm on lm.id = sp.linked_member_id
             where e.copy_id = ? order by e.id desc`,
          )
          .bind(copyId),
      );
    }
    const [copyResult, history] = await db.batch(statements);
    const row = copyResult.results[0] as
      | (CopyRow & HolderColumns & {
          owner_name: string | null;
          owner_picture: string | null;
          owner_removed_at: number | null;
          asker_name: string | null;
          asker_picture: string | null;
          asker_removed_at: number | null;
          shown_collection_id: string | null; shown_collection_name: string | null;
        })
      | undefined;
    if (!row) return null;
    const book: BookInfo = {
      isbn: row.isbn,
      title: row.title!,
      authors: JSON.parse(row.authors!) as string[],
      coverUrl: row.cover_url,
    };
    if (viewer === null) {
      return { kind: "public", code: codeInHand!, book: { title: book.title, authors: book.authors, coverUrl: book.coverUrl } };
    }
    const entries = (history.results as HistoryRow[]).map((r): HistoryEntry => {
      const entry: HistoryEntry = { at: r.at, type: r.type, actor: person(r) };
      const subject = subjectOf(r);
      return subject === null ? entry : { ...entry, subject };
    });
    return {
      kind: "copy",
      copy: {
        copyId,
        code: codeInHand,
        // The live label's code, for the owner only, however the page was reached.
        ownerCode: row.owner_id !== null && row.owner_id === viewer.id ? row.code : null,
        book,
        owner:
          row.owner_id !== null && row.owner_name !== null ? personOf(row.owner_id, row.owner_name, row.owner_picture, row.owner_removed_at) : null,
        holder: holderOf(row),
        // A removed asker's request counts as none.
        request:
          row.requested_by !== null && row.requested_at !== null && row.asker_name !== null && row.asker_removed_at === null
            ? { by: personOf(row.requested_by, row.asker_name, row.asker_picture, null), at: row.requested_at }
            : null,
        home: row.owner_id !== null && row.owner_id === row.holder_member_id,
        // Members see where a copy lives, home or out; the public view (above) has no collection.
        collection:
          row.shown_collection_id !== null && row.shown_collection_name !== null
            ? { id: row.shown_collection_id, name: row.shown_collection_name }
            : null,
        history: entries,
        actions: availableActions(stateOf(row, row.code !== null), viewer, { labelInHand: codeInHand !== null }),
      },
    };
  }

  // The book a request names: an ISBN, or a typed title and authors. Null when the form is not one of those.
  function readBook(form: unknown): { isbn: string | null; title: string; authors: string[] } | null {
    if (typeof form !== "object" || form === null) return null;
    const f = form as Record<string, unknown>;
    if ("isbn" in f) {
      const isbn = typeof f.isbn === "string" ? toIsbn13(f.isbn) : null;
      return isbn === null ? null : { isbn, title: "", authors: [] };
    }
    if ("title" in f) {
      const t = cleanText(f.title, MAX_TITLE);
      if (t === null || !Array.isArray(f.authors) || f.authors.length > MAX_AUTHORS) return null;
      const cleaned = f.authors.map((a) => cleanText(a, MAX_AUTHOR));
      if (cleaned.some((a) => a === null)) return null;
      return { isbn: null, title: t, authors: cleaned as string[] };
    }
    return null;
  }

  // The books row to write for it, or null `newBook` when the ISBN's row exists; null when the ISBN cannot be found.
  async function factsFor(book: { isbn: string | null; title: string; authors: string[] }): Promise<{ newBook: BookInfo | null } | null> {
    const { isbn } = book;
    if (isbn === null) return { newBook: { isbn: null, title: book.title, authors: book.authors, coverUrl: null } };
    const existing = await db.prepare("select 1 as found from books where isbn = ?").bind(isbn).first();
    if (existing) return { newBook: null };
    let facts: ReturnType<typeof cleanBookFacts> = null;
    try {
      facts = cleanBookFacts(await lookup(isbn));
    } catch {
      // A lookup that fails is the same as a book it cannot find.
    }
    return facts ? { newBook: { isbn, ...facts } } : null;
  }

  // The destination of an add, decided inside each statement: the persisted default row or the chosen collection, never an
  // id the request made up.
  function destFor(owner: Member, collectionId: string | null) {
    return collectionId === null
      ? { sql: `exists ${DEFAULT_OF}`, binds: [owner.id], column: DEFAULT_OF, columnBinds: [owner.id] }
      : { sql: "exists (select 1 from collections where id = ? and owner_id = ?)", binds: [collectionId, owner.id], column: "?", columnBinds: [collectionId] };
  }

  // An add of an ISBN also requires that the adder has no unlabelled copy of it: one an import wrote since the read belongs
  // to the label (or the answer) instead.
  function hasNoneFor(owner: Member, isbn: string | null): { sql: string; binds: string[] } {
    return isbn === null
      ? { sql: "", binds: [] }
      : {
          sql: ` and not exists (select 1 from copies c join books b on b.id = c.book_id
                   where c.owner_id = ? and not exists (select 1 from labels where copy_id = c.id) and (b.isbn = ? or c.import_isbn = ?))`,
          binds: [owner.id, isbn, isbn],
        };
  }

  // The refusal for a collection that is not the adder's, or null when it is theirs (or none was picked).
  async function notTheirCollection(owner: Member, collectionId: string | null): Promise<Rejection | null> {
    if (collectionId === null) return null;
    const k = await db.prepare("select owner_id from collections where id = ?").bind(collectionId).first<{ owner_id: string }>();
    return k === null || k.owner_id !== owner.id ? { rejected: "not-found" } : null;
  }

  // The books row (when one is to be written) and the copy, each under the same guard; the copy is the last statement, so
  // its change count says whether they applied. A book is written only with the copy, so a refused add leaves no orphan.
  // `importIsbn` is the ISBN of a copy whose book is typed, so a later scan of that ISBN finds the copy.
  function bookAndCopyWrites(w: {
    owner: Member;
    dest: ReturnType<typeof destFor>;
    guard: string;
    guardBinds: unknown[];
    isbn: string | null;
    newBook: BookInfo | null;
    copyId: string;
    importIsbn?: string | null;
    at: number;
  }): D1PreparedStatement[] {
    const bookId = crypto.randomUUID();
    const statements: D1PreparedStatement[] = [];
    if (w.newBook) {
      statements.push(
        db
          .prepare(
            `insert into books (id, isbn, title, authors, cover_url, created_at)
             select ?, ?, ?, ?, ?, ? where ${w.guard}
             on conflict(isbn) do nothing`,
          )
          .bind(bookId, w.isbn, w.newBook.title, JSON.stringify(w.newBook.authors), w.newBook.coverUrl, w.at, ...w.guardBinds),
      );
    }
    const bookRef = w.isbn !== null ? "(select id from books where isbn = ?)" : "?";
    statements.push(
      db
        .prepare(
          `insert into copies (id, book_id, owner_id, holder_member_id, collection_id, created_at, import_isbn)
           select ?, ${bookRef}, ?, ?, ${w.dest.column}, ?, ? where ${w.guard}`,
        )
        .bind(w.copyId, w.isbn ?? bookId, w.owner.id, w.owner.id, ...w.dest.columnBinds, w.at, w.importIsbn ?? null, ...w.guardBinds),
    );
    return statements;
  }

  async function add(owner: Member, input: AddInput): Promise<CopyView | Rejection> {
    if (typeof input !== "object" || input === null || typeof input.code !== "string") return { rejected: "invalid" };
    const code = parseLabelLink(input.code);
    const collectionId = input.collectionId ?? null;
    if (collectionId !== null && typeof collectionId !== "string") return { rejected: "invalid" };
    const read = readBook(input.book);
    if (read === null) return { rejected: "invalid" };
    const { isbn } = read;

    if (code === null) return { rejected: "label-unknown" };
    const label = await db.prepare("select copy_id from labels where code = ?").bind(code).first<{ copy_id: string | null }>();
    if (!label) return { rejected: "label-unknown" };
    if (label.copy_id !== null) return { rejected: "label-in-use" };

    // A scan of an ISBN the adder already has an unlabelled copy of (imported, say) labels that copy: no lookup, no new copy, and the picked collection does not apply to a copy that exists.
    if (isbn !== null) {
      const bound = await unlabelled.bindToUnlabelled(owner, code, isbn);
      if (bound !== null) return bound;
    }

    const facts = await factsFor(read);
    if (facts === null) return { rejected: "book-not-found" };
    const { newBook } = facts;

    const at = now();
    const copyId = crypto.randomUUID();
    // The whole write runs only while the label is blank, the adder is active and the destination is theirs, all decided
    // inside each statement.
    const dest = destFor(owner, collectionId);
    const hasNone = hasNoneFor(owner, isbn);
    const baseGuard = `exists ${BLANK} and ${ACTIVE} and ${dest.sql}`;
    const baseBinds = [code, owner.id, ...dest.binds];
    // The book and the copy carry the no-unlabelled-copy guard; the events follow the copy, which is itself unlabelled until
    // the last statement, so they carry the base guard and the copy-exists check only.
    const statements: D1PreparedStatement[] = [];
    // Without a chosen collection, the adder's default exists first (and old code's null-collection copies are pinned to it).
    if (collectionId === null) statements.push(...ensureDefault(db, owner.id, at));
    statements.push(...bookAndCopyWrites({ owner, dest, guard: baseGuard + hasNone.sql, guardBinds: [...baseBinds, ...hasNone.binds], isbn, newBook, copyId, at }));
    const copyExists = "exists (select 1 from copies where id = ?)";
    for (const type of ["added", "labelled"]) {
      statements.push(
        db
          .prepare(`insert into events (copy_id, at, actor_id, type) select ?, ?, ?, ? where ${copyExists} and ${baseGuard}`)
          // Binds in order: the inserted values (copy id, at, actor, type), then the copy-exists check's copy id, then the guard.
          .bind(copyId, at, owner.id, type, copyId, ...baseBinds),
      );
    }
    // Last, and guarded on the copy row existing, so its change count says whether everything applied.
    statements.push(
      db
        .prepare(
          `update labels set copy_id = ?, bound_at = ? where code = ? and copy_id is null and ${copyExists} and ${ACTIVE}`,
        )
        .bind(copyId, at, code, copyId, owner.id),
    );

    const results = await db.batch(statements);
    if (results[results.length - 1].meta.changes === 0) {
      const bound = await db.prepare("select copy_id from labels where code = ?").bind(code).first<{ copy_id: string | null }>();
      if (bound?.copy_id != null) return { rejected: "label-in-use" };
      // An import landed after the bind path looked: the label belongs on that copy. Once, so this cannot loop.
      if (isbn !== null) {
        const late = await unlabelled.bindToUnlabelled(owner, code, isbn);
        if (late !== null) return late;
      }
      return (await notTheirCollection(owner, collectionId)) ?? { rejected: "not-allowed" };
    }

    const v = await view(code, owner);
    if (v.kind !== "copy") throw new Error("a label just bound has no copy");
    return v.copy;
  }

  async function addUnlabelled(owner: Member, input: AddUnlabelledInput): Promise<CopyView | Rejection> {
    if (typeof input !== "object" || input === null || typeof input.copyId !== "string" || !COPY_ID.test(input.copyId)) return { rejected: "invalid" };
    const copyId = input.copyId;
    const collectionId = input.collectionId ?? null;
    if (collectionId !== null && typeof collectionId !== "string") return { rejected: "invalid" };
    // A typed title may carry the ISBN Pair scanned, kept as the copy's import_isbn so a later scan finds the copy.
    let form: unknown = input.book;
    let typedIsbn: string | null = null;
    if (typeof form === "object" && form !== null && "title" in form && "isbn" in form) {
      const { isbn: given, ...rest } = form as { isbn: unknown };
      if (given !== undefined) {
        typedIsbn = typeof given === "string" ? toIsbn13(given) : null;
        if (typedIsbn === null) return { rejected: "invalid" };
      }
      form = rest;
    }
    const read = readBook(form);
    if (read === null) return { rejected: "invalid" };
    const { isbn } = read;
    const wanted = isbn ?? typedIsbn; // the ISBN whose unlabelled copy, if the adder has one, is the answer

    // A copy with this id is the answer to a retry if it is the adder's; anyone else's is not a copy id they may use.
    const sameId = async (): Promise<CopyView | Rejection | null> => {
      const row = await db.prepare("select owner_id from copies where id = ?").bind(copyId).first<{ owner_id: string | null }>();
      if (row === null) return null;
      return row.owner_id === owner.id ? viewCopy(copyId, owner) : { rejected: "invalid" };
    };
    // An unlabelled copy of the ISBN the adder already has is the copy they mean, as with a labelled add's bind.
    const sameIsbn = async (): Promise<CopyView | Rejection | null> => {
      if (wanted === null) return null;
      const have = await oldestUnlabelledFor(db, owner.id, wanted);
      return have === null ? null : viewCopy(have.copyId, owner);
    };
    const before = (await sameId()) ?? (await sameIsbn());
    if (before !== null) return before;

    const facts = await factsFor(read);
    if (facts === null) return { rejected: "book-not-found" };
    const { newBook } = facts;

    const at = now();
    const dest = destFor(owner, collectionId);
    const hasNone = hasNoneFor(owner, wanted);
    const guard = `${ACTIVE} and ${dest.sql} and not exists (select 1 from copies where id = ?)${hasNone.sql}`;
    const guardBinds = [owner.id, ...dest.binds, copyId, ...hasNone.binds];
    const statements: D1PreparedStatement[] = [];
    if (collectionId === null) statements.push(...ensureDefault(db, owner.id, at));
    statements.push(...bookAndCopyWrites({ owner, dest, guard, guardBinds, isbn, newBook, copyId, importIsbn: typedIsbn, at }));
    const copyIndex = statements.length - 1;
    // The one added event: only once the adder's copy is there, and only if no call has written it yet.
    statements.push(
      db
        .prepare(
          `insert into events (copy_id, at, actor_id, type) select ?, ?, ?, 'added'
           where exists (select 1 from copies where id = ? and owner_id = ?) and not exists (select 1 from events where copy_id = ? and type = 'added')`,
        )
        .bind(copyId, at, owner.id, copyId, owner.id, copyId),
    );

    const results = await db.batch(statements);
    if (results[copyIndex].meta.changes === 0) {
      // Something changed since the reads: a repeat landed first, an import wrote the ISBN, the adder was removed, or the collection is not theirs.
      const after = (await sameId()) ?? (await sameIsbn());
      if (after !== null) return after;
      const active = await db.prepare("select 1 as active from members where id = ? and removed_at is null").bind(owner.id).first();
      if (active === null) return { rejected: "not-allowed" };
      return (await notTheirCollection(owner, collectionId)) ?? { rejected: "not-allowed" };
    }
    return viewCopy(copyId, owner);
  }

  // Everything a decision was made against, as a where-fragment on `copy` (the copies table's alias): the copy, its whole
  // state as read, the actor still active, and the label in hand (for a claim or a take) still bound to it. Any change
  // since leaves the fragment false.
  function readGuard(row: CopyRow, viewer: Member, code: string | null, copy = "copies"): Fragment {
    const state = stateGuard(copy, row);
    const label =
      code === null
        ? { sql: "", binds: [] }
        : { sql: ` and exists (select 1 from labels where code = ? and copy_id = ${copy}.id and retired_at is null)`, binds: [code] };
    return { sql: `${copy}.id = ? and ${state.sql} and ${ACTIVE}${label.sql}`, binds: [row.copy_id, ...state.binds, viewer.id, ...label.binds] };
  }

  const and = (...fragments: Fragment[]): Fragment => ({
    sql: fragments.map((f) => f.sql).join(" and "),
    binds: fragments.flatMap((f) => f.binds),
  });

  // The one write behind every action: the prelude, the event, then the copy's next state, all under the read guard (and
  // the subject guard), so they apply together or not at all. True when they applied.
  async function applyChange(
    row: CopyRow,
    viewer: Member,
    change: Change,
    extra: { code?: string; prelude?: D1PreparedStatement[]; subjectGuard?: Fragment },
  ): Promise<boolean> {
    if (change.event === null) throw new Error("applyChange takes a change with an event");
    const at = now();
    const code = extra.code ?? null;
    const newOwner = change.ownerChanged ? change.ownerId : null;
    // A new owner must still be active and have the default the prelude made for them.
    const ownerGuard: Fragment[] =
      newOwner === null ? [] : [{ sql: `${ACTIVE} and exists ${DEFAULT_OF}`, binds: [newOwner, newOwner] }];
    const guard = and(readGuard(row, viewer, code), ...(extra.subjectGuard ? [extra.subjectGuard] : []), ...ownerGuard);
    // The collection follows the owner: a new owner's default, none for no owner. An unchanged owner keeps it, except that
    // a copy old code left with none gets its owner's default (made first, if the owner has none yet).
    const collection: Fragment = !change.ownerChanged
      ? { sql: "coalesce(collection_id, (select id from collections k where k.owner_id = copies.owner_id and k.is_default = 1))", binds: [] }
      : newOwner === null
        ? { sql: "null", binds: [] }
        : { sql: DEFAULT_OF, binds: [newOwner] };
    let defaults: D1PreparedStatement[] = [];
    if (newOwner !== null) {
      // The new owner's default is made under the read guard, so a write that is refused leaves them none.
      const g = readGuard(row, viewer, code, "g");
      defaults = ensureDefault(db, newOwner, at, { sql: `exists (select 1 from copies g where ${g.sql})`, binds: g.binds });
    } else if (!change.ownerChanged && row.owner_id !== null && row.collection_id === null) {
      defaults = ensureDefault(db, row.owner_id, at);
    }
    const subject = change.subject;
    const insert = db
      .prepare(
        `insert into events (copy_id, at, actor_id, type, subject_member_id, subject_person_id)
         select copies.id, ?, ?, ?, ?, ? from copies where ${guard.sql}`,
      )
      .bind(
        at, viewer.id, change.event,
        subject !== null && "member" in subject ? subject.member : null,
        subject !== null && "person" in subject ? subject.person : null,
        ...guard.binds,
      );
    // requested_at: null with no request, kept while the same asker's request stands, and now for a new one (including one
    // over a removed asker's).
    const update = db
      .prepare(
        `update copies set owner_id = ?, holder_member_id = ?, holder_person_id = ?, requested_by = ?,
           requested_at = case when ? is null then null when ? is requested_by then requested_at else ? end,
           collection_id = ${collection.sql}
         where ${guard.sql}`,
      )
      .bind(
        change.ownerId, change.holderMemberId, change.holderPersonId, change.requestedBy,
        change.requestedBy, change.requestedBy, at,
        ...collection.binds,
        ...guard.binds,
      );
    // The update is last; its change count says whether the batch applied.
    const results = await db.batch([...defaults, ...(extra.prelude ?? []), insert, update]);
    return results[results.length - 1].meta.changes === 1;
  }

  // The target a lend's `{ name }` means: the lender's placeholder of that name, or the member it is linked to; failing both,
  // a new placeholder, inserted by the prelude under the read guard so a refused lend leaves none behind. If a racing lend
  // made the name first, the insert does nothing, the subject guard fails, and the lend is not-allowed.
  async function lendTarget(row: CopyRow, viewer: Member, to: LendTo): Promise<{ target: Target; prelude: D1PreparedStatement[] }> {
    if (!("name" in to)) return { target: to, prelude: [] };
    const { name, key } = cleanPersonName(to.name)!; // act has checked it cleans
    const found = await db
      .prepare("select id, linked_member_id from people where created_by = ? and name_key = ?")
      .bind(viewer.id, key)
      .first<{ id: string; linked_member_id: string | null }>();
    if (found !== null) return { target: found.linked_member_id !== null ? { member: found.linked_member_id } : { person: found.id }, prelude: [] };
    const id = crypto.randomUUID();
    const read = readGuard(row, viewer, null);
    const insert = db
      .prepare(
        `insert into people (id, created_by, name, name_key, created_at)
         select ?, ?, ?, ?, ? from copies where ${read.sql}
         on conflict (created_by, name_key) do nothing`,
      )
      .bind(id, viewer.id, name, key, now(), ...read.binds);
    return { target: { person: id }, prelude: [insert] };
  }

  // A lend's target must still be lendable when the write runs: an active member, or the lender's own unlinked placeholder.
  const subjectGuard = (viewer: Member, to: Target): Fragment =>
    "member" in to
      ? { sql: "exists (select 1 from members where id = ? and removed_at is null)", binds: [to.member] }
      : { sql: "exists (select 1 from people where id = ? and created_by = ? and linked_member_id is null)", binds: [to.person, viewer.id] };

  async function act(viewer: Member, action: ActInput): Promise<CopyView | Rejection> {
    if (typeof action !== "object" || action === null) return { rejected: "invalid" };
    const type: unknown = action.type;

    let row: CopyRow | null;
    let code: string | null = null;
    let to: LendTo | null = null;
    let giveTo: string | null = null;
    if (type === "claim" || type === "adopt") {
      const raw = (action as { code?: unknown }).code;
      if (typeof raw !== "string") return { rejected: "invalid" };
      code = parseLabelLink(raw);
      if (code === null) return { rejected: "not-found" };
      row = await db.prepare(`${COPY_SELECT} where l.code = ?`).bind(code).first<CopyRow>();
    } else if (
      type === "return" || type === "request" || type === "withdraw" || type === "decline" || type === "approve" ||
      type === "release" || type === "lend" || type === "give"
    ) {
      const copyId = (action as { copyId?: unknown }).copyId;
      if (typeof copyId !== "string") return { rejected: "invalid" };
      if (type === "lend") {
        to = parseLendTo((action as { to?: unknown }).to);
        if (to === null || ("name" in to && cleanPersonName(to.name) === null)) return { rejected: "invalid" };
      }
      if (type === "give") {
        const raw = (action as { to?: unknown }).to;
        if (typeof raw !== "string") return { rejected: "invalid" };
        giveTo = raw;
      }
      row = await db.prepare(`${COPY_SELECT} where c.id = ?`).bind(copyId).first<CopyRow>();
    } else {
      return { rejected: "invalid" };
    }
    if (!row || row.copy_id === null) return { rejected: "not-found" };

    const lend = type === "lend" ? await lendTarget(row, viewer, to!) : null;
    const decision = decide(
      stateOf(row, row.code !== null),
      viewer,
      type === "lend" ? { type, to: lend!.target } : type === "give" ? { type, to: giveTo! } : { type },
    );
    if ("rejected" in decision) return decision;
    const applied = await applyChange(row, viewer, decision, {
      ...(code !== null ? { code } : {}),
      ...(lend !== null ? { prelude: lend.prelude, subjectGuard: subjectGuard(viewer, lend.target) } : {}),
    });
    if (!applied) return { rejected: "not-allowed" };

    const v = await renderCopy(row.copy_id, viewer, code);
    if (v?.kind !== "copy") throw new Error("a copy just changed has vanished");
    return v.copy;
  }

  // A copy reached by id: the request carried no label, so no code and no claim.
  async function viewCopy(copyId: string, viewer: Member): Promise<CopyView | Rejection> {
    if (typeof copyId !== "string") return { rejected: "not-found" };
    const v = await renderCopy(copyId, viewer, null);
    return v?.kind === "copy" ? v.copy : { rejected: "not-found" };
  }

  async function moveCopy(member: Member, copyId: string, collectionId: string): Promise<CopyView | Rejection> {
    if (typeof copyId !== "string" || typeof collectionId !== "string") return { rejected: "invalid" };
    // decide() says whether the owner may move this copy; the write then re-checks the copy, the destination and the
    // actor inside the statement, against anything that changed since.
    const row = await db.prepare(`${COPY_SELECT} where c.id = ?`).bind(copyId).first<CopyRow>();
    if (!row || row.copy_id === null) return { rejected: "not-found" };
    const decision = decide(stateOf(row, row.code !== null), member, { type: "move" });
    if ("rejected" in decision) return decision;
    const [r] = await db.batch([
      db
        .prepare(
          `update copies set collection_id = ?, ${CLEAR_REMOVED_ASKER}
           where id = ? and owner_id = ? and ${ACTIVE}
             and exists (select 1 from collections where id = ? and owner_id = ?)`,
        )
        .bind(collectionId, copyId, member.id, member.id, collectionId, member.id),
    ]);
    if (r.meta.changes === 0) {
      const active = await db.prepare("select 1 as ok from members where id = ? and removed_at is null").bind(member.id).first();
      if (active === null) return { rejected: "not-allowed" };
      const copy = await db.prepare("select owner_id from copies where id = ?").bind(copyId).first<{ owner_id: string | null }>();
      if (copy === null) return { rejected: "not-found" };
      if (copy.owner_id !== member.id) return { rejected: "not-allowed" };
      const k = await db.prepare("select owner_id from collections where id = ?").bind(collectionId).first<{ owner_id: string }>();
      return k === null || k.owner_id !== member.id ? { rejected: "not-found" } : { rejected: "not-allowed" };
    }
    const v = await renderCopy(copyId, member, null);
    if (v?.kind !== "copy") throw new Error("a copy just moved has vanished");
    return v.copy;
  }

  const { importCopies, labelCopy, candidates } = unlabelled;
  return { mintLabels, add, addUnlabelled, view, act, viewCopy, moveCopy, importCopies, labelCopy, candidates, ...createShelfReads(db), ...createSheetReads(db, deps.siteUrl), ...createRelabel(db, now, renderWithCode), ...createPeople(db, now), ...createCollectionWrites(db, now), ...createStats(db, now) };
}
