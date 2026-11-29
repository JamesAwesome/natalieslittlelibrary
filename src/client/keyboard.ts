// On a phone the keyboard shrinks the *visual* viewport but not the layout one, and fixed and sticky boxes keep to
// the layout one: the tab bar floats with the page showing between it and the keyboard, and a sticky row's top goes
// up under the address bar. While the keyboard is up this flags <html data-keyboard="open"> and gives the visible
// area's top as --vv-top, so the CSS can put the tab bar away (as a native keyboard covers it) and keep sticky rows
// on screen. After the critter app's sheet fix (nataliesawacritter.info #96, #97).

/** How far the visible height must drop below the keyboard-closed height to count as the keyboard. Safari's own
    toolbar showing and hiding moves it by less. */
const KEYBOARD_MIN = 120;

const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** Whether focus is on something the on-screen keyboard types into. */
function typing(el: Element | null): boolean {
  if (el instanceof HTMLInputElement) return !NOT_TYPED.has(el.type) && !el.readOnly;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  return el instanceof HTMLElement && el.isContentEditable;
}

export function trackKeyboard(vv: VisualViewport, root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  // The tallest height seen at this width is the keyboard-closed baseline. Turning the phone changes the width,
  // and starts a new one.
  let width = vv.width;
  let baseline = vv.height;

  // Written only when they change: a custom property on <html> restyles the whole page, and scroll fires often.
  let last = "";
  const set = (state: string, write: () => void) => {
    if (state === last) return;
    last = state;
    write();
  };
  const clear = () =>
    set("", () => {
      delete root.dataset.keyboard;
      root.style.removeProperty("--vv-top");
    });

  const apply = () => {
    if (vv.width !== width) {
      width = vv.width;
      baseline = vv.height;
    }
    baseline = Math.max(baseline, vv.height);
    // A shorter window alone (a desktop window, iPad Stage Manager) is not the keyboard: a field must have focus too,
    // or the tab bar would go missing with nothing to type into.
    if (baseline - vv.height <= KEYBOARD_MIN || !typing(doc.activeElement)) return clear();
    set(`${vv.offsetTop}`, () => {
      root.dataset.keyboard = "open";
      root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
    });
  };
  // During focusout the body is already the active element, and moving between fields fires focusin straight after in
  // the same task, so the flag clears and comes back with no paint between.

  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  doc.addEventListener("focusin", apply);
  doc.addEventListener("focusout", apply);
  return () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    doc.removeEventListener("focusin", apply);
    doc.removeEventListener("focusout", apply);
    clear();
  };
}
