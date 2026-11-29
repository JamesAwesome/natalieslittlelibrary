import { afterEach, expect, test } from "vitest";
import { trackKeyboard } from "./keyboard";

/** A stand-in visualViewport: jsdom has none. Set its numbers, then fire. */
function fakeViewport(width: number, height: number) {
  const listeners = new Map<string, Set<() => void>>();
  return {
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
}

const root = document.documentElement;
const v = (name: string) => root.style.getPropertyValue(name);


let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.replaceChildren();
});

/** A text field, focused, as tapping it on a phone does before the keyboard comes up. */
function field(type = "text"): HTMLInputElement {
  const input = document.createElement("input");
  input.type = type;
  document.body.append(input);
  input.focus();
  return input;
}

function track(width = 390, height = 750) {
  const vv = fakeViewport(width, height);
  stop = trackKeyboard(vv as unknown as VisualViewport, root);
  return vv;
}

test("a closed keyboard sets nothing", () => {
  field();
  track();
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
});

test("an open keyboard flags the page and gives the visible area's top", () => {
  field();
  const vv = track();
  vv.height = 420;
  vv.offsetTop = 180;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBe("open");
  expect(v("--vv-top")).toBe("180px");

  // Safari pans the visible area as the page scrolls under the keyboard.
  vv.offsetTop = 240;
  vv.fire("scroll");
  expect(v("--vv-top")).toBe("240px");
});

test("the search box counts as typing; a radio button does not", () => {
  const vv = track();
  vv.height = 420;
  field("search");
  vv.fire("resize");
  expect(root.dataset.keyboard).toBe("open");
  document.body.replaceChildren();
  field("radio");
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
  document.body.replaceChildren();
  field().readOnly = true;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
});

test("closing the keyboard clears the flag and the offset", () => {
  field();
  const vv = track();
  vv.height = 420;
  vv.fire("resize");
  vv.height = 750;
  vv.offsetTop = 0;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
});

test("a shorter window with nothing to type into is not the keyboard, so the tab bar stays", () => {
  const vv = track();
  vv.height = 420;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
});

test("leaving the field clears the flag even before the height comes back", () => {
  const input = field();
  const vv = track();
  vv.height = 420;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBe("open");
  input.blur();
  expect(root.dataset.keyboard).toBeUndefined();
});

test("focusing a field while the height is already short flags it without waiting for a resize", () => {
  const vv = track();
  vv.height = 420;
  vv.fire("resize");
  field();
  expect(root.dataset.keyboard).toBe("open");
});

test("Safari's toolbar showing and hiding is not the keyboard", () => {
  field();
  const vv = track();
  vv.height = 670;
  vv.fire("resize");
  expect(root.dataset.keyboard).toBeUndefined();
});

test("turning the phone on its side is not the keyboard", () => {
  field();
  const vv = track();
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
  const input = field();
  const vv = track();
  vv.height = 420;
  vv.fire("resize");
  stop!();
  stop = undefined;
  expect(vv.count()).toBe(0);
  expect(root.dataset.keyboard).toBeUndefined();
  expect(v("--vv-top")).toBe("");
  // No document listener left behind either.
  input.blur();
  input.focus();
  expect(root.dataset.keyboard).toBeUndefined();
});
