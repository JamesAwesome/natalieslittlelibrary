/**
 * Each screen's last read, kept in sessionStorage under `read:` keys so a screen can paint at once on a return visit.
 * An entry is only used for the build, the epoch (sign-in or sign-out in any tab) and the member it was stored for.
 * Storage that throws or holds junk never breaks a screen: it reads as empty, and the bad entry is removed.
 */
const PREFIX = "read:";
const EPOCH_KEY = "read-epoch";

type Envelope = { build: string; epoch: number; member: string; data: unknown };

let clears = 0;
// The epoch this tab last saw. Another tab's sign-in or sign-out changes it, and counts here as a clear.
let seenEpoch: number | undefined;

function observeEpoch(): void {
  let now: number;
  try {
    now = currentEpoch();
  } catch {
    return;
  }
  const before = seenEpoch;
  seenEpoch = now;
  if (before !== undefined && before !== now) forgetAll();
}

function currentEpoch(): number {
  const n = Number(localStorage.getItem(EPOCH_KEY));
  return Number.isFinite(n) ? n : 0;
}

function removeKey(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing to remove if storage is unreachable.
  }
}

function isEnvelope(v: unknown): v is Envelope {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.build === "string" &&
    typeof e.epoch === "number" &&
    Number.isFinite(e.epoch) &&
    typeof e.member === "string" &&
    "data" in e
  );
}

/** The data, if `key` holds a usable entry: this build, the current epoch, and (when `member` is given) that member. */
export function recall<T>(key: string, member?: string): T | undefined {
  observeEpoch();
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      removeKey(key);
      return undefined;
    }
    if (!isEnvelope(parsed)) {
      removeKey(key);
      return undefined;
    }
    if (parsed.build !== __BUILD_ID__) {
      removeKey(key);
      return undefined;
    }
    if (parsed.epoch !== currentEpoch()) {
      forgetAll();
      return undefined;
    }
    if (member !== undefined && parsed.member !== member) return undefined;
    return parsed.data as T;
  } catch {
    return undefined;
  }
}

/** Stores the envelope, unless a clear has happened since `since` (a clearCount() taken when the read began). A failed setItem removes the key. */
export function remember(key: string, member: string, data: unknown, since: number): void {
  observeEpoch();
  if (since !== clears) return;
  if (data === undefined) {
    removeKey(key);
    return;
  }
  try {
    const envelope: Envelope = { build: __BUILD_ID__, epoch: currentEpoch(), member, data };
    try {
      sessionStorage.setItem(key, JSON.stringify(envelope));
    } catch {
      removeKey(key);
    }
  } catch {
    // localStorage unreachable: remember nothing.
  }
}

export function clearCount(): number {
  observeEpoch();
  return clears;
}

/** Removes every `read:` entry in this tab and bumps the clear counter. */
export function forgetAll(): void {
  clears += 1;
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k !== null && k.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    // Storage unreachable: there is nothing of ours to clear.
  }
}

export function forget(key: string): void {
  removeKey(key);
}

/** forgetAll(), then writes read-epoch + 1 to localStorage. For sign-in start, sign-out and a boot that finds another member. */
export function newEpoch(): void {
  forgetAll();
  try {
    const next = currentEpoch() + 1;
    localStorage.setItem(EPOCH_KEY, String(next));
    seenEpoch = next;
  } catch {
    // Without localStorage nothing is recalled or remembered anyway.
  }
}
