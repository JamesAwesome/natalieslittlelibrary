import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createCollection } from "../api";
import { clearCount, forgetAll, recall, remember } from "../readMemory";
import { useLoaded, type Memory } from "./useLoaded";

type Wall = { failed: number; books: string[] };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Each call to the returned load hands out the next deferred, so a test can settle reads in any order. */
function loads<T>() {
  const pending: ReturnType<typeof deferred<T>>[] = [];
  const load = vi.fn(() => {
    const d = deferred<T>();
    pending.push(d);
    return d.promise;
  });
  return { load, pending };
}

/** Renders the hook's state and logs the status of every render. */
function probe<T>(load: () => Promise<T>, memory?: Memory<T> | null, enabled = true) {
  const renders: string[] = [];
  let hook!: ReturnType<typeof useLoaded<T>>;
  function Probe() {
    hook = useLoaded(load, enabled, memory);
    renders.push(hook.state.status);
    return (
      <p data-testid="out">
        {hook.state.status} {hook.state.status === "ok" ? JSON.stringify(hook.state.data) : ""}
      </p>
    );
  }
  render(<Probe />);
  return { renders, hook: () => hook, out: () => screen.getByTestId("out").textContent };
}

const key = "read:test";
const mem: Memory<Wall> = { key, member: "m" };
const wall = (books: string[], failed = 0): Wall => ({ failed, books });
const seed = (data: Wall, member = "m") => remember(key, member, data, clearCount());

test("with nothing remembered it loads as today, then remembers", async () => {
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  expect(p.renders[0]).toBe("loading");
  await act(async () => pending[0].resolve(wall(["a"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["a"]}');
  expect(recall(key, "m")).toEqual(wall(["a"]));
});

test("with a remembered entry the first render is ok with that data, and the refresh still runs", async () => {
  seed(wall(["old"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  expect(p.renders[0]).toBe("ok");
  expect(p.out()).toBe('ok {"failed":0,"books":["old"]}');
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => pending[0].resolve(wall(["new"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["new"]}');
});

test("a refresh with the same data does not re-render", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  const before = p.renders.length;
  await act(async () => pending[0].resolve(wall(["a"])));
  expect(p.renders.length).toBe(before);
  // A reload after a landing, with the same data again, doesn't re-render either.
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].resolve(wall(["a"])));
  expect(p.renders.length).toBe(before);
});

test("after a write's clear, a refresh with the same data doesn't re-render but remembers it again", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  await act(async () => pending[0].resolve(wall(["a"])));
  const before = p.renders.length;
  forgetAll();
  expect(recall(key, "m")).toBeUndefined();
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].resolve(wall(["a"])));
  expect(p.renders.length).toBe(before);
  expect(recall(key, "m")).toEqual(wall(["a"]));
});

test("a refresh with different data shows it and stores it", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  await act(async () => pending[0].resolve(wall(["b"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["b"]}');
  expect(recall(key, "m")).toEqual(wall(["b"]));
});

test("a read that lands after a write's clear shows its data but doesn't store it", async () => {
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  forgetAll();
  await act(async () => pending[0].resolve(wall(["a"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["a"]}');
  expect(recall(key, "m")).toBeUndefined();
});

test("keep() false is shown, not stored", async () => {
  const { load, pending } = loads<Wall>();
  const p = probe(load, { ...mem, keep: (w) => w.failed === 0 });
  await act(async () => pending[0].resolve(wall(["a"], 1)));
  expect(p.out()).toBe('ok {"failed":1,"books":["a"]}');
  expect(recall(key, "m")).toBeUndefined();
});

test("an earlier read that lands after a later one neither shows nor stores", async () => {
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].resolve(wall(["later"])));
  await act(async () => pending[0].resolve(wall(["earlier"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["later"]}');
  expect(recall(key, "m")).toEqual(wall(["later"]));
});

test("an earlier read that lands after a later one's 404 doesn't store the key again", async () => {
  seed(wall(["old"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].reject(new ApiError(404, null)));
  expect(p.out()).toBe("gone ");
  await act(async () => pending[0].resolve(wall(["earlier"])));
  expect(p.out()).toBe("gone ");
  expect(recall(key, "m")).toBeUndefined();
});

test("a 401 forgets everything and is lost; a 404 forgets the key and is gone", async () => {
  seed(wall(["a"]));
  remember("read:other", "m", 1, clearCount());
  const first = loads<Wall>();
  const p = probe(first.load, mem);
  await act(async () => first.pending[0].reject(new ApiError(401, null)));
  expect(p.out()).toBe("lost ");
  expect(recall(key, "m")).toBeUndefined();
  expect(recall("read:other", "m")).toBeUndefined();

  cleanup();
  seed(wall(["a"]));
  remember("read:other", "m", 1, clearCount());
  const second = loads<Wall>();
  const q = probe(second.load, mem);
  await act(async () => second.pending[0].reject(new ApiError(404, null)));
  expect(q.out()).toBe("gone ");
  expect(recall(key, "m")).toBeUndefined();
  expect(recall("read:other", "m")).toBe(1);
});

test("a network failure while remembered data shows keeps it; with nothing remembered it is failed", async () => {
  seed(wall(["a"]));
  const first = loads<Wall>();
  const p = probe(first.load, mem);
  await act(async () => first.pending[0].reject(new TypeError("offline")));
  expect(p.out()).toBe('ok {"failed":0,"books":["a"]}');
  expect(recall(key, "m")).toEqual(wall(["a"]));

  cleanup();
  sessionStorage.clear();
  const second = loads<Wall>();
  const q = probe(second.load, { key: "read:none", member: "m" });
  await act(async () => second.pending[0].reject(new TypeError("offline")));
  expect(q.out()).toBe("failed ");
});

test("after a landing, a failed reload is failed as today, and a retry with the same data shows it", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  // The landing carries the same text as memory, so nothing re-renders, but it is still a landing.
  await act(async () => pending[0].resolve(wall(["a"])));
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
  act(() => p.hook().retry());
  expect(p.out()).toBe("loading ");
  await act(async () => pending[2].resolve(wall(["a"])));
  expect(p.out()).toBe('ok {"failed":0,"books":["a"]}');
});

test("a retry from remembered data, then a failure, is failed", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  act(() => p.hook().retry());
  expect(p.out()).toBe("loading ");
  await act(async () => pending[1].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
});

test("after a write, a failed refresh of remembered data is failed, not the pre-write data", async () => {
  seed(wall(["before"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  expect(p.out()).toBe('ok {"failed":0,"books":["before"]}');
  // The first refresh is still in flight when the write lands.
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(JSON.stringify({}), { status: 200 })));
  await createCollection("Cookbooks");
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
});

test("after a clear, a failed refresh of remembered data is failed", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  forgetAll();
  await act(async () => pending[0].reject(new ApiError(503, null)));
  expect(p.out()).toBe("failed ");
});

test("after another tab's new epoch, a failed refresh of remembered data is failed", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  localStorage.setItem("read-epoch", "1");
  await act(async () => pending[0].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
});

test("not enabled, a remembered entry is neither read nor drawn", async () => {
  seed(wall(["a"]));
  const spies = [sessionStorage, localStorage].map((s) => vi.spyOn(s, "getItem"));
  const { load } = loads<Wall>();
  const p = probe(load, mem, false);
  expect(p.renders[0]).toBe("loading");
  expect(p.out()).toBe("loading ");
  expect(load).not.toHaveBeenCalled();
  expect(spies.reduce((n, s) => n + s.mock.calls.length, 0)).toBe(0);
  // Positive control: the same spies see a recall.
  recall(key, "m");
  expect(spies.reduce((n, s) => n + s.mock.calls.length, 0)).toBeGreaterThan(0);
});

test("an entry for another member is not used", async () => {
  seed(wall(["theirs"]), "someone-else");
  const { load, pending } = loads<Wall>();
  const p = probe(load, mem);
  expect(p.renders[0]).toBe("loading");
  await act(async () => pending[0].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
});

test("null memory behaves as no memory", async () => {
  seed(wall(["a"]));
  const { load, pending } = loads<Wall>();
  const p = probe(load, null);
  expect(p.renders[0]).toBe("loading");
  await act(async () => pending[0].resolve(wall(["b"])));
  expect(recall(key, "m")).toEqual(wall(["a"]));
});

test("without memory nothing is read or written", async () => {
  // Spy on the instances: the test runtime's storages don't go through a shared prototype.
  const storages = [sessionStorage, localStorage];
  const spies = storages.flatMap((s) =>
    (["getItem", "setItem", "removeItem", "key", "clear"] as const).map((m) => vi.spyOn(s, m)),
  );
  const touched = () => spies.reduce((n, s) => n + s.mock.calls.length, 0);
  // Positive control: the spies do see the memory's own reads.
  recall(key, "m");
  expect(touched()).toBeGreaterThan(0);
  for (const s of spies) s.mockClear();

  const { load, pending } = loads<Wall>();
  const p = probe(load);
  await act(async () => pending[0].resolve(wall(["a"])));
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].reject(new ApiError(401, null)));
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[2].reject(new ApiError(404, null)));
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[3].reject(new TypeError("offline")));
  expect(p.out()).toBe("failed ");
  expect(touched()).toBe(0);
});

test("without memory a landing with the same data still sets the state, as today", async () => {
  const { load, pending } = loads<Wall>();
  const p = probe(load);
  await act(async () => pending[0].resolve(wall(["a"])));
  const before = p.renders.length;
  await act(async () => {
    void p.hook().reload();
  });
  await act(async () => pending[1].resolve(wall(["a"])));
  expect(p.renders.length).toBeGreaterThan(before);
});
