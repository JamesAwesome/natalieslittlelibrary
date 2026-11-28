import { expect, test, vi } from "vitest";
import { clearCount, forget, forgetAll, newEpoch, recall, remember } from "./readMemory";

const envelope = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ build: "test", epoch: 0, member: "m", data: 1, ...over });

test("remember then recall round-trips for the same member, and not for another", () => {
  remember("read:x", "m", { a: 1 }, clearCount());
  expect(recall("read:x", "m")).toEqual({ a: 1 });
  expect(recall("read:x")).toEqual({ a: 1 });
  expect(recall("read:x", "other")).toBeUndefined();
  // A member mismatch leaves the entry alone.
  expect(recall("read:x", "m")).toEqual({ a: 1 });
});

test("an entry from another build is ignored and removed", () => {
  sessionStorage.setItem("read:x", envelope({ build: "old" }));
  expect(recall("read:x", "m")).toBeUndefined();
  expect(sessionStorage.getItem("read:x")).toBeNull();
});

test("another tab's new epoch drops every read: entry in this one, and leaves other keys (wall:/) alone", () => {
  remember("read:a", "m", 1, clearCount());
  remember("read:b", "m", 2, clearCount());
  sessionStorage.setItem("wall:/", "keep");
  localStorage.setItem("read-epoch", "1");
  expect(recall("read:a", "m")).toBeUndefined();
  expect(sessionStorage.getItem("read:a")).toBeNull();
  expect(sessionStorage.getItem("read:b")).toBeNull();
  expect(sessionStorage.getItem("wall:/")).toBe("keep");
});

test("newEpoch bumps read-epoch and clears", () => {
  remember("read:a", "m", 1, clearCount());
  newEpoch();
  expect(localStorage.getItem("read-epoch")).toBe("1");
  expect(sessionStorage.getItem("read:a")).toBeNull();
  newEpoch();
  expect(localStorage.getItem("read-epoch")).toBe("2");
  remember("read:a", "m", 1, clearCount());
  expect(recall("read:a", "m")).toBe(1);
});

test("a read that began before a clear does not store", () => {
  const since = clearCount();
  forgetAll();
  remember("read:x", "m", 1, since);
  expect(recall("read:x", "m")).toBeUndefined();
});

test("forget removes one key only", () => {
  remember("read:a", "m", 1, clearCount());
  remember("read:b", "m", 2, clearCount());
  forget("read:a");
  expect(recall("read:a", "m")).toBeUndefined();
  expect(recall("read:b", "m")).toBe(2);
});

test("a failed setItem removes the older entry", () => {
  remember("read:x", "m", "old", clearCount());
  const real = sessionStorage;
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => real.getItem(k),
    removeItem: (k: string) => real.removeItem(k),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  });
  try {
    remember("read:x", "m", "new", clearCount());
  } finally {
    vi.stubGlobal("sessionStorage", real);
  }
  expect(real.getItem("read:x")).toBeNull();
});

test.each([
  ["{"],
  ["null"],
  ["[]"],
  ['{"build":"test"}'],
  ['{"build":"test","epoch":"x","member":"m","data":1}'],
  ['{"epoch":0,"member":"m","data":1}'],
  ['{"build":"test","member":"m","data":1}'],
  ['{"build":"test","epoch":0,"member":5,"data":1}'],
  ['{"build":"test","epoch":0,"data":1}'],
  ['{"build":"test","epoch":0,"member":"m"}'],
])("junk is ignored and removed: %s", (raw) => {
  sessionStorage.setItem("read:x", raw);
  expect(recall("read:x", "m")).toBeUndefined();
  expect(sessionStorage.getItem("read:x")).toBeNull();
});

test("a non-numeric read-epoch counts as 0", () => {
  localStorage.setItem("read-epoch", "abc");
  sessionStorage.setItem("read:x", envelope());
  expect(recall("read:x", "m")).toBe(1);
  newEpoch();
  expect(localStorage.getItem("read-epoch")).toBe("1");
});

test("storage that throws on every call: recall is undefined, remember and forgetAll don't throw", () => {
  const boom = () => {
    throw new DOMException("denied", "SecurityError");
  };
  const broken = {
    getItem: boom,
    setItem: boom,
    removeItem: boom,
    clear: boom,
    key: boom,
    get length(): number {
      return boom();
    },
  };
  const realSession = sessionStorage;
  const realLocal = localStorage;
  vi.stubGlobal("sessionStorage", broken);
  vi.stubGlobal("localStorage", broken);
  try {
    expect(recall("read:x", "m")).toBeUndefined();
    expect(() => remember("read:x", "m", 1, clearCount())).not.toThrow();
    expect(() => forgetAll()).not.toThrow();
    expect(() => forget("read:x")).not.toThrow();
    expect(() => newEpoch()).not.toThrow();
  } finally {
    vi.stubGlobal("sessionStorage", realSession);
    vi.stubGlobal("localStorage", realLocal);
  }
});

test("a read in flight across another tab's new epoch does not store", () => {
  const since = clearCount();
  localStorage.setItem("read-epoch", "1");
  remember("read:me", "alice", { id: "alice" }, since);
  expect(sessionStorage.getItem("read:me")).toBeNull();
  expect(recall("read:me")).toBeUndefined();
});

test("the first recall after another tab's new epoch clears", () => {
  remember("read:a", "m", 1, clearCount());
  expect(recall("read:a", "m")).toBe(1);
  localStorage.setItem("read-epoch", "1");
  expect(recall("read:a", "m")).toBeUndefined();
  expect(sessionStorage.getItem("read:a")).toBeNull();
});

test("remember with undefined data removes the key", () => {
  remember("read:x", "m", 1, clearCount());
  remember("read:x", "m", undefined, clearCount());
  expect(sessionStorage.getItem("read:x")).toBeNull();
});

test("localStorage that throws: remember stores nothing", () => {
  const real = localStorage;
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
    setItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
  });
  try {
    remember("read:x", "m", 1, clearCount());
  } finally {
    vi.stubGlobal("localStorage", real);
  }
  expect(sessionStorage.getItem("read:x")).toBeNull();
});

test("recall of an absent key still notices another tab's new epoch", () => {
  remember("read:a", "m", 1, clearCount());
  remember("read:b", "m", 2, clearCount());
  localStorage.setItem("read-epoch", "1");
  expect(recall("read:zzz")).toBeUndefined();
  expect(sessionStorage.getItem("read:b")).toBeNull();
});
