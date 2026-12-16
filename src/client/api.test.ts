import { afterEach, expect, test, vi } from "vitest";
import {
  ApiError, adoptCopy, addCopy, approveRequest, declineRequest, giveCopy, lendCopy, linkPerson, listPeople, listRequests, releaseCopy,
  renamePerson, requestCopy, withdrawRequest, claim, createCollection, deleteCollection, getCandidates, getCopy, getHolding, getLabel, getMe, getMyStats, getShelf,
  importRows, labelCopy, listMembers, listSheets, logout, lookupBook, makeDefault, memberCollections, mintLabels, moveCopy, myCollections,
  renameCollection, returnCopy, sheetLabels,
} from "./api";
import { clearCount, recall, remember } from "./readMemory";

const member = { id: "1", name: "Natalie", email: "n@example.com", pictureUrl: null, isAdmin: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

function stubFetch(impl: () => Promise<Response>) {
  const f = vi.fn<typeof fetch>(() => impl());
  vi.stubGlobal("fetch", f);
  return f;
}

test("getMe requests /api/me and returns the member", async () => {
  const f = stubFetch(async () => json({ member }));
  expect(await getMe()).toEqual(member);
  expect(f.mock.calls[0][0]).toBe("/api/me");
});

test("getMe returns null for a signed-out 200", async () => {
  stubFetch(async () => json({ member: null }));
  expect(await getMe()).toBeNull();
});

test("getMe treats a 200 without a member key as signed out", async () => {
  stubFetch(async () => json({}));
  expect(await getMe()).toBeNull();
});

test("getMe rejects on a 500, even with a member-shaped body", async () => {
  stubFetch(async () => json({ member }, 500));
  await expect(getMe()).rejects.toThrow();
});

test("getMe rejects when the body is not JSON", async () => {
  stubFetch(async () => new Response("<html>", { status: 200 }));
  await expect(getMe()).rejects.toThrow();
});

test("getMe rejects when fetch itself rejects", async () => {
  stubFetch(async () => { throw new TypeError("offline"); });
  await expect(getMe()).rejects.toThrow("offline");
});

test("logout POSTs to /auth/logout and resolves on 204", async () => {
  const f = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
  vi.stubGlobal("fetch", f);
  await expect(logout()).resolves.toBeUndefined();
  expect(f.mock.calls[0][0]).toBe("/auth/logout");
  expect(f.mock.calls[0][1]?.method).toBe("POST");
});

test("logout rejects on a 500", async () => {
  stubFetch(async () => new Response(null, { status: 500 }));
  await expect(logout()).rejects.toThrow();
});

const sent = (f: ReturnType<typeof stubFetch>) => {
  const [url, init] = f.mock.calls[0];
  return { url, method: init?.method ?? "GET", body: init?.body === undefined ? undefined : JSON.parse(init.body as string) };
};

test("getLabel GETs the encoded code", async () => {
  const f = stubFetch(async () => json({ kind: "unknown" }));
  expect(await getLabel("a b/c")).toEqual({ kind: "unknown" });
  expect(sent(f)).toEqual({ url: "/api/labels/a%20b%2Fc", method: "GET", body: undefined });
});

test("mintLabels POSTs the count", async () => {
  const f = stubFetch(async () => json({ labels: [{ code: "abc", url: "https://x/b/abc" }] }));
  expect(await mintLabels(3)).toEqual({ labels: [{ code: "abc", url: "https://x/b/abc" }] });
  expect(sent(f)).toEqual({ url: "/api/labels", method: "POST", body: { count: 3 } });
});

test("listSheets GETs the sheet list", async () => {
  const f = stubFetch(async () => json({ sheets: [] }));
  expect(await listSheets()).toEqual({ sheets: [] });
  expect(sent(f)).toEqual({ url: "/api/labels/sheets", method: "GET", body: undefined });
});

test("sheetLabels GETs the encoded sheet id, with ?include=mine only when asked", async () => {
  const f = stubFetch(async () => json({ labels: [] }));
  await sheetLabels("a b/c", false);
  expect(sent(f)).toEqual({ url: "/api/labels/sheets/a%20b%2Fc", method: "GET", body: undefined });
  const g = stubFetch(async () => json({ labels: [] }));
  await sheetLabels("a b/c", true);
  expect(sent(g)).toEqual({ url: "/api/labels/sheets/a%20b%2Fc?include=mine", method: "GET", body: undefined });
});

test("lookupBook GETs with the ISBN encoded", async () => {
  const f = stubFetch(async () => json({ book: null }));
  expect(await lookupBook("978 &x")).toEqual({ book: null });
  expect(sent(f)).toEqual({ url: "/api/books/lookup?isbn=978%20%26x", method: "GET", body: undefined });
});

test("addCopy POSTs either shape as given", async () => {
  const f = stubFetch(async () => json({ copyId: "c1" }));
  await addCopy({ code: "abc", isbn: "9780000000002" });
  expect(sent(f)).toEqual({ url: "/api/copies", method: "POST", body: { code: "abc", isbn: "9780000000002" } });
  f.mockClear();
  await addCopy({ code: "abc", title: "T", authors: ["A"] });
  expect(sent(f).body).toEqual({ code: "abc", title: "T", authors: ["A"] });
});

test("claim and returnCopy POST with the id encoded and no body", async () => {
  const f = stubFetch(async () => json({ copyId: "c1" }));
  await claim("a/b");
  expect(sent(f)).toEqual({ url: "/api/labels/a%2Fb/claim", method: "POST", body: undefined });
  f.mockClear();
  await returnCopy("c 1");
  expect(sent(f)).toEqual({ url: "/api/copies/c%201/return", method: "POST", body: undefined });
});

test("a refusal throws ApiError with status and reason", async () => {
  stubFetch(async () => json({ rejected: "not-allowed" }, 403));
  const err = await claim("abc").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ status: 403, rejected: "not-allowed" });
});

test("a non-JSON error body still throws ApiError with rejected null", async () => {
  stubFetch(async () => new Response("<html>", { status: 502 }));
  const err = await getLabel("abc").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ status: 502, rejected: null });
});

test("getMe throws ApiError carrying 503", async () => {
  stubFetch(async () => json({ rejected: "unavailable" }, 503));
  await expect(getMe()).rejects.toMatchObject({ status: 503, rejected: "unavailable" });
});

test("a 200 whose body is not JSON throws an ApiError with the status and no reason", async () => {
  stubFetch(async () => new Response("<html>", { status: 200 }));
  const e = await getCopy("c1").catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect(e).toMatchObject({ status: 200, rejected: null });
});

test("addCopy carries collectionId", async () => {
  const f = stubFetch(async () => json({}));
  await addCopy({ code: "abc", isbn: "9780000000002", collectionId: "k1" });
  expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toEqual({ code: "abc", isbn: "9780000000002", collectionId: "k1" });
});

test.each<[string, () => Promise<unknown>, string, string, unknown]>([
  ["myCollections", () => myCollections(), "/api/collections/mine", "GET", undefined],
  ["createCollection", () => createCollection("Cookbooks"), "/api/collections", "POST", { name: "Cookbooks" }],
  ["renameCollection", () => renameCollection("k1", "New"), "/api/collections/k1", "PATCH", { name: "New" }],
  ["deleteCollection", () => deleteCollection("k1"), "/api/collections/k1", "DELETE", undefined],
  ["makeDefault", () => makeDefault("k1"), "/api/collections/k1/default", "POST", undefined],
  ["getShelf", () => getShelf("k1"), "/api/collections/k1", "GET", undefined],
  ["listMembers", () => listMembers(), "/api/members", "GET", undefined],
  ["memberCollections", () => memberCollections("m1"), "/api/members/m1/collections", "GET", undefined],
  ["getHolding", () => getHolding(), "/api/holding", "GET", undefined],
  ["getCandidates isbn", () => getCandidates({ isbn: "9780000000002" }), "/api/copies/candidates?isbn=9780000000002", "GET", undefined],
  ["getCandidates title", () => getCandidates({ title: "Dune & more" }), "/api/copies/candidates?title=Dune+%26+more", "GET", undefined],
  ["getCopy", () => getCopy("c1"), "/api/copies/c1", "GET", undefined],
  ["moveCopy", () => moveCopy("c1", "k1"), "/api/copies/c1/move", "POST", { collectionId: "k1" }],
  ["labelCopy", () => labelCopy("c1", "T7K2Q9XZMB"), "/api/copies/c1/label", "POST", { code: "T7K2Q9XZMB" }],
  ["importRows null", () => importRows(null, [{ title: "Dune", authors: ["Frank Herbert"], isbn: null, addedOn: null }]), "/api/imports", "POST",
    { collectionId: null, rows: [{ title: "Dune", authors: ["Frank Herbert"], isbn: null, addedOn: null }] }],
  ["importRows id", () => importRows("k1", []), "/api/imports", "POST", { collectionId: "k1", rows: [] }],
])("%s", async (_name, run, url, method, body) => {
  const f = stubFetch(async () => json({}));
  await run();
  expect(f).toHaveBeenCalledOnce();
  expect(sent(f)).toEqual({ url, method, body });
});

test("an imported StoryGraph row travels as title, authors and isbn under collectionId and rows, and nothing else", async () => {
  const { FIXTURE, REVIEW_SENTINEL, RATING, DATE_READ } = await import("./storygraph/fixture");
  const { parseExport } = await import("./storygraph");
  const parsed = parseExport(FIXTURE);
  if (!parsed.ok) throw new Error("fixture");
  const f = stubFetch(async () => json({ added: 0, skipped: 0, dated: 0, filled: 0 }));
  await importRows("k1", parsed.rows);
  const raw = String((f.mock.calls[0][1] as RequestInit).body);
  const body = JSON.parse(raw) as { collectionId: string; rows: Record<string, unknown>[] };
  expect(Object.keys(body).sort()).toEqual(["collectionId", "rows"]);
  for (const r of body.rows) expect(Object.keys(r).sort()).toEqual(["addedOn", "authors", "isbn", "title"]);
  for (const s of [REVIEW_SENTINEL, RATING, DATE_READ, "Translator"]) expect(raw).not.toContain(s);
});

test("the owner-tool calls send their method, path and body", async () => {
  const cases: [() => Promise<unknown>, string, unknown][] = [
    [() => lendCopy("c 1", { name: "Sarah" }), "/api/copies/c%201/lend", { to: { name: "Sarah" } }],
    [() => lendCopy("c1", { member: "m1" }), "/api/copies/c1/lend", { to: { member: "m1" } }],
    [() => lendCopy("c1", { person: "p1" }), "/api/copies/c1/lend", { to: { person: "p1" } }],
    [() => giveCopy("c1", "m 2"), "/api/copies/c1/give", { to: "m 2" }],
    [() => requestCopy("c1"), "/api/copies/c1/request", undefined],
    [() => withdrawRequest("c1"), "/api/copies/c1/withdraw", undefined],
    [() => approveRequest("c1"), "/api/copies/c1/approve", undefined],
    [() => declineRequest("c1"), "/api/copies/c1/decline", undefined],
    [() => releaseCopy("c1"), "/api/copies/c1/release", undefined],
    [() => adoptCopy("a/b"), "/api/labels/a%2Fb/adopt", undefined],
    [() => renamePerson("p 1", "Sara"), "/api/people/p%201/rename", { name: "Sara" }],
    [() => linkPerson("p1", "m1"), "/api/people/p1/link", { member: "m1" }],
  ];
  for (const [run, url, body] of cases) {
    const f = stubFetch(async () => json({}));
    await run();
    expect(sent(f)).toEqual({ url, method: "POST", body });
  }
});

test("listPeople and listRequests GET", async () => {
  const f = stubFetch(async () => json({ people: [] }));
  expect(await listPeople()).toEqual({ people: [] });
  expect(sent(f)).toEqual({ url: "/api/people", method: "GET", body: undefined });
  const g = stubFetch(async () => json({ requests: [] }));
  expect(await listRequests()).toEqual({ requests: [] });
  expect(sent(g)).toEqual({ url: "/api/requests", method: "GET", body: undefined });
});

const seedRead = () => remember("read:x", "m", { a: 1 }, clearCount());

test("a write clears remembered reads when it starts and when it settles, even when it fails", async () => {
  seedRead();
  let atStart: unknown = "unset";
  stubFetch(async () => {
    atStart = recall("read:x", "m");
    seedRead();
    expect(recall("read:x", "m")).toEqual({ a: 1 });
    return json({ rejected: "not-allowed" }, 403);
  });
  await expect(createCollection("Cookbooks")).rejects.toBeInstanceOf(ApiError);
  expect(atStart).toBeUndefined();
  expect(recall("read:x", "m")).toBeUndefined();

  // A write that succeeds clears when it settles too.
  stubFetch(async () => {
    seedRead();
    return json({});
  });
  await createCollection("Cookbooks");
  expect(recall("read:x", "m")).toBeUndefined();

  // And one whose fetch itself rejects.
  stubFetch(async () => {
    seedRead();
    throw new TypeError("offline");
  });
  await expect(createCollection("Cookbooks")).rejects.toThrow("offline");
  expect(recall("read:x", "m")).toBeUndefined();

  // Every method that isn't GET is a write: PATCH and DELETE clear at both ends too.
  for (const write of [() => renameCollection("k1", "New"), () => deleteCollection("k1")]) {
    seedRead();
    let during: unknown = "unset";
    stubFetch(async () => {
      during = recall("read:x", "m");
      seedRead();
      return json({});
    });
    await write();
    expect(during).toBeUndefined();
    expect(recall("read:x", "m")).toBeUndefined();
  }
});

test("a GET does not clear; a GET 401 does", async () => {
  seedRead();
  const since = clearCount();
  stubFetch(async () => json({ people: [] }));
  await listPeople();
  expect(recall("read:x", "m")).toEqual({ a: 1 });
  expect(clearCount()).toBe(since);

  stubFetch(async () => json({}, 404));
  await expect(listPeople()).rejects.toMatchObject({ status: 404 });
  expect(recall("read:x", "m")).toEqual({ a: 1 });

  stubFetch(async () => json({}, 401));
  await expect(listPeople()).rejects.toMatchObject({ status: 401 });
  expect(recall("read:x", "m")).toBeUndefined();
  expect(clearCount()).toBeGreaterThan(since);
});

test("logout bumps the epoch before its request", async () => {
  seedRead();
  let epoch: string | null = null;
  let entry: string | null = "unset";
  stubFetch(async () => {
    epoch = localStorage.getItem("read-epoch");
    entry = sessionStorage.getItem("read:x");
    return new Response(null, { status: 204 });
  });
  await logout();
  expect(epoch).toBe("1");
  expect(entry).toBeNull();
});

test("getMyStats reads /api/me/stats and clears its timer once answered", async () => {
  vi.useFakeTimers();
  try {
    const f = stubFetch(async () => json({ owned: 0 }));
    expect(await getMyStats()).toEqual({ owned: 0 });
    expect(f.mock.calls[0][0]).toBe("/api/me/stats");
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("getMyStats gives up after 10 seconds with a timeout, not an ApiError", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })));
    const read = getMyStats();
    const settled = expect(read).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(10_000);
    await settled;
    await expect(read).rejects.not.toBeInstanceOf(ApiError);
  } finally {
    vi.useRealTimers();
  }
});
