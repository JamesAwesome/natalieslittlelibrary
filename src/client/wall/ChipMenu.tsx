import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";

// Focus for things in the pinned row, or the menu hanging from it. They are always on screen, but sit inside the
// page's scroll-padding-top (which clears the row), so a plain focus() would scroll the page to "reveal" them.
// Only the menu's own scroll moves, to keep a focused item inside it.
function focusInRow(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.focus({ preventScroll: true });
  const box = el.closest<HTMLElement>(".wall-menu");
  if (!box) return;
  if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop;
  else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight;
}

// Eats the next click anywhere, once, and returns a function that disarms it. A gesture that ends with no click (a
// scroll's pointercancel) disarms it, as does the next pointerdown or key, so it never eats a later tap or Enter.
// Added during the pointerdown's own dispatch, its pointerdown listener does not hear that same event.
function swallowNextClick(): () => void {
  const click = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    disarm();
  };
  const disarm = () => {
    document.removeEventListener("click", click, true);
    for (const type of ["pointercancel", "pointerdown", "keydown"]) document.removeEventListener(type, disarm, true);
  };
  document.addEventListener("click", click, true);
  for (const type of ["pointercancel", "pointerdown", "keydown"]) document.addEventListener(type, disarm, true);
  return disarm;
}

type Props = {
  /** The wrapper's class, by which wall.css places it in the chips row. */
  className: string;
  /** The menu's name. */
  label: string;
  /** Something other than the default is picked: the chip fills as a pressed one does. */
  active: boolean;
  /** What the pill shows before its chevron. */
  chip: ReactNode;
  /** The button, for a screen that hands focus back to it; the menu keeps its own otherwise. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** The entries, given the way to close the menu (handing focus back to the button, when asked). */
  children(close: (refocus: boolean) => void): ReactNode;
};

/** A chip in the wall's chips row that opens a menu under it: Collection ▾ and Sort ▾ behave alike. */
export function ChipMenu({ className, label, active, chip, buttonRef, children }: Props) {
  const [open, setOpen] = useState(false);
  const ownButton = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? ownButton;
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  // Disarms a click swallow still waiting when the wall goes away.
  const swallow = useRef<(() => void) | null>(null);
  useEffect(() => () => swallow.current?.(), []);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) focusInRow(button.current);
  };
  const entries = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    // The menu stops above the tab bar (or the screen's bottom) and scrolls inside itself.
    const m = menu.current;
    if (m) {
      const floor = document.querySelector(".tab-bar")?.getBoundingClientRect().top ?? innerHeight;
      m.style.maxHeight = `${Math.max(88, floor - m.getBoundingClientRect().top - 8)}px`;
      // Hung from its button's right edge, a menu can run past the row's left gutter on a phone on its side, where the
      // button sits mid-row: hang it from the button's left edge instead (wall.css), narrowed to what is left before
      // the right gutter. The gutters are the chips row's own padding.
      const row = m.closest<HTMLElement>(".wall-chips");
      if (row) {
        const box = row.getBoundingClientRect();
        const pad = getComputedStyle(row);
        const start = box.left + (parseFloat(pad.paddingLeft) || 0);
        const end = box.right - (parseFloat(pad.paddingRight) || 0);
        if (m.getBoundingClientRect().left < start) {
          m.dataset.align = "start";
          const { left, right } = m.getBoundingClientRect();
          if (right > end) m.style.maxWidth = `${Math.max(0, end - left)}px`;
        }
      }
    }
    focusInRow(entries()[0]);
    // A tap outside only closes the menu: the click it goes on to make (on a cover, a tab) is swallowed, once.
    const outside = (e: Event) => {
      if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
      swallow.current?.();
      swallow.current = swallowNextClick();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const move = (i: number) => { e.preventDefault(); focusInRow(all[(i + all.length) % all.length]); };
    if (e.key === "Escape") { e.preventDefault(); close(true); }
    // Back to the button first, so the browser's own Tab moves on from there rather than from a removed item.
    else if (e.key === "Tab") close(true);
    else if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(-1);
  };
  // Focus moving elsewhere (a screen reader, a script) closes it. A null target is a tap, which the pointerdown
  // listener above handles; closing on it would unmount an item before Safari, which doesn't focus buttons, clicks it.
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget instanceof Node && !root.current?.contains(e.relatedTarget)) setOpen(false);
  };

  return (
    <div className={className} ref={root} onBlur={onBlur}>
      <button ref={button} type="button" className="chip" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        data-active={active ? "" : undefined} onClick={() => setOpen((o) => !o)}>
        <span className="chip-pill">
          {chip}
          <svg className="chip-chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>
        </span>
      </button>
      {open && (
        <div ref={menu} id={menuId} role="menu" aria-label={label} className="wall-menu" onKeyDown={onKeyDown}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

/** One choice of several in a ChipMenu; the one in force is checked. */
export function MenuRadio({ checked, onPick, children }: { checked: boolean; onPick(): void; children: ReactNode }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={checked} tabIndex={-1} className="wall-menu-item" onClick={onPick}>
      <span className="wall-menu-label">{children}</span>
    </button>
  );
}
