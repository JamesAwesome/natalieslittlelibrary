import { afterEach, expect, test } from "vitest";
import { trackKeyboard } from "./keyboard";

/** A stand-in visualViewport: jsdom has none. Set its numbers, then fire. */
function fakeViewport(width: number, height: number) {
  const listeners = new Map<string, Set<() => void>>();
  const vv = {
    width,
    height,
    offsetTop: 0,
    addEventListener: (type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => void listeners.get(type)?.delete(fn),
    fire: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
  return vv;
}

const root = document.documentElement;
const v = (name: string) => root.style.getPropertyValue(name);

let stop: (() => void) | undefined;
afterEach(() => stop?.());

test("a closed keyboard sets nothing", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
});

test("an open keyboard flags the page and gives the visible area's top and height", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  vv.height = 420;
  vv.offsetTop = 180;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBe("open");
  expect(v("--vv-top")).toBe("180px");
  expect(v("--vv-height")).toBe("420px");

  // Safari pans the visible area as the page scrolls under the keyboard.
  vv.offsetTop = 240;
  vv.fire("scroll");
  expect(v("--vv-top")).toBe("240px");
});

test("closing the keyboard clears the flag and the offsets", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  vv.height = 420;
  vv.fire("resize");
  vv.height = 750;
  vv.offsetTop = 0;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
  expect(v("--vv-height")).toBe("");
});

test("Safari's toolbar showing and hiding is not the keyboard", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  vv.height = 670;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
});

test("turning the phone on its side is not the keyboard", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  vv.width = 750;
  vv.height = 340;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();

  // On its side, a keyboard is measured against the side-on height.
  vv.height = 150;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBe("open");
});

test("stopping removes the listeners and leaves the page as it was", () => {
  const vv = fakeViewport(390, 750);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  vv.height = 420;
  vv.fire("resize");
  stop();
  stop = undefined;
  expect(vv.count()).toBe(0);
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
});
