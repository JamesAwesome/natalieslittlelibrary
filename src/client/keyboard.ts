// On a phone the keyboard shrinks the *visual* viewport but not the layout one, and fixed and sticky boxes keep to
// the layout one: the tab bar floats with the page showing between it and the keyboard, and a sticky row's top goes
// up under the address bar. While the keyboard is up this flags <html data-keyboard="open"> and gives the visible
// area's top and height as --vv-top and --vv-height, so the CSS can dock those boxes to what is actually on screen.
// The same fix as the critter app's sheet (nataliesawacritter.info #96, #97).

/** How far the visible height must drop below the keyboard-closed height to count as the keyboard. Safari's own
    toolbar showing and hiding moves it by less. */
const KEYBOARD_MIN = 120;

export function trackKeyboard(vv: VisualViewport, root: HTMLElement): () => void {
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
      root.style.removeProperty("--vv-height");
    });

  const apply = () => {
    if (vv.width !== width) {
      width = vv.width;
      baseline = vv.height;
    }
    baseline = Math.max(baseline, vv.height);
    if (baseline - vv.height <= KEYBOARD_MIN) return clear();
    set(`${vv.offsetTop} ${vv.height}`, () => {
      root.dataset.keyboard = "open";
      root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      root.style.setProperty("--vv-height", `${vv.height}px`);
    });
  };

  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  return () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    clear();
  };
}
