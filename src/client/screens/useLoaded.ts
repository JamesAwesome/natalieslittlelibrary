import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { clearCount, forget, forgetAll, recall, remember } from "../readMemory";

export type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "lost" }
  | { status: "gone" }
  | { status: "failed" };

/** Where a screen remembers its read: the `read:` key, the member it is for, and which data may be stored. */
export type Memory<T> = { key: string; member: string; keep?: (data: T) => boolean };

// One read for a screen. A 401 at any time (first load or a refetch) is `lost`, a 404 is `gone`, and
// either drops the data so no stale controls outlive the answer. A later read always wins over an earlier one.
// With `memory`, the first render draws the last remembered read and the refresh runs behind it: a landing with
// the same JSON doesn't re-render, and any other failure keeps remembered data on screen until something lands or
// anything clears (a write, a 401, another tab's sign-in or sign-out), since then it may show a state that is gone.
export function useLoaded<T>(load: () => Promise<T>, enabled: boolean, memory?: Memory<T> | null) {
  // The JSON text of the data showing, whether it came from memory with no landing since, and the clear count when it
  // was drawn. Used only with memory.
  const shown = useRef<string | undefined>(undefined);
  const fromMemory = useRef(false);
  const drawnAt = useRef(0);
  const [state, setLoaded] = useState<Loaded<T>>(() => {
    const data = enabled && memory ? recall<T>(memory.key, memory.member) : undefined;
    if (data === undefined) return { status: "loading" };
    shown.current = JSON.stringify(data);
    fromMemory.current = true;
    drawnAt.current = clearCount();
    return { status: "ok", data };
  });
  const live = useRef(true);
  const latest = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const memoryRef = useRef(memory);
  memoryRef.current = memory;

  // Every move away from data on screen forgets what was shown, so the next landing always draws.
  const setState = useCallback((next: Loaded<T>, text?: string) => {
    shown.current = text;
    fromMemory.current = false;
    setLoaded(next);
  }, []);

  const reload = useCallback(async () => {
    const mine = ++latest.current;
    // The memory and clear count as this read starts: a read stores only under its own key, and only if nothing cleared since.
    const mem = memoryRef.current ?? null;
    const since = mem ? clearCount() : 0;
    try {
      const data = await loadRef.current();
      if (!live.current || mine !== latest.current) return;
      if (!mem) return setState({ status: "ok", data });
      fromMemory.current = false;
      // Stored even when unchanged, so a write's clear followed by an unchanged refresh doesn't leave the key empty.
      if (mem.keep?.(data) !== false) remember(mem.key, mem.member, data, since);
      const text = JSON.stringify(data);
      if (text !== shown.current) setState({ status: "ok", data }, text);
    } catch (e) {
      if (!live.current || mine !== latest.current) return;
      if (e instanceof ApiError && e.status === 401) {
        if (mem) forgetAll();
        setState({ status: "lost" });
      } else if (e instanceof ApiError && e.status === 404) {
        if (mem) forget(mem.key);
        setState({ status: "gone" });
      } else if (!(mem && fromMemory.current && clearCount() === drawnAt.current)) setState({ status: "failed" });
    }
  }, [setState]);

  const lose = useCallback(() => {
    latest.current++;
    setState({ status: "lost" });
  }, [setState]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    void reload();
  }, [reload, setState]);

  useEffect(() => {
    live.current = true;
    if (enabled) void reload();
    return () => {
      live.current = false;
    };
  }, [enabled, reload]);

  return { state, reload, lose, retry };
}
