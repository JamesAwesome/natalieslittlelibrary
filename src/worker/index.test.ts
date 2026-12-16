import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { invariantViolations } from "../../test/invariant";
import { resetDatabase } from "../../test/reset";
import found from "./booklookup/fixtures/found.json";
import manyBooks from "./booklookup/fixtures/many.json";
import googleFound from "./booklookup/fixtures/google-found.json";
import app from "./index";
import { signInAs } from "./membership/testing";

test("health check answers", async () => {
  const res = await exports.default.fetch("https://books.test/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

// Literal expected shape, deliberately not derived from schema.ts.
// Columns are [name, type, notnull, pk position (0 = not in key)].
// Foreign keys are [from, table, to, on_update, on_delete], sorted by column (SQLite lists them in reverse declaration order).
// Indexes are every index SQLite reports, including the automatic ones behind PRIMARY KEY and UNIQUE constraints:
// [name, unique, origin (c = CREATE INDEX, u = UNIQUE constraint, pk = primary key), partial, ordered columns], sorted by name.
const expectedShape: Record<
  string,
  {
    columns: [string, string, number, number][];
    foreignKeys: [string, string, string, string, string][];
    indexes: [string, number, string, number, string[]][];
  }
> = {
  identities: {
    columns: [
      ["provider", "TEXT", 1, 1],
      ["subject", "TEXT", 1, 2],
      ["member_id", "TEXT", 1, 0],
    ],
    foreignKeys: [["member_id", "members", "id", "NO ACTION", "NO ACTION"]],
    indexes: [["sqlite_autoindex_identities_1", 1, "pk", 0, ["provider", "subject"]]],
  },
  members: {
    columns: [
      ["id", "TEXT", 1, 1],
      ["name", "TEXT", 1, 0],
      ["email", "TEXT", 1, 0],
      ["picture_url", "TEXT", 0, 0],
      ["created_at", "INTEGER", 1, 0],
      ["removed_at", "INTEGER", 0, 0],
    ],
    foreignKeys: [],
    indexes: [["sqlite_autoindex_members_1", 1, "pk", 0, ["id"]]],
  },
  sessions: {
    columns: [
      ["token_hash", "TEXT", 1, 1],
      ["member_id", "TEXT", 1, 0],
      ["expires_at", "INTEGER", 1, 0],
    ],
    foreignKeys: [["member_id", "members", "id", "NO ACTION", "NO ACTION"]],
    indexes: [["sqlite_autoindex_sessions_1", 1, "pk", 0, ["token_hash"]]],
  },
  books: {
    columns: [
      ["id", "TEXT", 1, 1],
      ["isbn", "TEXT", 0, 0],
      ["title", "TEXT", 1, 0],
      ["authors", "TEXT", 1, 0],
      ["cover_url", "TEXT", 0, 0],
      ["created_at", "INTEGER", 1, 0],
    ],
    foreignKeys: [],
    indexes: [
      ["books_isbn_unique", 1, "c", 0, ["isbn"]],
      ["sqlite_autoindex_books_1", 1, "pk", 0, ["id"]],
    ],
  },
  copies: {
    columns: [
      ["id", "TEXT", 1, 1],
      ["book_id", "TEXT", 1, 0],
      ["owner_id", "TEXT", 0, 0],
      ["holder_member_id", "TEXT", 0, 0],
      ["created_at", "INTEGER", 1, 0],
      ["collection_id", "TEXT", 0, 0],
      ["import_isbn", "TEXT", 0, 0],
      ["holder_person_id", "TEXT", 0, 0],
      ["requested_by", "TEXT", 0, 0],
      ["requested_at", "INTEGER", 0, 0],
      ["added_at", "INTEGER", 0, 0],
    ],
    foreignKeys: [
      ["book_id", "books", "id", "NO ACTION", "NO ACTION"],
      ["collection_id", "collections", "id", "NO ACTION", "NO ACTION"],
      ["holder_member_id", "members", "id", "NO ACTION", "NO ACTION"],
      ["holder_person_id", "people", "id", "NO ACTION", "NO ACTION"],
      ["owner_id", "members", "id", "NO ACTION", "NO ACTION"],
      ["requested_by", "members", "id", "NO ACTION", "NO ACTION"],
    ],
    indexes: [
      ["copies_collection_id_idx", 0, "c", 0, ["collection_id"]],
      ["copies_holder_member_id_idx", 0, "c", 0, ["holder_member_id"]],
      ["copies_holder_person_id_idx", 0, "c", 0, ["holder_person_id"]],
      ["copies_owner_id_idx", 0, "c", 0, ["owner_id"]],
      ["sqlite_autoindex_copies_1", 1, "pk", 0, ["id"]],
    ],
  },
  collections: {
    columns: [
      ["id", "TEXT", 1, 1],
      ["owner_id", "TEXT", 1, 0],
      ["name", "TEXT", 1, 0],
      ["name_key", "TEXT", 1, 0],
      ["is_default", "INTEGER", 1, 0],
      ["created_at", "INTEGER", 1, 0],
    ],
    foreignKeys: [["owner_id", "members", "id", "NO ACTION", "NO ACTION"]],
    indexes: [
      ["collections_one_default", 1, "c", 1, ["owner_id"]],
      ["collections_owner_name_key_unique", 1, "c", 0, ["owner_id", "name_key"]],
      ["sqlite_autoindex_collections_1", 1, "pk", 0, ["id"]],
    ],
  },
  labels: {
    columns: [
      ["code", "TEXT", 1, 1],
      ["minted_by", "TEXT", 1, 0],
      ["minted_at", "INTEGER", 1, 0],
      ["copy_id", "TEXT", 0, 0],
      ["bound_at", "INTEGER", 0, 0],
      ["sheet_id", "TEXT", 0, 0],
      ["retired_at", "INTEGER", 0, 0],
    ],
    foreignKeys: [
      ["copy_id", "copies", "id", "NO ACTION", "NO ACTION"],
      ["minted_by", "members", "id", "NO ACTION", "NO ACTION"],
    ],
    indexes: [
      ["labels_copy_id_idx", 0, "c", 0, ["copy_id"]],
      ["labels_one_live_per_copy", 1, "c", 1, ["copy_id"]],
      ["sqlite_autoindex_labels_1", 1, "pk", 0, ["code"]],
    ],
  },
  events: {
    // The one key not declared at table level: AUTOINCREMENT needs a column-level INTEGER PRIMARY KEY, which reports notnull 0.
    columns: [
      ["id", "INTEGER", 0, 1],
      ["copy_id", "TEXT", 1, 0],
      ["at", "INTEGER", 1, 0],
      ["actor_id", "TEXT", 1, 0],
      ["type", "TEXT", 1, 0],
      ["subject_member_id", "TEXT", 0, 0],
      ["subject_person_id", "TEXT", 0, 0],
    ],
    foreignKeys: [
      ["actor_id", "members", "id", "NO ACTION", "NO ACTION"],
      ["copy_id", "copies", "id", "NO ACTION", "NO ACTION"],
      ["subject_member_id", "members", "id", "NO ACTION", "NO ACTION"],
      ["subject_person_id", "people", "id", "NO ACTION", "NO ACTION"],
    ],
    indexes: [
      ["events_actor_id_type_idx", 0, "c", 0, ["actor_id", "type"]],
      ["events_copy_id_id_idx", 0, "c", 0, ["copy_id", "id"]],
    ],
  },
  people: {
    columns: [
      ["id", "TEXT", 1, 1],
      ["created_by", "TEXT", 1, 0],
      ["name", "TEXT", 1, 0],
      ["name_key", "TEXT", 1, 0],
      ["linked_member_id", "TEXT", 0, 0],
      ["created_at", "INTEGER", 1, 0],
      ["linked_at", "INTEGER", 0, 0],
    ],
    foreignKeys: [
      ["created_by", "members", "id", "NO ACTION", "NO ACTION"],
      ["linked_member_id", "members", "id", "NO ACTION", "NO ACTION"],
    ],
    indexes: [
      ["people_creator_name_key_unique", 1, "c", 0, ["created_by", "name_key"]],
      ["people_linked_member_id_idx", 0, "c", 0, ["linked_member_id"]],
      ["sqlite_autoindex_people_1", 1, "pk", 0, ["id"]],
    ],
  },
  book_lookups: {
    columns: [
      ["isbn", "TEXT", 1, 1],
      ["title", "TEXT", 1, 0],
      ["authors", "TEXT", 1, 0],
      ["cover_url", "TEXT", 0, 0],
      ["source", "TEXT", 1, 0],
      ["fetched_at", "INTEGER", 1, 0],
    ],
    foreignKeys: [],
    indexes: [["sqlite_autoindex_book_lookups_1", 1, "pk", 0, ["isbn"]]],
  },
};

test("migrations created the tables", async () => {
  for (const [table, expected] of Object.entries(expectedShape)) {
    const columns = await env.DB.prepare(
      "select name, type, \"notnull\", pk from pragma_table_info(?) order by cid",
    )
      .bind(table)
      .all<{ name: string; type: string; notnull: number; pk: number }>();
    expect(
      columns.results.map((c) => [c.name, c.type, c.notnull, c.pk]),
      `${table} columns`,
    ).toEqual(expected.columns);

    const fks = await env.DB.prepare('select "from", "table", "to", on_update, on_delete from pragma_foreign_key_list(?) order by "from"')
      .bind(table)
      .all<{ from: string; table: string; to: string; on_update: string; on_delete: string }>();
    expect(
      fks.results.map((f) => [f.from, f.table, f.to, f.on_update, f.on_delete]),
      `${table} foreign keys`,
    ).toEqual(expected.foreignKeys);

    const list = await env.DB.prepare('select name, "unique", origin, partial from pragma_index_list(?) order by name')
      .bind(table)
      .all<{ name: string; unique: number; origin: string; partial: number }>();
    const indexes: [string, number, string, number, string[]][] = [];
    for (const i of list.results) {
      const cols = await env.DB.prepare("select name from pragma_index_info(?) order by seqno")
        .bind(i.name)
        .all<{ name: string }>();
      indexes.push([i.name, i.unique, i.origin, i.partial, cols.results.map((c) => c.name)]);
    }
    expect(indexes, `${table} indexes`    ).toEqual(expected.indexes);
  }
});

// drizzle-kit's db:check tracks indexes by name only, so a changed predicate or column list would pass it unseen.
// Pinning the SQL itself, whitespace collapsed, is what catches schema.ts and the migrations drifting apart there.
const expectedIndexSql: Record<string, string> = {
  books_isbn_unique: "CREATE UNIQUE INDEX `books_isbn_unique` ON `books` (`isbn`)",
  collections_one_default:
    'CREATE UNIQUE INDEX `collections_one_default` ON `collections` (`owner_id`) WHERE "collections"."is_default" = 1',
  collections_owner_name_key_unique:
    "CREATE UNIQUE INDEX `collections_owner_name_key_unique` ON `collections` (`owner_id`,`name_key`)",
  copies_collection_id_idx: "CREATE INDEX `copies_collection_id_idx` ON `copies` (`collection_id`)",
  copies_holder_member_id_idx: "CREATE INDEX `copies_holder_member_id_idx` ON `copies` (`holder_member_id`)",
  copies_holder_person_id_idx: "CREATE INDEX `copies_holder_person_id_idx` ON `copies` (`holder_person_id`)",
  copies_owner_id_idx: "CREATE INDEX `copies_owner_id_idx` ON `copies` (`owner_id`)",
  events_actor_id_type_idx: "CREATE INDEX `events_actor_id_type_idx` ON `events` (`actor_id`,`type`)",
  events_copy_id_id_idx: "CREATE INDEX `events_copy_id_id_idx` ON `events` (`copy_id`,`id`)",
  people_creator_name_key_unique:
    "CREATE UNIQUE INDEX `people_creator_name_key_unique` ON `people` (`created_by`,`name_key`)",
  people_linked_member_id_idx: "CREATE INDEX `people_linked_member_id_idx` ON `people` (`linked_member_id`)",
  labels_copy_id_idx: "CREATE INDEX `labels_copy_id_idx` ON `labels` (`copy_id`)",
  labels_one_live_per_copy:
    'CREATE UNIQUE INDEX `labels_one_live_per_copy` ON `labels` (`copy_id`) WHERE "labels"."retired_at" is null and "labels"."copy_id" is not null',
};

test("every created index has exactly this SQL, predicate and uniqueness included", async () => {
  const { results } = await env.DB.prepare(
    "select name, sql from sqlite_master where type = 'index' and sql is not null order by name",
  ).all<{ name: string; sql: string }>();
  expect(Object.fromEntries(results.map((r) => [r.name, r.sql.replace(/\s+/g, " ").trim()]))).toEqual(expectedIndexSql);
});

test("the database holds exactly these tables", async () => {
  const { results } = await env.DB.prepare(
    "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like 'd1_%' and name not like '_cf_%' order by name",
  ).all<{ name: string }>();
  expect(results.map((t) => t.name)).toEqual(Object.keys(expectedShape).sort());
});

test("events is created with AUTOINCREMENT, so ids are never reused", async () => {
  const row = await env.DB.prepare("select sql from sqlite_master where type = 'table' and name = 'events'").first<{
    sql: string;
  }>();
  expect(row!.sql).toContain("AUTOINCREMENT");
});

test("books: many NULL isbns coexist, a repeated isbn is refused", async () => {
  await resetDatabase(env.DB);
  const insert = (id: string, isbn: string | null) =>
    env.DB.prepare("insert into books (id, isbn, title, authors, created_at) values (?, ?, 'T', '[]', 1)").bind(id, isbn);
  await env.DB.batch([insert("n1", null), insert("n2", null), insert("i1", "9780000000002")]);
  await expect(insert("i2", "9780000000002").run()).rejects.toThrow(/UNIQUE/);
  await resetDatabase(env.DB);
});

const insertMember = (id: string) =>
  env.DB.prepare("insert into members (id, name, email, created_at) values (?, ?, ?, 1)").bind(id, id, `${id}@example.com`);
const insertCollection = (id: string, owner: string, nameKey: string, isDefault: number) =>
  env.DB.prepare(
    "insert into collections (id, owner_id, name, name_key, is_default, created_at) values (?, ?, ?, ?, ?, 1)",
  ).bind(id, owner, nameKey, nameKey, isDefault);

test("a second default for one owner is refused; defaults for two owners coexist", async () => {
  await resetDatabase(env.DB);
  await env.DB.batch([insertMember("m1"), insertMember("m2"), insertCollection("c1", "m1", "a", 1), insertCollection("c2", "m2", "a", 1), insertCollection("c3", "m1", "b", 0)]);
  await expect(insertCollection("c4", "m1", "c", 1).run()).rejects.toThrow(/UNIQUE/);
  await resetDatabase(env.DB);
});

test("names clash per owner by key, not across owners", async () => {
  await resetDatabase(env.DB);
  await env.DB.batch([insertMember("m1"), insertMember("m2"), insertCollection("c1", "m1", "beach", 0), insertCollection("c2", "m2", "beach", 0)]);
  await expect(insertCollection("c3", "m1", "beach", 0).run()).rejects.toThrow(/UNIQUE/);
  await resetDatabase(env.DB);
});

test("me is null when signed out", async () => {
  const res = await exports.default.fetch("https://books.test/api/me");
  expect(await res.json()).toEqual({ member: null });
});

test("login redirects to Google with our client id", async () => {
  const res = await exports.default.fetch("https://books.test/auth/login?returnTo=/b/abc", { redirect: "manual" });
  expect(res.status).toBe(302);
  const to = new URL(res.headers.get("location")!);
  expect(to.hostname).toBe("accounts.google.com");
  expect(to.searchParams.get("client_id")).toBe("test-client");
});

test("logout by GET is not allowed", async () => {
  const res = await exports.default.fetch("https://books.test/auth/logout");
  expect(res.status).toBe(404);
});

test("me and login are marked no-store", async () => {
  const me = await exports.default.fetch("https://books.test/api/me");
  expect(me.headers.get("cache-control")).toBe("no-store");
  const login = await exports.default.fetch("https://books.test/auth/login", { redirect: "manual" });
  expect(login.headers.get("cache-control")).toBe("no-store");
});

test("a callback without a login cookie is refused as failed, uncached", async () => {
  const res = await exports.default.fetch("https://books.test/auth/callback?code=x&state=y", { redirect: "manual" });
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/?refused=failed");
  expect(res.headers.get("cache-control")).toBe("no-store");
});

test("logout without a session answers 204, uncached", async () => {
  const res = await exports.default.fetch("https://books.test/auth/logout", { method: "POST" });
  expect(res.status).toBe(204);
  expect(res.headers.get("cache-control")).toBe("no-store");
});

// ---- routes ----

const SITE = "https://books.test";
const natalie = { provider: "google" as const, subject: "natalie", email: "natalie@example.com", name: "Natalie", pictureUrl: null, emailVerified: true };

// An env whose DB binding fails as `how` says: every use, or only batch.
function brokenEnv(how: "all" | "batch"): Env {
  const real = env.DB;
  const db = new Proxy(real, {
    get(target, prop) {
      if (how === "all" || prop === "batch") return () => { throw new Error("secret-detail: the database is on fire"); };
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  return { ...env, DB: db } as Env;
}
const call = (path: string, init: RequestInit = {}, e: Env = env) => app.request(`${SITE}${path}`, init, e);
const post = (path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: "POST", headers: { cookie, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => resetDatabase(env.DB));
afterEach(async () => {
  expect(await invariantViolations(env.DB)).toEqual([]);
});

test.each([
  ["POST", "/api/labels"],
  ["GET", "/api/books/lookup?isbn=9780306406157"],
  ["POST", "/api/copies"],
  ["POST", "/api/labels/t7k2q9xzmb/claim"],
  ["POST", "/api/copies/x/return"],
])("%s %s signed out is 401", async (method, path) => {
  const res = await call(path, { method });
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ rejected: "signed-out" });
});

test("a body that is not JSON, or not an object, is 400", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  for (const path of ["/api/labels", "/api/copies"]) {
    for (const raw of ["not json", "[1]", "null", "7", ""]) {
      const res = await call(path, { method: "POST", headers: { cookie }, body: raw });
      expect(res.status, `${path} ${raw}`).toBe(400);
      expect(await res.json()).toEqual({ rejected: "invalid" });
    }
  }
});

test("when the database is down, a member route is 503, not 401", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const e = brokenEnv("all");
  const res = await call("/api/labels", { method: "POST", headers: { cookie }, body: JSON.stringify({ count: 1 }) }, e);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ rejected: "unavailable" });
  const view = await call("/api/labels/t7k2q9xzmb", {}, e);
  expect(view.status).toBe(503);
});

test("when the database is down, /api/me is 503 and /api/health still answers", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const e = brokenEnv("all");
  const me = await call("/api/me", { headers: { cookie } }, e);
  expect(me.status).toBe(503);
  expect(await me.json()).toEqual({ rejected: "unavailable" });
  const health = await call("/api/health", { headers: { cookie } }, e);
  expect(health.status).toBe(200);
});

test("/api/me names the signed-in member", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const res = await call("/api/me", { headers: { cookie } });
  expect(await res.json()).toMatchObject({ member: { name: "Natalie", email: "natalie@example.com" } });
});

test("an unexpected error is 503 with no detail", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const res = await call("/api/labels", { method: "POST", headers: { cookie }, body: JSON.stringify({ count: 1 }) }, brokenEnv("batch"));
  expect(res.status).toBe(503);
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({ rejected: "unavailable" });
  expect(text).not.toContain("secret-detail");
  expect(res.headers.get("cache-control")).toBe("no-store");
});

test("every /api answer is no-store", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const answers = [
    await call("/api/health"),
    await call("/api/me"),
    await call("/api/labels/t7k2q9xzmb"),
    await call("/api/labels", { method: "POST" }),
    await post("/api/labels", cookie, { count: 1 }),
    await post("/api/labels", cookie, { count: 0 }),
    await post("/api/labels", cookie, undefined, { origin: "https://evil.example" }),
    await call("/api/books/lookup", { headers: { cookie } }),
    await call("/api/nothing-here"),
  ];
  for (const res of answers) expect(res.headers.get("cache-control")).toBe("no-store");
});

test("a rejection becomes its status; a lookup that knows nothing is null", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  expect((await post("/api/labels", cookie, { count: 0 })).status).toBe(400);
  expect((await post("/api/labels/t7k2q9xzmb/claim", cookie)).status).toBe(404);
  expect((await post("/api/copies", cookie, { code: "t7k2q9xzmb", title: "T", authors: ["A"] })).status).toBe(404);
  expect((await call("/api/books/lookup", { headers: { cookie } })).status).toBe(400);

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 404 }));
  try {
    const res = await call("/api/books/lookup?isbn=9780306406157", { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ book: null });
  } finally {
    fetchSpy.mockRestore();
  }
});

test("a label in use is 409", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const minted = (await (await post("/api/labels", cookie, { count: 1 })).json()) as { labels: { code: string }[] };
  const code = minted.labels[0].code;
  const body = { code, title: "T", authors: ["A"] };
  expect((await post("/api/copies", cookie, body)).status).toBe(200);
  expect((await post("/api/copies", cookie, body)).status).toBe(409);
});

describe("same-site check", () => {
  test.each<[Record<string, string>, number]>([
    [{ origin: "https://evil.example" }, 403],
    [{ origin: "https://other.waffle.haus" }, 403], // a sibling site
    [{ origin: "null" }, 403],
    [{ origin: "https://other.books.test" }, 403],
    [{ origin: "https://books.test.evil.example" }, 403],
    [{ origin: "https://books.test:8443" }, 403],
    [{ origin: "http://books.test" }, 403],
    [{ "sec-fetch-site": "same-site" }, 403],
    [{ "sec-fetch-site": "cross-site" }, 403],
    [{ origin: "https://books.test", "sec-fetch-site": "same-origin" }, 200],
    [{}, 200], // not a browser
  ])("a claim with headers %j is %s, and a refused one records nothing", async (headers, status) => {
    const { cookie } = await signInAs(env.DB, natalie);
    const robin = await signInAs(env.DB, { ...natalie, subject: "robin", email: "robin@example.com", name: "Robin" });
    const minted = (await (await post("/api/labels", cookie, { count: 1 })).json()) as { labels: { code: string }[] };
    const code = minted.labels[0].code;
    await post("/api/copies", cookie, { code, title: "T", authors: ["A"] });

    const res = await post(`/api/labels/${code}/claim`, robin.cookie, undefined, headers);
    expect(res.status).toBe(status);
    if (status === 403) expect(await res.json()).toEqual({ rejected: "not-allowed" });

    const events = await env.DB.prepare("select type from events order by id").all<{ type: string }>();
    expect(events.results.map((e) => e.type)).toEqual(status === 200 ? ["added", "labelled", "claimed"] : ["added", "labelled"]);
  });

  test("the same check covers POST /auth/logout", async () => {
    const { cookie } = await signInAs(env.DB, natalie);
    const refused = await call("/auth/logout", { method: "POST", headers: { cookie, origin: "https://evil.example" } });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ rejected: "not-allowed" });
    const still = await call("/api/me", { headers: { cookie } });
    expect(((await still.json()) as { member: unknown }).member).not.toBeNull();
    const done = await call("/auth/logout", { method: "POST", headers: { cookie } });
    expect(done.status).toBe(204);
  });

  test("a GET is never refused by the same-site check", async () => {
    for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }] as Record<string, string>[]) {
      const res = await call("/api/health", { headers });
      expect(res.status).toBe(200);
    }
  });
});

// ---- fix round 1 ----

const ISBN = "9798855427974";
const stubOpenLibrary = (body: unknown) => {
  const urls: string[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch);
  return { urls, restore: () => spy.mockRestore() };
};

test("lookup finds a book; add by ISBN saves it; add by ISBN that nobody knows is 404 book-not-found", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const minted = (await (await post("/api/labels", cookie, { count: 2 })).json()) as { labels: { code: string }[] };
  const stub = stubOpenLibrary(found);
  try {
    const res = await call(`/api/books/lookup?isbn=${ISBN}`, { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { book: { title: string } }).book.title).toContain("Guy She Was Interested in");

    const added = await post("/api/copies", cookie, { code: minted.labels[0].code, isbn: ISBN });
    expect(added.status).toBe(200);
    expect(((await added.json()) as { book: { title: string } }).book.title).toContain("Guy She Was Interested in");
  } finally {
    stub.restore();
  }
  const miss = stubOpenLibrary({});
  try {
    // 9780306406157 is not cached by the lookups above.
    const res = await post("/api/copies", cookie, { code: minted.labels[1].code, isbn: "9780306406157" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ rejected: "book-not-found" });
  } finally {
    miss.restore();
  }
});

const withKey = { ...env, GOOGLE_BOOKS_API_KEY: "test-key" } as Env;
const lookupBody = async (e: Env) => {
  const { cookie } = await signInAs(env.DB, natalie);
  const res = await call(`/api/books/lookup?isbn=${ISBN}`, { headers: { cookie } }, e);
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
};
// Answers Open Library with `open` and Google Books with `google`, recording the URLs and Google's key header.
const stubBoth = (open: unknown, google: unknown) => {
  const urls: string[] = [];
  const keys: (string | null)[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("googleapis.com")) keys.push(new Headers(init?.headers).get("x-goog-api-key"));
    return new Response(JSON.stringify(url.includes("googleapis.com") ? google : open), { status: 200 });
  }) as typeof fetch);
  return { urls, keys, restore: () => spy.mockRestore() };
};
const googleOnly = (urls: string[]) => urls.filter((u) => u.includes("googleapis.com"));

test("lookup miss with no key (the pinned empty one) never asks Google", async () => {
  const stub = stubBoth({}, googleFound);
  try {
    expect(await lookupBody(env)).toEqual({ book: null });
    expect(googleOnly(stub.urls)).toEqual([]);
  } finally {
    stub.restore();
  }
});

test("lookup miss with a key: Google's book is answered with its cover, saved as google-books, and the key stays out of it", async () => {
  const stub = stubBoth({}, googleFound);
  try {
    const body = await lookupBody(withKey);
    expect(Object.keys(body)).toEqual(["book"]);
    expect(body.book).toMatchObject({
      isbn: ISBN,
      title: googleFound.items[0].volumeInfo.title,
      coverUrl: expect.stringMatching(/^https:\/\/books\.google\.com\//),
    });
    expect(JSON.stringify(body)).not.toContain("test-key");
    const google = googleOnly(stub.urls);
    expect(google).toHaveLength(1);
    expect(google[0]).not.toContain("test-key");
    expect(stub.keys).toEqual(["test-key"]);
    const stored = (await env.DB.prepare("select source, cover_url from book_lookups").all()).results;
    expect(stored).toEqual([{ source: "google-books", cover_url: expect.stringContaining("books.google.com") }]);
    expect(JSON.stringify(stored)).not.toContain("test-key");
  } finally {
    stub.restore();
  }
});

test("lookup hit with a key never asks Google", async () => {
  const stub = stubBoth(found, googleFound);
  try {
    const body = await lookupBody(withKey);
    expect((body.book as { title: string }).title).toContain("Guy She Was Interested in");
    expect(googleOnly(stub.urls)).toEqual([]);
  } finally {
    stub.restore();
  }
});

test.each([
  ["cross-site", 403],
  ["same-site", 403],
  ["same-origin", 200],
  ["none", 200],
  [null, 200],
])("lookup with Sec-Fetch-Site %s is %s, and a refusal makes no outbound request", async (site, status) => {
  const { cookie } = await signInAs(env.DB, natalie);
  const stub = stubOpenLibrary({});
  try {
    const headers: Record<string, string> = { cookie };
    if (site) headers["sec-fetch-site"] = site;
    const res = await call(`/api/books/lookup?isbn=${ISBN}`, { headers });
    expect(res.status).toBe(status);
    if (status === 403) {
      expect(await res.json()).toEqual({ rejected: "not-allowed" });
      expect(stub.urls).toEqual([]);
    } else {
      expect(stub.urls).toHaveLength(1);
    }
  } finally {
    stub.restore();
  }
});

test("an error on an encoded /api path is still 503 JSON", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const res = await call("/%61pi/labels", { method: "POST", headers: { cookie }, body: JSON.stringify({ count: 1 }) }, brokenEnv("batch"));
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ rejected: "unavailable" });
});

test("an unknown /api path is 404 JSON, no-store", async () => {
  for (const path of ["/api/nothing-here", "/api"]) {
    const res = await call(path);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ rejected: "not-found" });
  }
});

test("a JSON body over 16 KB is 400 invalid, whether declared or discovered while reading", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const big = JSON.stringify({ count: 1, pad: "x".repeat(16 * 1024) });
  const declared = await call("/api/labels", { method: "POST", headers: { cookie, "content-length": String(big.length) }, body: big });
  expect(declared.status).toBe(400);
  expect(await declared.json()).toEqual({ rejected: "invalid" });

  // No Content-Length: a stream, so only reading can tell.
  const chunk = new TextEncoder().encode("x".repeat(4096));
  const streamed = new ReadableStream({
    start(ctl) { for (let i = 0; i < 8; i++) ctl.enqueue(chunk); ctl.close(); },
  });
  const res = await app.request(`${SITE}/api/labels`, { method: "POST", headers: { cookie }, body: streamed, duplex: "half" } as RequestInit, env);
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ rejected: "invalid" });
  const ok = await post("/api/labels", cookie, { count: 1 });
  expect(ok.status).toBe(200);
});

// ---- collections, shelves, holding, labelling, import ----

const sam = { ...natalie, subject: "sam", email: "sam@example.com", name: "Sam" };
const get = (path: string, cookie: string) => call(path, { headers: { cookie } });
const send = (method: string, path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) =>
  call(path, { method, headers: { cookie, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

const EVERY_NEW_ROUTE: [string, string][] = [
  ["GET", "/api/collections/mine"],
  ["POST", "/api/collections"],
  ["PATCH", "/api/collections/x"],
  ["DELETE", "/api/collections/x"],
  ["POST", "/api/collections/x/default"],
  ["GET", "/api/collections/x"],
  ["GET", "/api/members"],
  ["GET", "/api/members/x/collections"],
  ["GET", "/api/holding"],
  ["GET", "/api/me/stats"],
  ["GET", "/api/copies/candidates?isbn=9780306406157"],
  ["GET", "/api/copies/x"],
  ["POST", "/api/copies/x/move"],
  ["POST", "/api/copies/x/label"],
  ["POST", "/api/copies/x/relabel"],
  ["POST", "/api/imports"],
  ["GET", "/api/labels/sheets"],
  ["GET", "/api/labels/sheets/x"],
  ["POST", "/api/copies/x/lend"],
  ["POST", "/api/copies/x/request"],
  ["POST", "/api/copies/x/withdraw"],
  ["POST", "/api/copies/x/decline"],
  ["POST", "/api/copies/x/give"],
  ["POST", "/api/copies/x/approve"],
  ["POST", "/api/copies/x/release"],
  ["GET", "/api/people"],
  ["POST", "/api/people/x/rename"],
  ["POST", "/api/people/x/link"],
  ["GET", "/api/requests"],
  ["POST", "/api/labels/t7k2q9xzmb/adopt"],
];

test.each(EVERY_NEW_ROUTE)("%s %s signed out is 401", async (method, path) => {
  const res = await call(path, { method });
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ rejected: "signed-out" });
});

test.each(EVERY_NEW_ROUTE)("%s %s with a removed member's session is 401 and shows no collection names", async (method, path) => {
  const { cookie } = await signInAs(env.DB, natalie);
  await send("POST", "/api/collections", cookie, { name: "Beach house" });
  await env.DB.prepare("update members set removed_at = 1").run();
  const res = await send(method, path, cookie, method === "GET" ? undefined : {});
  expect(res.status).toBe(401);
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({ rejected: "signed-out" });
  expect(text).not.toContain("Beach");
});

test("a name clash is 409 name-taken", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  expect((await send("POST", "/api/collections", cookie, { name: "Beach house" })).status).toBe(200);
  const clash = await send("POST", "/api/collections", cookie, { name: " beach HOUSE " });
  expect(clash.status).toBe(409);
  expect(await clash.json()).toEqual({ rejected: "name-taken" });
  const other = (await (await send("POST", "/api/collections", cookie, { name: "Attic" })).json()) as { id: string };
  const rename = await send("PATCH", `/api/collections/${other.id}`, cookie, { name: "Beach house" });
  expect(rename.status).toBe(409);
});

// Everything a state-changing route needs, so a same-site control can prove each write really succeeds.
async function writeFixture() {
  const nat = await signInAs(env.DB, natalie);
  const json = async <T>(res: Response) => (await res.json()) as T;
  await send("POST", "/api/imports", nat.cookie, { rows: [{ title: "Loose", authors: ["L"], isbn: null, addedOn: null }] }); // makes the default
  const spare = await json<{ id: string }>(await send("POST", "/api/collections", nat.cookie, { name: "Spare" })); // empty, not default
  const { labels } = await json<{ labels: { code: string }[] }>(await send("POST", "/api/labels", nat.cookie, { count: 4 }));
  const [labelled, forLoose, forNew, forHome] = labels.map((l) => l.code);
  const home = await json<{ copyId: string }>(await send("POST", "/api/copies", nat.cookie, { code: labelled, title: "Shelved", authors: ["S"] }));
  const loose = (await env.DB.prepare("select id from copies where id <> ?").bind(home.copyId).first<{ id: string }>())!.id;
  return { cookie: nat.cookie, spare: spare.id, home: home.copyId, loose, codes: { labelled, forLoose, forNew, forHome } };
}
const snapshot = async () =>
  JSON.stringify(await Promise.all(["collections", "copies", "labels", "events", "books"].map(async (t) =>
    (await env.DB.prepare(`select * from ${t} order by 1, 2`).all()).results)));

type Write = [string, (f: Awaited<ReturnType<typeof writeFixture>>) => { method: string; path: string; body?: unknown }];
const WRITES: Write[] = [
  ["POST /api/collections", () => ({ method: "POST", path: "/api/collections", body: { name: "Fresh" } })],
  ["PATCH /api/collections/:id", (f) => ({ method: "PATCH", path: `/api/collections/${f.spare}`, body: { name: "Renamed" } })],
  ["DELETE /api/collections/:id", (f) => ({ method: "DELETE", path: `/api/collections/${f.spare}` })],
  ["POST /api/collections/:id/default", (f) => ({ method: "POST", path: `/api/collections/${f.spare}/default` })],
  ["POST /api/copies/:id/move", (f) => ({ method: "POST", path: `/api/copies/${f.home}/move`, body: { collectionId: f.spare } })],
  ["POST /api/copies/:id/label", (f) => ({ method: "POST", path: `/api/copies/${f.loose}/label`, body: { code: f.codes.forLoose } })],
  ["POST /api/copies/:id/relabel", (f) => ({ method: "POST", path: `/api/copies/${f.home}/relabel`, body: { code: f.codes.forHome, replacing: f.codes.labelled } })],
  ["POST /api/copies", (f) => ({ method: "POST", path: "/api/copies", body: { code: f.codes.forNew, title: "Another", authors: ["A"], collectionId: f.spare } })],
  ["POST /api/imports", (f) => ({ method: "POST", path: "/api/imports", body: { collectionId: f.spare, rows: [{ title: "Imported", authors: [], isbn: null, addedOn: null }] } })],
  ["POST /api/copies/:id/lend", (f) => ({ method: "POST", path: `/api/copies/${f.home}/lend`, body: { to: { name: "Sarah" } } })],
  ["POST /api/copies/:id/release", (f) => ({ method: "POST", path: `/api/copies/${f.home}/release` })],
];

test.each(WRITES)("%s from another site is 403 and changes nothing, where the same request from this site succeeds", async (_name, build) => {
  const f = await writeFixture();
  const req = build(f);
  const before = await snapshot();
  for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }] as Record<string, string>[]) {
    const res = await send(req.method, req.path, f.cookie, req.body, headers);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ rejected: "not-allowed" });
    expect(await snapshot()).toBe(before);
  }
  const control = await send(req.method, req.path, f.cookie, req.body, { origin: SITE });
  expect(control.status).toBe(200);
  expect(await snapshot()).not.toBe(before);
});

test("lend answers the copy lent; a malformed target is 400 invalid; a lend by someone else is 403", async () => {
  const f = await writeFixture();
  for (const body of [{}, { to: 5 }, { to: null }, { to: { member: 5 } }, { to: { name: "" } }, { to: { name: "A", member: "B" } }]) {
    const res = await send("POST", `/api/copies/${f.home}/lend`, f.cookie, body);
    expect(res.status, JSON.stringify(body)).toBe(400);
    expect(await res.json()).toEqual({ rejected: "invalid" });
  }
  const other = await signInAs(env.DB, sam);
  const refused = await send("POST", `/api/copies/${f.home}/lend`, other.cookie, { to: { name: "Sarah" } });
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual({ rejected: "not-allowed" });
  expect((await send("POST", "/api/copies/nope/lend", f.cookie, { to: { name: "Sarah" } })).status).toBe(404);
  const res = await send("POST", `/api/copies/${f.home}/lend`, f.cookie, { to: { member: other.member.id } });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ copyId: f.home, holder: { kind: "member", person: { id: other.member.id } } });
});

test("people routes: list, rename, link, and open requests; a malformed body is 400", async () => {
  const f = await writeFixture();
  const lent = await send("POST", `/api/copies/${f.home}/lend`, f.cookie, { to: { name: "Sarah" } });
  expect(lent.status).toBe(200);
  const listed = (await (await send("GET", "/api/people", f.cookie)).json()) as { people: { id: string; name: string }[] };
  expect(listed.people.map((p) => p.name)).toEqual(["Sarah"]);
  const id = listed.people[0].id;
  for (const body of [{}, { name: 5 }, { name: null }]) {
    expect((await send("POST", `/api/people/${id}/rename`, f.cookie, body)).status).toBe(400);
  }
  for (const body of [{}, { member: 5 }, { member: null }]) {
    expect((await send("POST", `/api/people/${id}/link`, f.cookie, body)).status).toBe(400);
  }
  const renamed = await send("POST", `/api/people/${id}/rename`, f.cookie, { name: "Sally" });
  expect(renamed.status).toBe(200);
  expect(await renamed.json()).toMatchObject({ id, name: "Sally" });
  const other = await signInAs(env.DB, sam);
  expect((await send("POST", `/api/people/${id}/rename`, other.cookie, { name: "X" })).status).toBe(404);
  expect((await send("POST", `/api/people/${id}/link`, other.cookie, { member: other.member.id })).status).toBe(403);
  const linked = await send("POST", `/api/people/${id}/link`, f.cookie, { member: other.member.id });
  expect(linked.status).toBe(200);
  expect(await linked.json()).toMatchObject({ linked: { id: other.member.id }, holding: [] });
  const requests = await send("GET", "/api/requests", f.cookie);
  expect(await requests.json()).toEqual({ requests: [] });
});

test("request, withdraw and decline answer the copy, with no body needed", async () => {
  const f = await writeFixture();
  const other = await signInAs(env.DB, sam);
  expect((await send("POST", `/api/labels/${f.codes.labelled}/claim`, other.cookie)).status).toBe(200);
  const asked = await send("POST", `/api/copies/${f.home}/request`, other.cookie);
  expect(asked.status).toBe(200);
  expect(await asked.json()).toMatchObject({ copyId: f.home, request: { by: { id: other.member.id } } });
  expect((await send("POST", `/api/copies/${f.home}/decline`, other.cookie)).status).toBe(403);
  const declined = await send("POST", `/api/copies/${f.home}/decline`, f.cookie);
  expect(declined.status).toBe(200);
  expect(await declined.json()).toMatchObject({ request: null });
  expect((await send("POST", `/api/copies/${f.home}/request`, other.cookie)).status).toBe(200);
  const withdrawn = await send("POST", `/api/copies/${f.home}/withdraw`, other.cookie);
  expect(withdrawn.status).toBe(200);
  expect(await withdrawn.json()).toMatchObject({ request: null });
  expect((await send("POST", "/api/copies/nope/withdraw", other.cookie)).status).toBe(404);
});

test("give answers the copy given; a target that is not a string is 400 invalid; a give by someone else is 403", async () => {
  const f = await writeFixture();
  const other = await signInAs(env.DB, sam);
  for (const body of [{}, { to: 5 }, { to: null }, { to: { member: other.member.id } }]) {
    const res = await send("POST", `/api/copies/${f.home}/give`, f.cookie, body);
    expect(res.status, JSON.stringify(body)).toBe(400);
    expect(await res.json()).toEqual({ rejected: "invalid" });
  }
  expect((await send("POST", `/api/copies/${f.home}/give`, other.cookie, { to: other.member.id })).status).toBe(403);
  expect((await send("POST", "/api/copies/nope/give", f.cookie, { to: other.member.id })).status).toBe(404);
  const res = await send("POST", `/api/copies/${f.home}/give`, f.cookie, { to: other.member.id });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ copyId: f.home, owner: { id: other.member.id }, home: true });
});

test("approve, release and adopt answer the copy, with no body needed", async () => {
  const f = await writeFixture();
  const other = await signInAs(env.DB, sam);
  expect((await send("POST", `/api/labels/${f.codes.labelled}/claim`, other.cookie)).status).toBe(200);
  expect((await send("POST", `/api/copies/${f.home}/request`, other.cookie)).status).toBe(200);
  expect((await send("POST", `/api/copies/${f.home}/approve`, other.cookie)).status).toBe(403);
  const approved = await send("POST", `/api/copies/${f.home}/approve`, f.cookie);
  expect(approved.status).toBe(200);
  expect(await approved.json()).toMatchObject({ copyId: f.home, owner: { id: other.member.id }, request: null });
  expect((await send("POST", `/api/copies/${f.home}/release`, f.cookie)).status).toBe(403);
  const released = await send("POST", `/api/copies/${f.home}/release`, other.cookie);
  expect(released.status).toBe(200);
  expect(await released.json()).toMatchObject({ copyId: f.home, owner: null, collection: null });
  const adopted = await send("POST", `/api/labels/${f.codes.labelled}/adopt`, f.cookie);
  expect(adopted.status).toBe(200);
  expect(await adopted.json()).toMatchObject({ copyId: f.home, code: f.codes.labelled, owner: { name: "Natalie" }, home: true });
  expect((await send("POST", "/api/copies/nope/release", f.cookie)).status).toBe(404);
  expect((await send("POST", "/api/labels/t7k2q9xzmb/adopt", f.cookie)).status).toBe(404);
});

test("POST /api/copies without a code adds an unlabelled copy", async () => {
  const f = await writeFixture();
  const copyId = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const body = { copyId, title: "T", authors: ["A"] };
  const res = await send("POST", "/api/copies", f.cookie, body);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ copyId, code: null });
  const again = await send("POST", "/api/copies", f.cookie, body);
  expect(again.status).toBe(200);
  expect(await again.json()).toMatchObject({ copyId });
  expect((await send("POST", "/api/copies", f.cookie, { title: "T", authors: ["A"] })).status).toBe(400);
});

test("POST /api/copies without a code passes an ISBN, a collection and a title's scanned ISBN through", async () => {
  const f = await writeFixture();
  await env.DB.prepare("insert into books (id, isbn, title, authors, created_at) values ('dune', '9780441172719', 'Dune', '[]', 1)").run();
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const byIsbn = await send("POST", "/api/copies", f.cookie, { copyId: "7c9e6679-7425-40de-944b-e07fc1f90ae7", isbn: "9780441172719", collectionId: f.spare });
  expect(byIsbn.status).toBe(200);
  expect(await byIsbn.json()).toMatchObject({ code: null, collection: { id: f.spare }, book: { isbn: "9780441172719" } });
  const typed = await send("POST", "/api/copies", f.cookie, { copyId: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", title: "T2", authors: [], isbn: "9780141439587" });
  expect(typed.status).toBe(200);
  const again = await send("POST", "/api/copies", f.cookie, { copyId: "2b4e28ba-2fa1-41d2-883f-0016d3cca427", isbn: "9780141439587" });
  expect(await again.json()).toMatchObject({ copyId: "1b4e28ba-2fa1-41d2-883f-0016d3cca427" });
  expect((await send("POST", "/api/copies", f.cookie, { copyId: "3b4e28ba-2fa1-41d2-883f-0016d3cca427", title: "T", authors: [], isbn: "nope" })).status).toBe(400);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("move puts a copy in another of the owner's collections and answers without a code", async () => {
  const f = await writeFixture();
  const res = await send("POST", `/api/copies/${f.home}/move`, f.cookie, { collectionId: f.spare });
  expect(res.status).toBe(200);
  const view = (await res.json()) as { copyId: string; code: string | null; collection: { id: string } };
  expect(view).toMatchObject({ copyId: f.home, code: null, collection: { id: f.spare } });
  expect((await send("POST", `/api/copies/${f.home}/move`, f.cookie, { collectionId: 5 })).status).toBe(400);
});

test("label binds a code to an imported copy and answers with that code and no other", async () => {
  const f = await writeFixture();
  const res = await send("POST", `/api/copies/${f.loose}/label`, f.cookie, { code: f.codes.forLoose });
  expect(res.status).toBe(200);
  const text = await res.text();
  expect(JSON.parse(text)).toMatchObject({ copyId: f.loose, code: f.codes.forLoose });
  expect(text).not.toContain(f.codes.forNew);
  expect((await send("POST", `/api/copies/${f.loose}/label`, f.cookie, { code: 5 })).status).toBe(400);
});

test("POST /api/copies/:id/relabel replaces, and a body without replacing is 400", async () => {
  const f = await writeFixture();
  expect((await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: f.codes.forHome })).status).toBe(400);
  expect((await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: f.codes.forHome, replacing: 5 })).status).toBe(400);
  expect((await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: 5, replacing: f.codes.labelled })).status).toBe(400);
  expect((await send("POST", "/api/copies/nope/relabel", f.cookie, { code: f.codes.forHome, replacing: f.codes.labelled })).status).toBe(404);
  const res = await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: f.codes.forHome, replacing: f.codes.labelled });
  expect(res.status).toBe(200);
  const text = await res.text();
  expect(JSON.parse(text)).toMatchObject({ copyId: f.home, code: f.codes.forHome, ownerCode: f.codes.forHome });
  expect(text).not.toContain(f.codes.labelled);
  expect(await (await get(`/api/labels/${f.codes.labelled}`, f.cookie)).json()).toEqual({ kind: "retired" });
  const again = await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: f.codes.forNew, replacing: f.codes.labelled });
  expect(again.status).toBe(403);
  expect(await again.json()).toEqual({ rejected: "not-allowed" });
});

test("a cross-site relabel is 403", async () => {
  const f = await writeFixture();
  const before = await snapshot();
  const res = await send("POST", `/api/copies/${f.home}/relabel`, f.cookie, { code: f.codes.forHome, replacing: f.codes.labelled }, { "sec-fetch-site": "cross-site" });
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ rejected: "not-allowed" });
  expect(await snapshot()).toBe(before);
});

test("add takes a collectionId, and candidates finds an imported copy by isbn", async () => {
  const f = await writeFixture();
  const added = await send("POST", "/api/copies", f.cookie, { code: f.codes.forNew, title: "Another", authors: ["A"], collectionId: f.spare });
  expect(((await added.json()) as { collection: { id: string } }).collection.id).toBe(f.spare);
  const dune = "9780441172719";
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((async () => new Response(JSON.stringify(manyBooks), { status: 200 })) as typeof fetch);
  try {
    expect((await send("POST", "/api/imports", f.cookie, { rows: [{ title: "Dune", authors: ["Frank Herbert"], isbn: dune }] })).status).toBe(200);
  } finally {
    spy.mockRestore();
  }
  const res = await get(`/api/copies/candidates?isbn=${dune}`, f.cookie);
  expect(res.status).toBe(200);
  const found = (await res.json()) as { sameIsbn: { book: { title: string } } | null };
  expect(found.sameIsbn?.book.title).toBe("Dune");
  expect(await (await get("/api/copies/candidates?isbn=nope", f.cookie)).json()).toEqual({ rejected: "invalid" });
});

test("an id that fails the shape check is a JSON 404 before the ledger, even when a row has it", async () => {
  const f = await writeFixture();
  const owner = (await env.DB.prepare("select owner_id from copies where id = ?").bind(f.loose).first<{ owner_id: string }>())!.owner_id;
  await env.DB.prepare("insert into collections (id, owner_id, name, name_key, is_default, created_at) values ('legacy_id', ?, 'Legacy', 'legacy', 0, 0)").bind(owner).run();
  await env.DB.prepare("insert into copies (id, book_id, owner_id, holder_member_id, created_at, collection_id) select 'legacy_copy', book_id, owner_id, owner_id, 0, 'legacy_id' from copies where id = ?").bind(f.loose).run();
  for (const [method, path, body] of [
    ["GET", "/api/collections/legacy_id"], ["PATCH", "/api/collections/legacy_id", { name: "X" }], ["DELETE", "/api/collections/legacy_id"],
    ["POST", "/api/collections/legacy_id/default"], ["GET", "/api/copies/legacy_copy"],
    ["POST", "/api/copies/legacy_copy/move", { collectionId: "a".repeat(32) }], ["POST", "/api/copies/legacy_copy/label", { code: f.codes.forLoose }],
    ["POST", "/api/copies/legacy_copy/relabel", { code: f.codes.forHome, replacing: f.codes.labelled }],
  ] as [string, string, unknown?][]) {
    const res = await send(method, path, f.cookie, body);
    expect(res.status, `${method} ${path}`).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ rejected: "not-found" });
  }
  expect((await send("GET", "/api/collections/legacy_id", f.cookie)).status).toBe(404); // really there, just not reachable by that id
  await env.DB.prepare("delete from copies where id = 'legacy_copy'").run();
  await env.DB.prepare("delete from collections where id = 'legacy_id'").run();
});

test("GET /api/collections/:id dates only the viewer's own copies", async () => {
  const nat = await signInAs(env.DB, natalie);
  const s = await signInAs(env.DB, sam);
  const k = (await (await send("POST", "/api/collections", nat.cookie, { name: "Beach house" })).json()) as { id: string };
  await env.DB.batch([
    env.DB.prepare("insert into books (id, isbn, title, authors, cover_url, created_at) values ('b1', null, 'Sand', '[]', null, 0)"),
    env.DB.prepare("insert into copies (id, book_id, owner_id, holder_member_id, created_at, collection_id, added_at) values ('c1', 'b1', ?, ?, 5, ?, 7)")
      .bind(nat.member.id, nat.member.id, k.id),
  ]);
  const read = async (cookie: string) => ((await (await get(`/api/collections/${k.id}`, cookie)).json()) as { items: { addedAt: number | null }[] }).items;
  expect((await read(nat.cookie)).map((i) => i.addedAt)).toEqual([7]);
  expect((await read(s.cookie)).map((i) => i.addedAt)).toEqual([null]);
});

test("a removed member's collections and shelves are 404 to others, as /api/members hides them", async () => {
  const nat = await signInAs(env.DB, natalie);
  const s = await signInAs(env.DB, sam);
  const k = (await (await send("POST", "/api/collections", nat.cookie, { name: "Beach house" })).json()) as { id: string };
  expect((await get(`/api/members/${nat.member.id}/collections`, s.cookie)).status).toBe(200);
  expect((await get(`/api/collections/${k.id}`, s.cookie)).status).toBe(200);
  await env.DB.prepare("update members set removed_at = 1 where id = ?").bind(nat.member.id).run();
  for (const path of [`/api/members/${nat.member.id}/collections`, `/api/collections/${k.id}`]) {
    const res = await get(path, s.cookie);
    expect(res.status, path).toBe(404);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ rejected: "not-found" });
    expect(text).not.toContain("Beach");
  }
});

test("an import with no collectionId and one with null both go to the default", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const row = (title: string) => ({ title, authors: [], isbn: null });
  expect((await send("POST", "/api/imports", cookie, { rows: [row("One")] })).status).toBe(200);
  expect((await send("POST", "/api/imports", cookie, { collectionId: null, rows: [row("Two")] })).status).toBe(200);
  const mine = (await (await get("/api/collections/mine", cookie)).json()) as { collections: { isDefault: boolean; count: number }[] };
  expect(mine.collections).toHaveLength(1);
  expect(mine.collections[0]).toMatchObject({ isDefault: true, count: 2 });
});

test("/api/collections/mine is not taken for an id, and both id formats are accepted", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const mine = await get("/api/collections/mine", cookie);
  expect(mine.status).toBe(200);
  const body = (await mine.json()) as { owner: { name: string }; collections: { id: string; isDefault: boolean }[] };
  expect(body.owner.name).toBe("Natalie");
  const created = (await (await send("POST", "/api/collections", cookie, { name: "Attic" })).json()) as { id: string };
  expect(created.id).toHaveLength(36);
  expect((await get(`/api/collections/${created.id}`, cookie)).status).toBe(200);
  const hex = "a".repeat(32);
  await env.DB.prepare("update collections set id = ? where id = ?").bind(hex, created.id).run();
  expect((await get(`/api/collections/${hex}`, cookie)).status).toBe(200);
  expect((await get("/api/collections/not-an-id", cookie)).status).toBe(404);
  expect((await get(`/api/collections/${"b".repeat(36)}`, cookie)).status).toBe(404);
});

test("collections can be renamed, made default, and deleted over HTTP", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const k = (await (await send("POST", "/api/collections", cookie, { name: "Attic" })).json()) as { id: string };
  const renamed = await send("PATCH", `/api/collections/${k.id}`, cookie, { name: "Cellar" });
  expect(await renamed.json()).toMatchObject({ id: k.id, name: "Cellar" });
  const second = (await (await send("POST", "/api/collections", cookie, { name: "Attic" })).json()) as { id: string };
  const def = (await (await send("POST", `/api/collections/${k.id}/default`, cookie)).json()) as { collections: { id: string; name: string; isDefault: boolean }[] };
  expect(def.collections.map((c) => [c.name, c.isDefault])).toEqual([["Cellar", true], ["Attic", false]]);
  const del = await send("DELETE", `/api/collections/${second.id}`, cookie);
  expect(await del.json()).toEqual({ deleted: true });
  expect((await send("PATCH", `/api/collections/${k.id}`, cookie, { name: 5 })).status).toBe(400);
  expect((await send("POST", "/api/collections", cookie, { })).status).toBe(400);
});

test("GET /api/members lists active members with no email and not removed ones", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  await signInAs(env.DB, sam);
  await signInAs(env.DB, { ...natalie, subject: "gone", email: "gone@example.com", name: "Gone" });
  await env.DB.prepare("update members set removed_at = 1 where name = 'Gone'").run();
  const res = await get("/api/members", cookie);
  const text = await res.text();
  expect(res.status).toBe(200);
  expect((JSON.parse(text) as { members: { name: string }[] }).members.map((m) => m.name)).toEqual(["Natalie", "Sam"]);
  expect(text).not.toContain("@");
  expect(text).not.toContain("Gone");
});

test("a member id that is not a member is 404", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  expect((await get("/api/members/nobody/collections", cookie)).status).toBe(404);
});

test("an import body over 16 KB is 400; 21 rows is 400; a collectionId that is not a string or null is 400", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const row = { title: "T", authors: [], isbn: null, addedOn: null };
  const over = await send("POST", "/api/imports", cookie, { rows: [{ ...row, title: "x".repeat(16 * 1024) }] });
  expect(over.status).toBe(400);
  expect(await over.json()).toEqual({ rejected: "invalid" });
  const twentyOne = await send("POST", "/api/imports", cookie, { rows: Array.from({ length: 21 }, (_, i) => ({ ...row, title: `T${i}` })) });
  expect(twentyOne.status).toBe(400);
  const twenty = await send("POST", "/api/imports", cookie, { rows: Array.from({ length: 20 }, (_, i) => ({ ...row, title: `T${i}` })) });
  expect(twenty.status).toBe(200);
  const ok = await send("POST", "/api/imports", cookie, { rows: [row] });
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ added: 1, skipped: 0, dated: 0, filled: 0 });
  for (const collectionId of [5, true, {}, []]) {
    expect((await send("POST", "/api/imports", cookie, { collectionId, rows: [row] })).status).toBe(400);
  }
  expect((await send("POST", "/api/imports", cookie, { collectionId: "x".repeat(36), rows: [row] })).status).toBe(404);
});

test("an import chunk of 12000 bytes (20 rows, 32-char id) is accepted, and a body past 16 KB is not", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const k = (await (await send("POST", "/api/collections", cookie, { name: "Big" })).json()) as { id: string };
  await env.DB.prepare("update collections set id = ? where id = ?").bind("c".repeat(32), k.id).run();
  const collectionId = "c".repeat(32);
  const rowOf = (i: number, pad: number, authors: number) =>
    ({ title: `T${String(i).padStart(2, "0")}`, authors: Array.from({ length: authors }, () => "a".repeat(pad)), isbn: null });
  const sized = (pad: number, authors = 3) => JSON.stringify({ collectionId, rows: Array.from({ length: 20 }, (_, i) => rowOf(i, pad, authors)) });
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  let pad = 1;
  while (bytes(sized(pad + 1)) <= 12000) pad++;
  const body = sized(pad);
  expect(bytes(body)).toBeLessThanOrEqual(12000);
  expect(bytes(body)).toBeGreaterThan(11900);
  const fits = await call("/api/imports", { method: "POST", headers: { cookie }, body });
  expect(fits.status).toBe(200);
  expect(await fits.json()).toEqual({ added: 20, skipped: 0, dated: 0, filled: 0 });
  const tooBig = sized(200, 4); // valid rows, so only the body bound can refuse it
  expect(bytes(tooBig)).toBeGreaterThan(16 * 1024);
  expect((await call("/api/imports", { method: "POST", headers: { cookie }, body: tooBig })).status).toBe(400);
});

test("an import whose lookup is unavailable is 503 and writes nothing", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((async () => new Response("down", { status: 503 })) as typeof fetch);
  try {
    const res = await send("POST", "/api/imports", cookie, { rows: [{ title: "Dune", authors: [], isbn: "9780441172719" }] });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ rejected: "unavailable" });
    expect((await env.DB.prepare("select count(*) as n from copies").first<{ n: number }>())!.n).toBe(0);
  } finally {
    spy.mockRestore();
  }
});

test("no collections, shelf, holding, stats, candidates, or copy-by-id answer contains a label code or an @, but the owner's ownerCode", async () => {
  const nat = await signInAs(env.DB, natalie);
  const s = await signInAs(env.DB, sam);
  const { labels } = (await (await send("POST", "/api/labels", nat.cookie, { count: 2 })).json()) as { labels: { code: string }[] };
  const [code, spare] = labels.map((l) => l.code);
  const added = (await (await send("POST", "/api/copies", nat.cookie, { code, title: "The Hobbit", authors: ["Tolkien"] })).json()) as { copyId: string };
  await send("POST", "/api/imports", nat.cookie, { rows: [{ title: "Unlabelled", authors: ["U"], isbn: null, addedOn: null }] });
  await send("POST", `/api/labels/${code}/claim`, s.cookie);
  const mine = (await (await get("/api/collections/mine", nat.cookie)).json()) as { collections: { id: string }[] };
  const paths = [
    "/api/collections/mine", `/api/collections/${mine.collections[0].id}`, "/api/holding", "/api/me/stats", "/api/members",
    `/api/members/${nat.member.id}/collections`, `/api/copies/${added.copyId}`, "/api/copies/candidates?title=Unlabelled",
  ];
  const copyById = `/api/copies/${added.copyId}`;
  for (const cookie of [nat.cookie, s.cookie]) {
    for (const path of paths) {
      const res = await get(path, cookie);
      expect(res.status, path).toBe(200);
      let text = await res.text();
      // The owner's copy page carries the live code in ownerCode, and only there.
      if (cookie === nat.cookie && path === copyById) {
        const body = JSON.parse(text) as { code: string | null; ownerCode: string | null };
        expect(body).toMatchObject({ code: null, ownerCode: code });
        text = JSON.stringify({ ...body, ownerCode: null });
      }
      expect(text, path).not.toContain(code);
      expect(text, path).not.toContain(spare);
      expect(text, path).not.toContain("@");
    }
  }
});

test("GET /api/me/stats answers the signed-in member's numbers", async () => {
  const nat = await signInAs(env.DB, natalie);
  const s = await signInAs(env.DB, sam);
  const { labels } = (await (await send("POST", "/api/labels", nat.cookie, { count: 1 })).json()) as { labels: { code: string }[] };
  await send("POST", "/api/copies", nat.cookie, { code: labels[0].code, title: "The Hobbit", authors: ["Tolkien"] });
  await send("POST", `/api/labels/${labels[0].code}/claim`, s.cookie);
  const res = await get("/api/me/stats", nat.cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    owned: 1, outNow: 1, holdingNow: 0, lentAllTime: 1, borrowedAllTime: 0, lentTo: 1, labelled: 1, topAuthors: [], topLender: null,
    collections: [{ name: expect.any(String), count: 1 }],
    topBorrower: { who: { kind: "member", person: { id: s.member.id, name: s.member.name } }, loans: 1 },
    mostTravelled: { book: { title: "The Hobbit", authors: ["Tolkien"] }, loans: 1 },
  });
  expect(((await (await get("/api/me/stats", s.cookie)).json()) as { holdingNow: number; borrowedAllTime: number })).toMatchObject({ holdingNow: 1, borrowedAllTime: 1 });
});

test("candidates needs an isbn or a title, and a copy id that cannot exist is 404", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  expect((await get("/api/copies/candidates", cookie)).status).toBe(400);
  expect((await get("/api/copies/nope", cookie)).status).toBe(404);
  expect((await send("POST", "/api/copies/nope/move", cookie, { collectionId: "a".repeat(32) })).status).toBe(404);
});

test("GET /api/labels/sheets signed out is 401, and is not taken for a label code", async () => {
  const res = await get("/api/labels/sheets", "");
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ rejected: "signed-out" });
});

test("GET /api/labels/sheets/:id?include=mine answers labels with urls", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  await post("/api/labels", cookie, { count: 2 });
  const { sheets } = (await (await get("/api/labels/sheets", cookie)).json()) as { sheets: { id: string; total: number }[] };
  expect(sheets).toHaveLength(1);
  expect(sheets[0].total).toBe(2);
  const res = await get(`/api/labels/sheets/${sheets[0].id}?include=mine`, cookie);
  const { labels } = (await res.json()) as { labels: { code: string; url: string }[] };
  expect(labels).toHaveLength(2);
  for (const l of labels) expect(l.url).toBe(`${SITE}/b/${l.code}`);
  expect((await get("/api/labels/sheets/nope", cookie)).status).toBe(404);
});

test("include=mine adds the member's own bound labels; anything else is blanks only", async () => {
  const { cookie } = await signInAs(env.DB, natalie);
  const minted = (await (await post("/api/labels", cookie, { count: 2 })).json()) as { labels: { code: string }[] };
  const [bound, blank] = minted.labels.map((l) => l.code);
  expect((await post("/api/copies", cookie, { code: bound, title: "T", authors: ["A"] })).ok).toBe(true);
  const { sheets } = (await (await get("/api/labels/sheets", cookie)).json()) as { sheets: { id: string }[] };
  const codes = async (query: string) =>
    ((await (await get(`/api/labels/sheets/${sheets[0].id}${query}`, cookie)).json()) as { labels: { code: string }[] }).labels.map((l) => l.code);
  expect((await codes("?include=mine")).sort()).toEqual([bound, blank].sort());
  expect(await codes("")).toEqual([blank]);
  expect(await codes("?include=yes")).toEqual([blank]);
});

describe("/covers", () => {
  // A guard that let a refused request through would otherwise reach the real host; the 200 tests stub their own.
  beforeEach(() => vi.stubGlobal("fetch", async () => { throw new Error("a cover test reached the network"); }));
  afterEach(() => vi.unstubAllGlobals());

  test.each(["/covers/xx/b/id/1-M.jpg", "/covers/ol/../b/id/1-M.jpg", "/covers/ol/b/isbn/9780141439518-M.jpg", "/covers/gb/books?id=x"])(
    "%s is 404",
    async (path) => {
      const res = await exports.default.fetch(`https://books.test${path}`);
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type") ?? "").not.toMatch(/^text\/html/);
    },
  );

  test("POST /covers/ol/b/id/1-M.jpg is 405", async () => {
    const res = await exports.default.fetch("https://books.test/covers/ol/b/id/1-M.jpg", { method: "POST" });
    expect(res.status).toBe(405);
  });

  test("a cross-site cover request is 403", async () => {
    const res = await exports.default.fetch("https://books.test/covers/ol/b/id/1-M.jpg", { headers: { "sec-fetch-site": "cross-site" } });
    expect(res.status).toBe(403);
  });

  test("a signed-out cover request is never 401", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { "content-type": "image/jpeg" } }));
    const res = await exports.default.fetch("https://books.test/covers/ol/b/id/999000001-M.jpg");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  });

  test("a cover builds no services: an env that throws on any read still gets its cover", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { "content-type": "image/jpeg" } }));
    const env = new Proxy({}, { get: () => { throw new Error("services were built for a cover"); } }) as Env;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await app.fetch(new Request("https://books.test/covers/ol/b/id/999000002-M.jpg"), env, ctx);
    await Promise.all(pending);
    expect(res.status).toBe(200);
  });
});
