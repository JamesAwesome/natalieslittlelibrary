import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { clearCount } from "./readMemory";

/** In-memory localStorage: this runtime's own is unusable (undefined, and it warns when touched). */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

// Always: touching this runtime's own localStorage warns, so it is never probed or cleared through the global.
let local = memoryStorage();
beforeEach(() => {
  local = memoryStorage();
  vi.stubGlobal("localStorage", local);
  // localStorage starts empty each test; bring the read memory's seen epoch back in step.
  void clearCount();
});

afterEach(() => {
  cleanup();
  // Remembered reads must never leak between tests.
  // A test may have stubbed or unstubbed the globals, so each clear stands alone.
  for (const clear of [() => sessionStorage.clear(), () => local.clear()]) {
    try {
      clear();
    } catch {
      // Unusable storage has nothing to leak.
    }
  }
});
