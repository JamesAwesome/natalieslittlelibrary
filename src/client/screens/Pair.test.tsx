import { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BookInfo, CollectionSummary, CopyView, ShelfItem } from "../../shared/types";
import * as api from "../api";
import { Pair } from "./Pair";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, lookupBook: vi.fn(), addCopy: vi.fn(), addUnlabelledCopy: vi.fn(), getCandidates: vi.fn(), getCopy: vi.fn(), labelCopy: vi.fn(), relabelCopy: vi.fn(), myCollections: vi.fn(), createCollection: vi.fn() };
});

// A camera still pointed at a label reads it again on every fresh scanner: set this to model that.
let mockOnMount: { want: string; reading: unknown } | null = null;

vi.mock("../scanner", () => ({
  Scanner: (props: {
    want: string;
    onRead: (r: unknown) => void;
    onProblem: (p: string) => void;
  }) => {
    useEffect(() => {
      if (mockOnMount && mockOnMount.want === props.want) props.onRead(mockOnMount.reading);
    }, []);
    return (
    <div data-testid="scanner" data-want={props.want}>
      <button type="button" onClick={() => props.onRead({ kind: "isbn", isbn: "9780000000002" })}>stub isbn</button>
      <button type="button" onClick={() => props.onRead({ kind: "label", code: "t7k2q9xzmb" })}>stub label</button>
      <button type="button" onClick={() => props.onRead({ kind: "label", code: "mmmmmmmmmm" })}>stub other label</button>
      <button type="button" onClick={() => props.onProblem("no-camera")}>stub no-camera</button>
      <button type="button" onClick={() => props.onProblem("denied")}>stub denied</button>
      <button type="button" onClick={() => props.onProblem("decoder-failed")}>stub decoder-failed</button>
    </div>
    );
  },
}));

const me = { id: "1", name: "Natalie", email: "n@example.com", pictureUrl: null, isAdmin: true };
const book: BookInfo = { isbn: "9780000000002", title: "Dune", authors: ["Frank Herbert"], coverUrl: null };
const copy = { copyId: "c1", code: "t7k2q9xzmb", book, collection: null } as CopyView;
const assign = vi.fn();
const col = (id: string, name: string, isDefault = false): CollectionSummary => ({ id, name, isDefault, count: 1, unlabelled: 0 });
const two = [col("h", "Home library", true), col("g", "Garage")];
const mineIs = (collections: CollectionSummary[]) =>
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections });
const item = (copyId: string, title: string, collection = "Imported"): ShelfItem => ({
  copyId, book: { isbn: null, title, authors: ["A. Writer"], coverUrl: null }, labelled: false,
  owner: { id: "1", name: "Natalie", pictureUrl: null }, holder: { kind: "member", person: { id: "1", name: "Natalie", pictureUrl: null } },
  home: true, collection: { id: "i", name: collection }, addedAt: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  mockOnMount = null;
  vi.stubGlobal("location", { ...window.location, assign, search: "" });
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: unknown) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.mocked(api.getCandidates).mockResolvedValue({ sameIsbn: null, similar: [] });
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [col("h", "Home library", true)] });
});
afterEach(() => vi.unstubAllGlobals());

const show = (search = "", member: typeof me | null = me) => {
  vi.stubGlobal("location", { ...window.location, assign, search });
  return render(<Pair member={member} returnTo={`/pair${search}`} />);
};
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const wantOf = () => screen.getByTestId("scanner").dataset.want;
const isPara = (t: string) => (_: string, el: Element | null) => el?.tagName === "P" && el.textContent === t;
const para = (t: string) => screen.getByText(isPara(t));
const findPara = (t: string) => screen.findByText(isPara(t));
const queryPara = (t: string) => screen.queryByText(isPara(t));
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((a) => { resolve = a; }); return { promise, resolve }; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const owner = { id: "1", name: "Natalie", pictureUrl: null };
const refuse = (status: number, rejected: api.ApiError["rejected"]) => new api.ApiError(status, rejected);

async function toConfirm() {
  vi.mocked(api.lookupBook).mockResolvedValue({ book });
  await click("stub isbn");
  await screen.findByText("Is this the book?");
}

test("signed out shows only the sign-in link", () => {
  show("", null);
  expect(screen.getByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/auth/login?returnTo=%2Fpair");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
});

test("happy path saves by ISBN once and comes back to scanning", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  expect(screen.getByText("Scan the barcode on the back of the book.")).toBeInTheDocument();
  expect(wantOf()).toBe("isbn");
  expect(screen.getByRole("button", { name: "No barcode? Type it in" })).toBeInTheDocument();
  await toConfirm();
  expect(api.lookupBook).toHaveBeenCalledWith("9780000000002");
  expect(screen.getByRole("heading", { name: "Dune" })).toBeInTheDocument();
  await click("Yes");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  expect(wantOf()).toBe("label");
  expect(api.addCopy).not.toHaveBeenCalled();
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
});

test("No, scan again returns to the barcode step and saves nothing", async () => {
  show();
  await toConfirm();
  await click("No, scan again");
  expect(screen.getByText("Scan the barcode on the back of the book.")).toBeInTheDocument();
  expect(wantOf()).toBe("isbn");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("a lookup miss offers typing first, keeping the ISBN", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  show();
  await click("stub isbn");
  await screen.findByText("We couldn't find that book.");
  const buttons = screen.getAllByRole("button").map((b) => b.textContent);
  expect(buttons.indexOf("Type the title")).toBeLessThan(buttons.indexOf("Scan again"));
  await click("Type the title");
  expect(screen.getByLabelText("ISBN (optional)")).toHaveValue("9780000000002");
});

test("a lookup that fails outright is treated as a miss", async () => {
  vi.mocked(api.lookupBook).mockRejectedValue(refuse(503, null));
  show();
  await click("stub isbn");
  await screen.findByText("We couldn't find that book.");
});

test("typed title and author save without an ISBN", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await userEvent.type(screen.getByLabelText("Author"), "A. Person");
  await click("Continue");
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", title: "Home Made", authors: ["A. Person"] }));
});

test("a typed ISBN that is valid goes to the confirm step in 13-digit form", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book });
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("ISBN (optional)"), "0-00-000000-0");
  await click("Continue");
  await screen.findByText("Is this the book?");
  expect(api.lookupBook).toHaveBeenCalledWith("9780000000002");
});

test("a typed ISBN that is not an ISBN is an error beside the field", async () => {
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("ISBN (optional)"), "12345");
  await click("Continue");
  expect(screen.getByLabelText("ISBN (optional)")).toHaveAccessibleDescription("That isn't a book ISBN.");
  expect(api.lookupBook).not.toHaveBeenCalled();
});

test("typing needs a title when there is no ISBN", async () => {
  show();
  await click("No barcode? Type it in");
  await click("Continue");
  expect(screen.getByLabelText("Title")).toHaveAccessibleDescription("Type the title.");
});

test("?label= skips the label step and saves with the lowercase code", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
});

test("a ?label= that does not parse does not skip the label step", async () => {
  show("?label=nonsense");
  await toConfirm();
  await click("Yes");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
});

test("a typed label code is accepted in any case and sent lowercase", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), " T7K2Q9XZMB ");
  await click("Use this code");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" }));
});

test("a typed label code that is not a label code is an error beside the field", async () => {
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "nope");
  await click("Use this code");
  expect(screen.getByLabelText("Or type the code printed under it")).toHaveAccessibleDescription("That isn't a label code.");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("label-in-use returns to the label step with the book kept", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(409, "label-in-use"));
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByText("That label is already on a book. Use a blank one.")).toBeInTheDocument();
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await click("stub other label");
  await waitFor(() => expect(api.addCopy).toHaveBeenLastCalledWith({ code: "mmmmmmmmmm", isbn: "9780000000002" }));
  expect(api.addCopy).toHaveBeenCalledTimes(2);
});

test("label-unknown returns to the label step", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(404, "label-unknown"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  expect(await screen.findByText("That isn't one of our labels.")).toBeInTheDocument();
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
});

test("book-not-found goes to typing with the ISBN kept", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(404, "book-not-found"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  const field = await screen.findByLabelText("ISBN (optional)");
  expect(field).toHaveValue("9780000000002");
  expect(screen.getByLabelText("Title")).toBeInTheDocument();
});

test("any other failure says so and keeps the data for another try", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(500, null));
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByText("Something went wrong saving that. Try again.")).toBeInTheDocument();
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await click("Try again");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(api.addCopy).toHaveBeenLastCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
});

test("a lost session while saving shows the sign-in link", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(401, null));
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
});

test.each([
  ["no-camera", "This device has no camera we can use."],
  ["denied", "Camera access was refused. You can allow it in your browser's settings, or type instead."],
  ["decoder-failed", "The scanner couldn't start. Type instead."],
])("barcode step: scanner problem %s shows its line and the typing fields", async (problem, text) => {
  show();
  await click(`stub ${problem}`);
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(screen.getByLabelText("ISBN (optional)")).toBeInTheDocument();
});

test.each([
  ["no-camera", "This device has no camera we can use."],
  ["denied", "Camera access was refused. You can allow it in your browser's settings, or type instead."],
  ["decoder-failed", "The scanner couldn't start. Type instead."],
])("label step: scanner problem %s shows its line and the code field", async (problem, text) => {
  show();
  await toConfirm();
  await click("Yes");
  await click(`stub ${problem}`);
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Or type the code printed under it")).toBeInTheDocument();
});

test("a double tap on the final step sends one request", async () => {
  let release: (c: CopyView) => void = () => {};
  vi.mocked(api.addCopy).mockReturnValue(new Promise((r) => (release = r)));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "t7k2q9xzmb");
  const use = screen.getByRole("button", { name: "Use this code" });
  await userEvent.dblClick(use);
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  release(copy);
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
});

test("Start over is absent on step 1 and clears everything from step 2 on", async () => {
  show();
  expect(screen.queryByRole("button", { name: "Start over" })).not.toBeInTheDocument();
  await toConfirm();
  await click("Start over");
  expect(screen.getByText("Scan the barcode on the back of the book.")).toBeInTheDocument();
  await click("stub isbn");
  await click("Yes");
  await click("Start over");
  expect(screen.getByText("Scan the barcode on the back of the book.")).toBeInTheDocument();
  expect(api.addCopy).not.toHaveBeenCalled();
});

const LINKED = "?label=T7K2Q9XZMB";
const saved = () => vi.mocked(api.addCopy).mock.calls.map((c) => c[0]);

test("?label=: a first typed save sends the title just typed", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show(LINKED);
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await userEvent.type(screen.getByLabelText("Author"), "A. Person");
  await click("Continue");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()).toStrictEqual([{ code: "t7k2q9xzmb", title: "Home Made", authors: ["A. Person"] }]);
});

test("?label=: a title typed with an empty author saves with no authors, which the server accepts", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show(LINKED);
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()).toStrictEqual([{ code: "t7k2q9xzmb", title: "Home Made", authors: [] }]);
});

test("a miss then a title (ISBN still in the field) saves by title with one lookup", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show(LINKED);
  await click("stub isbn");
  await click("Type the title");
  expect(screen.getByLabelText("ISBN (optional)")).toHaveValue("9780000000002");
  await userEvent.type(screen.getByLabelText("Title"), "Hom Made");
  await userEvent.type(screen.getByLabelText("Author"), "A. Person");
  await click("Continue");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()).toStrictEqual([{ code: "t7k2q9xzmb", title: "Hom Made", authors: ["A. Person"] }]);
  expect(api.lookupBook).toHaveBeenCalledTimes(1);
});

test("a miss, a title, and without a linked label the title goes to the label step with no lookup", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await click("stub isbn");
  await click("Type the title");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(saved()).toStrictEqual([{ code: "t7k2q9xzmb", title: "Home Made", authors: [] }]);
  expect(api.lookupBook).toHaveBeenCalledTimes(1);
});

test("?label=: a title after book-not-found is saved by title, not the old ISBN", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "book-not-found"));
  show(LINKED);
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("ISBN (optional)");
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await userEvent.type(screen.getByLabelText("Title"), "Dune");
  await userEvent.clear(screen.getByLabelText("ISBN (optional)"));
  await click("Continue");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()[1]).toStrictEqual({ code: "t7k2q9xzmb", title: "Dune", authors: [] });
  expect(api.lookupBook).toHaveBeenCalledTimes(1);
});

test("?label=: after book-not-found a title with the ISBN left in the field still saves by title", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "book-not-found"));
  show(LINKED);
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("ISBN (optional)");
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await userEvent.type(screen.getByLabelText("Title"), "Dune");
  await click("Continue");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()[1]).toStrictEqual({ code: "t7k2q9xzmb", title: "Dune", authors: [] });
});

test("?label=: Try again after a failed typed save resends the typed title", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(500, null));
  show(LINKED);
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await screen.findByText("Something went wrong saving that. Try again.");
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await click("Try again");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(saved()[1]).toStrictEqual({ code: "t7k2q9xzmb", title: "Home Made", authors: [] });
});

test("an ISBN that was never confirmed is never sent", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await click("stub isbn");
  await click("Scan again");
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(saved()[0]).toStrictEqual({ code: "t7k2q9xzmb", title: "Home Made", authors: [] });
});

test("two submits in one tick send one request", async () => {
  vi.mocked(api.addCopy).mockReturnValue(new Promise(() => {}));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "t7k2q9xzmb");
  const form = screen.getByRole("button", { name: "Use this code" }).closest("form")!;
  // One act: React does not re-render between the two, as with two taps before a frame.
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(api.addCopy).toHaveBeenCalledTimes(1);
});

test("a lookup that comes back after Start over is ignored", async () => {
  let answer: (v: { book: BookInfo | null }) => void = () => {};
  vi.mocked(api.lookupBook).mockReturnValue(new Promise((r) => (answer = r)));
  show();
  await click("stub isbn");
  await screen.findByText("Looking that up…");
  await click("Start over");
  answer({ book });
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.getByText("Scan the barcode on the back of the book.")).toBeInTheDocument();
  expect(screen.queryByText("Is this the book?")).not.toBeInTheDocument();
});

test("Start over is not offered while saving", async () => {
  vi.mocked(api.addCopy).mockReturnValue(new Promise(() => {}));
  show(LINKED);
  await toConfirm();
  await click("Yes");
  await screen.findByText("Saving…");
  expect(screen.queryByRole("button", { name: "Start over" })).not.toBeInTheDocument();
});

test("a save that finishes after the page is gone does not navigate", async () => {
  let ok: (c: CopyView) => void = () => {};
  vi.mocked(api.addCopy).mockReturnValue(new Promise((r) => (ok = r)));
  const view = show(LINKED);
  await toConfirm();
  await click("Yes");
  view.unmount();
  ok(copy);
  await new Promise((r) => setTimeout(r, 20));
  expect(assign).not.toHaveBeenCalled();
});

test("a refused label still in front of the camera is not saved again, and the notice stays", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(409, "label-in-use"));
  show();
  await toConfirm();
  await click("Yes");
  mockOnMount = { want: "label", reading: { kind: "label", code: "t7k2q9xzmb" } };
  await click("stub label");
  expect(await screen.findByText("That label is already on a book. Use a blank one.")).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(screen.getByText("That label is already on a book. Use a blank one.")).toBeInTheDocument();
});

test("after a refusal a different label read is saved, and the same code typed is tried again", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(409, "label-in-use"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await screen.findByText("That label is already on a book. Use a blank one.");
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(409, "label-in-use"));
  await click("stub other label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
  expect(saved()[1]).toStrictEqual({ code: "mmmmmmmmmm", isbn: "9780000000002" });
  await screen.findByText("That label is already on a book. Use a blank one.");
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "mmmmmmmmmm");
  await click("Use this code");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(3));
});

test("the typing fields stop at the server's limits, so a long title cannot loop on a refusal", async () => {
  show();
  await click("No barcode? Type it in");
  expect(screen.getByLabelText("Title")).toHaveAttribute("maxlength", "300");
  expect(screen.getByLabelText("Author")).toHaveAttribute("maxlength", "200");
});

// ---- Task 10: collections, imported copies, labelling from the shelf ----

test("an imported copy with the same ISBN is shown even when the lookup misses, and saving sends no collection", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  vi.mocked(api.getCandidates).mockResolvedValue({ sameIsbn: item("c9", "Dune (imported)", "Imported"), similar: [] });
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  mineIs(two);
  show();
  await click("stub isbn");
  await screen.findByText("Is this the book?");
  expect(screen.getByRole("heading", { name: "Dune (imported)" })).toBeInTheDocument();
  expect(para("From Imported")).toBeInTheDocument();
  expect(api.getCandidates).toHaveBeenCalledWith({ isbn: "9780000000002" });
  await click("Yes");
  expect(para("It stays in Imported.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Collection")).not.toBeInTheDocument();
  await click("stub label");
  await findPara("Paired Dune. It stays in Imported.");
  expect(assign).not.toHaveBeenCalled();
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
});

test("a title match after a lookup offers the copies, and picking one labels that copy", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async (q) => (q.title !== undefined ? { sameIsbn: null, similar: [item("c5", "Dune")] } : { sameIsbn: null, similar: [] }));
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByText("Is it one of these?");
  expect(api.getCandidates).toHaveBeenCalledWith({ title: "Dune" });
  await click(/^This one/);
  expect(para("It stays in Imported.")).toBeInTheDocument();
  await click("stub label");
  await findPara("Paired Dune. It stays in Imported.");
  expect(assign).not.toHaveBeenCalled();
  expect(api.labelCopy).toHaveBeenCalledWith("c5", "t7k2q9xzmb");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("No, it's a different copy continues to a new copy", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async (q) => (q.title !== undefined ? { sameIsbn: null, similar: [item("c5", "Dune")] } : { sameIsbn: null, similar: [] }));
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByText("Is it one of these?");
  await click("No, it's a different copy");
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" }));
  expect(api.labelCopy).not.toHaveBeenCalled();
});

test("a typed title also asks, and a candidates failure still lets a new copy be saved", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async () => ({ sameIsbn: null, similar: [item("c5", "Home Made")] }));
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await screen.findByText("Is it one of these?");
  expect(api.getCandidates).toHaveBeenCalledWith({ title: "Home Made" });
});

test("a failed candidates request is no candidates, for the ISBN and the title", async () => {
  vi.mocked(api.getCandidates).mockRejectedValue(refuse(500, null));
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" }));
});

test("a 401 from the candidates request shows sign-in with the way back", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book });
  vi.mocked(api.getCandidates).mockRejectedValue(refuse(401, "signed-out"));
  show("?label=T7K2Q9XZMB");
  await click("stub isbn");
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2Fpair%3Flabel%3DT7K2Q9XZMB");
});

test("/pair?copy= goes straight to the label step and labels that copy, never adding one", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  expect(api.getCopy).toHaveBeenCalledWith("c1");
  expect(screen.getByRole("heading", { name: "Dune" })).toBeInTheDocument();
  await click("stub label");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(api.labelCopy).toHaveBeenCalledWith("c1", "t7k2q9xzmb");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("/pair?copy= with a code in the address labels without scanning", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show("?copy=c1&label=T7K2Q9XZMB");
  await waitFor(() => expect(api.labelCopy).toHaveBeenCalledWith("c1", "t7k2q9xzmb"));
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("a double tap on a label sends one labelCopy", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockReturnValue(new Promise(() => {}));
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  const b = screen.getByRole("button", { name: "stub label" });
  await act(async () => { b.click(); b.click(); });
  expect(api.labelCopy).toHaveBeenCalledTimes(1);
});

test.each([
  ["label-in-use", "That label is already on a book. Use a blank one."],
  ["label-unknown", "That isn't one of our labels."],
] as const)("/pair?copy= refused %s asks for another label and does not resend the same one", async (why, text) => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockRejectedValue(refuse(409, why));
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await screen.findByText(text);
  expect(wantOf()).toBe("label");
  await click("stub label");
  expect(api.labelCopy).toHaveBeenCalledTimes(1);
  await click("stub other label");
  await waitFor(() => expect(api.labelCopy).toHaveBeenCalledTimes(2));
  expect(api.labelCopy).toHaveBeenLastCalledWith("c1", "mmmmmmmmmm");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test.each([
  ["gone", () => vi.mocked(api.getCopy).mockRejectedValue(refuse(404, "not-found"))],
  ["already labelled or not yours", () => vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: [] } as CopyView)],
])("/pair?copy= for a copy that is %s can't take a label", async (_n, arrange) => {
  arrange();
  show("?copy=c1");
  await screen.findByText("That book can't take a label here.");
  expect(screen.getByRole("link", { name: "My books" })).toHaveAttribute("href", "/");
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(api.labelCopy).not.toHaveBeenCalled();
});

test("labelCopy refused not-allowed says the book has a label and goes back to the start", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockRejectedValue(refuse(409, "not-allowed"));
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await screen.findByText("That book already has a label.");
  expect(wantOf()).toBe("isbn");
});

test("labelCopy refused not-found shows that the book can't take a label", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockRejectedValue(refuse(404, "not-found"));
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await screen.findByText("That book can't take a label here.");
});

test("a lost session on /pair?copy= shows sign-in with the copy in the way back", async () => {
  vi.mocked(api.getCopy).mockRejectedValue(refuse(401, "signed-out"));
  show("?copy=c1");
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2Fpair%3Fcopy%3Dc1");
});

test("a lost session while labelling shows sign-in", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockRejectedValue(refuse(401, "signed-out"));
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

const labelled = (over: Partial<CopyView> = {}) =>
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, ownerCode: "t7k2q9xzmb", book, actions: ["move", "relabel"], ...over } as CopyView);
// The title sits in a <bdi>, so the question is matched on its paragraph.
const ASK = "Replace the label on Dune?";
const CHANGED = "This book's label just changed. Try again.";
async function typeCode(code: string) {
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), code);
  await click("Use this code");
}

test("replace mode asks for a label, confirms, then replaces and goes to the new label's page", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockResolvedValue({ ...copy, code: "h4k7m2p9qr", ownerCode: "h4k7m2p9qr" } as CopyView);
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  expect(api.getCopy).toHaveBeenCalledWith("c1");
  expect(wantOf()).toBe("label");
  await typeCode("h4k7m2p9qr");
  expect(para(ASK)).toBeInTheDocument();
  expect(screen.getByText("Frank Herbert", { selector: "bdi" })).toBeInTheDocument();
  expect(para("Label h4k7m2p9qr")).toHaveClass("label-code");
  expect(api.relabelCopy).not.toHaveBeenCalled();
  await click("Replace");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/h4k7m2p9qr"));
  expect(api.relabelCopy).toHaveBeenCalledTimes(1);
  expect(api.relabelCopy).toHaveBeenCalledWith("c1", "h4k7m2p9qr", "t7k2q9xzmb");
  expect(api.labelCopy).not.toHaveBeenCalled();
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("replace mode with a code in the address still asks before replacing", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockResolvedValue({ ...copy, code: "h4k7m2p9qr", ownerCode: "h4k7m2p9qr" } as CopyView);
  show("?copy=c1&replace=1&label=H4K7M2P9QR");
  expect(await findPara(ASK)).toBeInTheDocument();
  expect(api.relabelCopy).not.toHaveBeenCalled();
  await click("Replace");
  await waitFor(() => expect(api.relabelCopy).toHaveBeenCalledWith("c1", "h4k7m2p9qr", "t7k2q9xzmb"));
});

test("Cancel at the confirm goes back to scanning and saves nothing", async () => {
  labelled();
  // The camera is still on the label: a fresh scanner reads it again.
  mockOnMount = { want: "label", reading: { kind: "label", code: "mmmmmmmmmm" } };
  show("?copy=c1&replace=1");
  await findPara(ASK);
  await click("Cancel");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  expect(wantOf()).toBe("label");
  expect(queryPara(ASK)).not.toBeInTheDocument();
  await sleep(0);
  expect(queryPara(ASK)).not.toBeInTheDocument();
  expect(api.relabelCopy).not.toHaveBeenCalled();
  expect(api.labelCopy).not.toHaveBeenCalled();
  expect(api.addCopy).not.toHaveBeenCalled();
  await typeCode("mmmmmmmmmm");
  expect(para(ASK)).toBeInTheDocument();
});

test("a double tap on Replace sends one relabelCopy", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockReturnValue(new Promise(() => {}));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  const b = screen.getByRole("button", { name: "Replace" });
  await act(async () => { b.click(); b.click(); });
  expect(api.relabelCopy).toHaveBeenCalledTimes(1);
});

test.each([
  ["actions without relabel", { actions: ["move"] }],
  ["no owner code", { ownerCode: null }],
] as const)("a copy that can't be relabelled shows the cannot step (%s)", async (_n, over) => {
  labelled(over as Partial<CopyView>);
  show("?copy=c1&replace=1");
  await screen.findByText("This book's label can't be replaced here.");
  expect(screen.queryByText("That book can't take a label here.")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to the book" })).toHaveAttribute("href", "/copies/c1");
  expect(screen.queryByRole("link", { name: "My books" })).not.toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(api.relabelCopy).not.toHaveBeenCalled();
});

test("without replace=1, a copy that can't take a label keeps the My books wording", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, ownerCode: "t7k2q9xzmb", book, actions: ["move"] } as CopyView);
  show("?copy=c1");
  await screen.findByText("That book can't take a label here.");
  expect(screen.getByRole("link", { name: "My books" })).toHaveAttribute("href", "/");
});

const OWN = "That's the label already on this book. Scan a new blank one.";

test("scanning the copy's own label does not open the confirm; it says so, keeps scanning, and ignores that code until another is read", async () => {
  labelled();
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label"); // t7k2q9xzmb is the label the copy already has
  expect(await screen.findByText(OWN)).toBeInTheDocument();
  expect(queryPara(ASK)).not.toBeInTheDocument();
  expect(wantOf()).toBe("label");
  await click("stub label"); // still in front of the camera: refused, no second confirm
  expect(queryPara(ASK)).not.toBeInTheDocument();
  await typeCode("t7k2q9xzmb");
  expect(screen.getByText(OWN)).toBeInTheDocument();
  expect(queryPara(ASK)).not.toBeInTheDocument();
  await click("stub other label");
  expect(await findPara(ASK)).toBeInTheDocument();
  expect(api.relabelCopy).not.toHaveBeenCalled();
});

test("the copy's own label in the address does not open the confirm either", async () => {
  labelled();
  show("?copy=c1&replace=1&label=T7K2Q9XZMB");
  expect(await screen.findByText(OWN)).toBeInTheDocument();
  expect(queryPara(ASK)).not.toBeInTheDocument();
  expect(wantOf()).toBe("label");
});

test("a label already on a book is refused with the blank-label notice and scanning resumes", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(refuse(409, "label-in-use"));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await click("stub other label");
  await click("Replace");
  await screen.findByText("That label is already on a book. Use a blank one.");
  expect(api.relabelCopy).toHaveBeenCalledWith("c1", "mmmmmmmmmm", "t7k2q9xzmb");
  expect(wantOf()).toBe("label");
  await click("stub other label");
  expect(queryPara(ASK)).not.toBeInTheDocument();
  expect(api.relabelCopy).toHaveBeenCalledTimes(1);
  expect(api.labelCopy).not.toHaveBeenCalled();
});

test("a replace refused label-unknown says so and scanning resumes", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(refuse(404, "label-unknown"));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  await click("Replace");
  await screen.findByText("That isn't one of our labels.");
  expect(wantOf()).toBe("label");
  await typeCode("mmmmmmmmmm");
  expect(para(ASK)).toBeInTheDocument();
  expect(screen.queryByText("That isn't one of our labels.")).not.toBeInTheDocument();
});

test.each([
  ["scanned", "?copy=c1&replace=1"],
  ["from the address", "?copy=c1&replace=1&label=H4K7M2P9QR"],
] as const)("a replace refused not-allowed (%s) re-reads the copy and asks again with the notice, the scanner closed", async (_n, search) => {
  labelled();
  // The camera is still on the new label the whole time.
  mockOnMount = { want: "label", reading: { kind: "label", code: "h4k7m2p9qr" } };
  vi.mocked(api.relabelCopy).mockRejectedValueOnce(refuse(403, "not-allowed")).mockReturnValue(new Promise(() => {}));
  show(search);
  await findPara(ASK);
  labelled({ ownerCode: "w3n8c5v2tb" });
  await click("Replace");
  await waitFor(() => expect(api.getCopy).toHaveBeenCalledTimes(2));
  await findPara(ASK);
  await sleep(0);
  expect(screen.getByText(CHANGED)).toBeInTheDocument();
  expect(para("Label h4k7m2p9qr")).toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(api.relabelCopy).toHaveBeenCalledTimes(1);
  await click("Replace");
  await waitFor(() => expect(api.relabelCopy).toHaveBeenCalledTimes(2));
  expect(api.relabelCopy).toHaveBeenLastCalledWith("c1", "h4k7m2p9qr", "w3n8c5v2tb");
});

test("a replace refused not-allowed for a copy that can no longer be relabelled shows the cannot step", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(refuse(403, "not-allowed"));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  labelled({ ownerCode: null, actions: [] });
  await click("Replace");
  await screen.findByText("This book's label can't be replaced here.");
  expect(api.relabelCopy).toHaveBeenCalledTimes(1);
});

test.each([
  ["a lost answer", () => new TypeError("Failed to fetch")],
  ["an unreadable answer", () => refuse(200, null)],
  ["label-in-use on a retry", () => refuse(409, "label-in-use")],
] as const)("a replace that landed despite %s goes to the new label's page", async (_n, err) => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(err());
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  labelled({ ownerCode: "h4k7m2p9qr" });
  await click("Replace");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/h4k7m2p9qr"));
  expect(api.getCopy).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Something went wrong saving that. Try again.")).not.toBeInTheDocument();
  expect(screen.queryByText("That label is already on a book. Use a blank one.")).not.toBeInTheDocument();
});

test.each([
  ["a lost answer", () => new TypeError("Failed to fetch"), "Something went wrong saving that. Try again."],
  ["label-in-use", () => refuse(409, "label-in-use"), "That label is already on a book. Use a blank one."],
] as const)("a replace that did not land after %s says so after re-reading the copy", async (_n, err, text) => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(err());
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  await click("Replace");
  await screen.findByText(text);
  expect(api.getCopy).toHaveBeenCalledTimes(2);
  expect(assign).not.toHaveBeenCalled();
});

test("Cancel at the confirm drops a code from the address and opens the scanner", async () => {
  labelled();
  show("?copy=c1&replace=1&label=H4K7M2P9QR");
  await findPara(ASK);
  await click("Cancel");
  expect(wantOf()).toBe("label");
  expect(screen.queryByRole("button", { name: "Use this label" })).not.toBeInTheDocument();
  expect(api.relabelCopy).not.toHaveBeenCalled();
});

test.each(["0", "yes", ""])("replace=%s is a plain ?copy= link", async (v) => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, ownerCode: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show(`?copy=c1&replace=${v}`);
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await waitFor(() => expect(api.labelCopy).toHaveBeenCalledWith("c1", "t7k2q9xzmb"));
  expect(api.relabelCopy).not.toHaveBeenCalled();
});

test("replace mode never offers Start over: every step links back to the book instead", async () => {
  labelled();
  const back = () => {
    expect(screen.queryByRole("button", { name: "Start over" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the book" })).toHaveAttribute("href", "/copies/c1");
    expect(screen.queryByText("Scan the barcode on the back of the book.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "No barcode? Type it in" })).not.toBeInTheDocument();
  };
  vi.mocked(api.relabelCopy).mockRejectedValueOnce(refuse(409, "label-unknown")).mockRejectedValueOnce(refuse(500, null));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  back();
  await typeCode("h4k7m2p9qr");
  back();
  await click("Replace");
  await screen.findByText("That isn't one of our labels.");
  back();
  await typeCode("mmmmmmmmmm");
  await click("Replace");
  await screen.findByText("Something went wrong saving that. Try again.");
  back();
  expect(api.addCopy).not.toHaveBeenCalled();
  expect(api.lookupBook).not.toHaveBeenCalled();
});

test("plain ?copy= still offers Start over", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, ownerCode: null, book, actions: ["label"] } as CopyView);
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  expect(screen.getByRole("button", { name: "Start over" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Back to the book" })).not.toBeInTheDocument();
});

test("a replace refused not-found shows that the label can't be replaced", async () => {
  labelled();
  vi.mocked(api.relabelCopy).mockRejectedValue(refuse(404, "not-found"));
  show("?copy=c1&replace=1");
  await screen.findByText("Now scan a blank label.");
  await typeCode("h4k7m2p9qr");
  await click("Replace");
  await screen.findByText("This book's label can't be replaced here.");
});

test("without replace=1, ?copy= still labels an unlabelled copy as before", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, ownerCode: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(queryPara(ASK)).not.toBeInTheDocument();
  expect(api.labelCopy).toHaveBeenCalledWith("c1", "t7k2q9xzmb");
  expect(api.relabelCopy).not.toHaveBeenCalled();
});

test("without replace=1, a labelled copy offering relabel can't take a label", async () => {
  labelled();
  show("?copy=c1");
  await screen.findByText("That book can't take a label here.");
  expect(api.labelCopy).not.toHaveBeenCalled();
});

test("the picker is absent with one collection and present with two", async () => {
  show();
  await toConfirm();
  await click("Yes");
  expect(screen.queryByLabelText("Collection")).not.toBeInTheDocument();
});

test("with two collections the picker lists them default first plus New collection, and the pick is sent and remembered", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  const select = await screen.findByLabelText("Collection");
  expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual(["Home library", "Garage", "New collection…"]);
  expect(select).toHaveValue("h");
  await userEvent.selectOptions(select, "g");
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "g" }));
  expect(localStorage.getItem("nll.pair-collection.1")).toBe("g");
});

test("a scan that finds an imported copy tells you it stays where it was, and comes back to scanning", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue({ ...copy, collection: { id: "h", name: "Home library" } });
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "g");
  await click("stub label");
  expect(await findPara("Paired Dune. It stays in Home library.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See it" })).toHaveAttribute("href", "/b/t7k2q9xzmb");
  expect(wantOf()).toBe("isbn");
  expect(assign).not.toHaveBeenCalled();
});

test("a scan that lands in the picked collection comes back to scanning, and options carry dir=auto", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue({ ...copy, collection: { id: "g", name: "Garage" } });
  show();
  await toConfirm();
  await click("Yes");
  const select = await screen.findByLabelText("Collection");
  expect(screen.getByRole("option", { name: "Garage" })).toHaveAttribute("dir", "auto");
  await userEvent.selectOptions(select, "g");
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(screen.queryByText(/It stays in/)).not.toBeInTheDocument();
});

test("the stored pick is preselected", async () => {
  localStorage.setItem("nll.pair-collection.1", "g");
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toHaveValue("g");
  expect(screen.queryByText(/The collection you used last is gone/)).not.toBeInTheDocument();
});

test("a stored pick not in the list falls back to the default with a notice", async () => {
  localStorage.setItem("nll.pair-collection.1", "deleted");
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toHaveValue("h");
  expect(para("The collection you used last is gone, so this goes in Home library.")).toBeInTheDocument();
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "h" })));
});

test("another member's stored pick is never read", async () => {
  localStorage.setItem("nll.pair-collection.2", "g");
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toHaveValue("h");
  expect(screen.queryByText(/The collection you used last is gone/)).not.toBeInTheDocument();
});

test("New collection… creates and selects", async () => {
  mineIs(two);
  vi.mocked(api.createCollection).mockResolvedValue(col("n", "Cabin"));
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  await click("Create");
  await waitFor(() => expect(api.createCollection).toHaveBeenCalledWith("Cabin"));
  await waitFor(() => expect(screen.getByLabelText("Collection")).toHaveValue("n"));
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "n" })));
});

test("a refused new collection name is shown and nothing is saved", async () => {
  mineIs(two);
  vi.mocked(api.createCollection).mockRejectedValue(refuse(409, "name-taken"));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await userEvent.type(screen.getByLabelText("Name"), "Garage");
  await click("Create");
  await screen.findByText("You already have a collection called that.");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("a save refused not-found refreshes the choices and asks again, keeping the label and book", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "g");
  mineIs([col("h", "Home library", true), col("k", "Kitchen")]);
  await click("stub label");
  await screen.findByText("That collection was just deleted. Pick another.");
  const select = await screen.findByLabelText("Collection");
  expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual(["Home library", "Kitchen", "New collection…"]);
  expect(select).toHaveValue("h");
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
  expect(api.addCopy).toHaveBeenLastCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "h" });
});

test("localStorage that throws still lets a book be saved", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  const boom = () => { throw new Error("denied"); };
  vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("Collection");
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "h" });
});

test("a lost session while the collections load shows sign-in", async () => {
  vi.mocked(api.myCollections).mockRejectedValue(refuse(401, "signed-out"));
  show("?label=T7K2Q9XZMB");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("with two collections a code in the address still asks which collection", async () => {
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toBeInTheDocument();
  expect(api.addCopy).not.toHaveBeenCalled();
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "h" }));
});

test("with a label code held, the label step offers Use this label and not Add without a label", async () => {
  mineIs(two);
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByRole("button", { name: "Use this label" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add without a label" })).not.toBeInTheDocument();
});

// ---- Task 10 fix round 1 ----

async function toPicker(pickId = "g") {
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), pickId);
}

test("not-found with the label still in front of the camera: no second save until the person taps", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  await toPicker();
  mineIs([col("h", "Home library", true), col("k", "Kitchen")]);
  mockOnMount = { want: "label", reading: { kind: "label", code: "t7k2q9xzmb" } };
  await click("stub label");
  await screen.findByText("That collection was just deleted. Pick another.");
  await sleep(50);
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Collection")).toHaveValue("h");
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
});

test("not-found with the re-read pending and the camera on the label sends one save, not a loop", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(404, "not-found"));
  await toPicker();
  vi.mocked(api.myCollections).mockReturnValue(new Promise(() => {}));
  mockOnMount = { want: "label", reading: { kind: "label", code: "t7k2q9xzmb" } };
  await click("stub label");
  await screen.findByRole("button", { name: "Use this label" });
  await sleep(100);
  expect(api.addCopy).toHaveBeenCalledTimes(1);
});

test("not-found with fewer than two collections left says where it goes and saves there on a tap", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  await toPicker();
  mineIs([col("h", "Home library", true)]);
  await click("stub label");
  await screen.findByText("That collection was just deleted, so this goes in Home library.");
  expect(screen.queryByLabelText("Collection")).not.toBeInTheDocument();
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
  expect(api.addCopy).toHaveBeenLastCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
});

test("not-found when the re-read fails drops the deleted collection from the known list", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found"));
  await toPicker();
  vi.mocked(api.myCollections).mockRejectedValue(refuse(503, null));
  await click("stub label");
  await screen.findByText("That collection was just deleted, so this goes in Home library.");
  expect(screen.queryByLabelText("Collection")).not.toBeInTheDocument();
});

test("a typed code is kept across a not-found refusal", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  await toPicker();
  mineIs([col("h", "Home library", true), col("k", "Kitchen")]);
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "mmmmmmmmmm");
  await click("Use this code");
  await screen.findByText("That collection was just deleted. Pick another.");
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
  expect(api.addCopy).toHaveBeenLastCalledWith({ code: "mmmmmmmmmm", isbn: "9780000000002", collectionId: "h" });
});

test("a failed re-read on Yes keeps the list already known and the remembered pick", async () => {
  localStorage.setItem("nll.pair-collection.1", "g");
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await waitFor(() => expect(api.myCollections).toHaveBeenCalledTimes(1));
  await sleep(10);
  vi.mocked(api.myCollections).mockRejectedValue(refuse(503, null));
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toHaveValue("g");
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "g" })));
});

test("typing a title while the first list is still loading asks, from the fresh list", async () => {
  const slow = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValue(slow.promise);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show("?label=T7K2Q9XZMB");
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await sleep(20);
  expect(api.addCopy).not.toHaveBeenCalled();
  await act(async () => slow.resolve({ owner, collections: two }));
  expect(await screen.findByLabelText("Collection")).toBeInTheDocument();
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("?label= with a failed first load still asks: the second read answers", async () => {
  vi.mocked(api.myCollections).mockRejectedValueOnce(refuse(503, null)).mockResolvedValue({ owner, collections: two });
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show("?label=T7K2Q9XZMB");
  await sleep(5);
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toBeInTheDocument();
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("when no list can be read, a trouble line with a retry replaces the scanner, and nothing is saved", async () => {
  vi.mocked(api.myCollections).mockRejectedValue(refuse(503, null));
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show("?label=T7K2Q9XZMB");
  await toConfirm();
  await click("Yes");
  await screen.findByText("We couldn't load your collections.");
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(api.addCopy).not.toHaveBeenCalled();
  mineIs(two);
  await click("Try again");
  expect(await screen.findByLabelText("Collection")).toBeInTheDocument();
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "h" })));
});

test("changing the pick clears the 'used last is gone' notice", async () => {
  localStorage.setItem("nll.pair-collection.1", "deleted");
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "g");
  expect(screen.queryByText(/used last is gone/)).not.toBeInTheDocument();
  expect(screen.queryByText((_, el) => el?.textContent?.includes("used last is gone") === true && el.tagName === "P")).not.toBeInTheDocument();
});

test("a re-read that lands after Create does not overwrite the new collection", async () => {
  mineIs(two);
  show();
  await waitFor(() => expect(api.myCollections).toHaveBeenCalledTimes(1));
  await sleep(10);
  const slow = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValue(slow.promise);
  vi.mocked(api.createCollection).mockResolvedValue(col("n", "Cabin"));
  await toConfirm();
  await click("Yes");
  await sleep(10);
  await act(async () => slow.resolve({ owner, collections: two }));
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  const slow2 = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValue(slow2.promise);
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  await click("Create");
  await waitFor(() => expect(screen.getByLabelText("Collection")).toHaveValue("n"));
  await act(async () => slow2.resolve({ owner, collections: two }));
  expect(screen.getByLabelText("Collection")).toHaveValue("n");
});

test("a label scanned while New collection… is selected is kept, and used once the collection is created", async () => {
  mineIs(two);
  vi.mocked(api.createCollection).mockResolvedValue(col("n", "Cabin"));
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await click("stub label");
  await screen.findByText("Create the new collection first, or pick another.");
  expect(api.addCopy).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  await click("Create");
  await waitFor(() => expect(screen.getByLabelText("Collection")).toHaveValue("n"));
  await click("Use this label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "n" }));
});

test("Use this label while New collection… is still selected saves nothing", async () => {
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await click("stub label");
  await click("Use this label");
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("Create sent twice in one tap sends one request", async () => {
  mineIs(two);
  vi.mocked(api.createCollection).mockReturnValue(new Promise(() => {}));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  const b = screen.getByRole("button", { name: "Create" });
  await act(async () => { b.click(); b.click(); });
  expect(api.createCollection).toHaveBeenCalledTimes(1);
});

test("a lost session on Create shows sign-in", async () => {
  mineIs(two);
  vi.mocked(api.createCollection).mockRejectedValue(refuse(401, "signed-out"));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  await click("Create");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("a lost session on the re-read after not-found shows sign-in", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(404, "not-found"));
  await toPicker();
  vi.mocked(api.myCollections).mockRejectedValue(refuse(401, "signed-out"));
  await click("stub label");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("a lost session on the lookup alone shows sign-in", async () => {
  vi.mocked(api.lookupBook).mockRejectedValue(refuse(401, "signed-out"));
  show();
  await click("stub isbn");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("a lost session on the by-ISBN candidates alone shows sign-in", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book });
  vi.mocked(api.getCandidates).mockRejectedValue(refuse(401, "signed-out"));
  show();
  await click("stub isbn");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("a lost session on the typed title's candidates shows sign-in", async () => {
  vi.mocked(api.getCandidates).mockRejectedValue(refuse(401, "signed-out"));
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("a lost session on the by-title candidates after a lookup shows sign-in", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book });
  vi.mocked(api.getCandidates).mockImplementation(async (q) => { if (q.title !== undefined) throw refuse(401, "signed-out"); return { sameIsbn: null, similar: [] }; });
  show();
  await click("stub isbn");
  await screen.findByRole("link", { name: "Sign in with Google" });
});

test("not-allowed on a new copy is a plain failure, not 'already has a label'", async () => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(403, "not-allowed"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText("That book already has a label.")).not.toBeInTheDocument();
});

test("a pick made before a slow re-read lands survives it, even when storage throws", async () => {
  mineIs(two);
  const boom = () => { throw new Error("denied"); };
  vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
  show();
  await waitFor(() => expect(api.myCollections).toHaveBeenCalledTimes(1));
  await sleep(5);
  const slow = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValue(slow.promise);
  await toConfirm();
  await click("Yes");
  await act(async () => slow.resolve({ owner, collections: two }));
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "g");
  expect(screen.getByLabelText("Collection")).toHaveValue("g");
});

test("an older list answer does not overwrite a newer one", async () => {
  const first = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValueOnce(first.promise).mockResolvedValue({ owner, collections: [col("h", "Home library", true), col("k", "Kitchen")] });
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("Collection");
  await act(async () => first.resolve({ owner, collections: two }));
  const opts = Array.from((screen.getByLabelText("Collection") as HTMLSelectElement).options).map((o) => o.text);
  expect(opts).toEqual(["Home library", "Kitchen", "New collection…"]);
});

test("nothing is remembered after a save with no picker", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await findPara("Paired Dune.");
  expect(assign).not.toHaveBeenCalled();
  expect(localStorage.getItem("nll.pair-collection.1")).toBeNull();
});

test.each(["__proto__", "constructor", "", "new", "undefined", "toString"])("a stored %j falls back to the default", async (v) => {
  localStorage.setItem("nll.pair-collection.1", v);
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  expect(await screen.findByLabelText("Collection")).toHaveValue("h");
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  await click("stub label");
  await waitFor(() => expect(api.addCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "h" })));
});

test("the h1 is Pair a book, or the app name when signed out", () => {
  const { unmount } = show();
  expect(screen.getByRole("heading", { level: 1, name: "Pair a book" })).toBeInTheDocument();
  unmount();
  show("", null);
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
});

test("each error slot exists and is empty until there is an error, and aria-invalid follows the error", async () => {
  show();
  await click("No barcode? Type it in");
  const title = screen.getByLabelText("Title");
  const isbn = screen.getByLabelText("ISBN (optional)");
  for (const f of [title, isbn]) {
    expect(f).not.toHaveAttribute("aria-invalid");
    const slot = document.getElementById(f.getAttribute("aria-describedby") ?? "");
    expect(slot).not.toBeNull();
    expect(slot).toHaveTextContent("");
  }
  await click("Continue");
  expect(title).toHaveAttribute("aria-invalid", "true");
  expect(title).toHaveAccessibleDescription("Type the title.");
  expect(isbn).not.toHaveAttribute("aria-invalid");
});

test("the new collection name field is invalid only while its error shows, and the slot is always there", async () => {
  mineIs(two);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "new");
  const name = screen.getByLabelText("Name");
  expect(name).not.toHaveAttribute("aria-invalid");
  expect(document.getElementById(name.getAttribute("aria-describedby") ?? "")).toHaveTextContent("");
  await click("Create");
  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(name).toHaveAccessibleDescription("A collection name is 1 to 60 characters, with no control characters.");
});

// ---- Pair faster: plain /pair comes back to scanning ----

const emma: BookInfo = { isbn: "9780000000002", title: "Emma", authors: ["Jane Austen"], coverUrl: null };

async function pairOnce(label = "stub label") {
  await toConfirm();
  await click("Yes");
  await click(label);
}

test("plain /pair: a save comes back to the barcode step with a note, a link and a count", async () => {
  vi.mocked(api.addCopy).mockResolvedValue({ ...copy, book, collection: null });
  show();
  await pairOnce();
  await waitFor(() => expect(wantOf()).toBe("isbn"));
  expect(assign).not.toHaveBeenCalled();
  expect(para("Paired Dune.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See it" })).toHaveAttribute("href", "/b/t7k2q9xzmb");
  expect(para("1 paired this time")).toBeInTheDocument();
  expect(para("Scan the barcode on the back of the next book.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Done" })).toHaveAttribute("href", "/");
  expect(screen.getByRole("heading", { level: 1, name: "Pair a book" })).toHaveFocus();
});

test("a second pair replaces the note and counts two", async () => {
  vi.mocked(api.addCopy).mockResolvedValueOnce(copy).mockResolvedValueOnce({ ...copy, copyId: "c2", code: "mmmmmmmmmm", book: emma });
  show();
  await pairOnce();
  await findPara("Paired Dune.");
  await pairOnce("stub other label");
  expect(await findPara("Paired Emma.")).toBeInTheDocument();
  expect(queryPara("Paired Dune.")).not.toBeInTheDocument();
  expect(para("2 paired this time")).toBeInTheDocument();
});

test("the label just paired, still in view, is not sent for the next book", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await pairOnce();
  await findPara("Paired Dune.");
  mockOnMount = { want: "label", reading: { kind: "label", code: "t7k2q9xzmb" } };
  await toConfirm();
  await click("Yes");
  await waitFor(() => expect(wantOf()).toBe("label"));
  expect(api.addCopy).toHaveBeenCalledTimes(1);
});

test("nothing typed for the last book is left in the form for the next", async () => {
  vi.mocked(api.addCopy).mockResolvedValue({ ...copy, book: emma });
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Emma");
  await userEvent.type(screen.getByLabelText("Author"), "Jane Austen");
  await click("Continue");
  await click("stub label");
  await findPara("Paired Emma.");
  expect(wantOf()).toBe("isbn");
  await click("No barcode? Type it in");
  expect(screen.getByLabelText("Title")).toHaveValue("");
  expect(screen.getByLabelText("Author")).toHaveValue("");
});

test("a book picked from Is it one of these? comes back to scanning too", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async (q) => (q.title !== undefined ? { sameIsbn: null, similar: [item("c5", "Dune")] } : { sameIsbn: null, similar: [] }));
  vi.mocked(api.labelCopy).mockResolvedValue({ ...copy, copyId: "c5" });
  show();
  await toConfirm();
  await click("Yes");
  await click(/^This one/);
  await click("stub label");
  await waitFor(() => expect(wantOf()).toBe("isbn"));
  expect(assign).not.toHaveBeenCalled();
  expect(api.labelCopy).toHaveBeenCalledWith("c5", "t7k2q9xzmb");
  expect(para("Paired Dune. It stays in Imported.")).toBeInTheDocument();
});

test("a double tap on the last step saves once and counts once", async () => {
  let release: (c: CopyView) => void = () => {};
  vi.mocked(api.addCopy).mockReturnValue(new Promise((r) => (release = r)));
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.type(screen.getByLabelText("Or type the code printed under it"), "t7k2q9xzmb");
  await userEvent.dblClick(screen.getByRole("button", { name: "Use this code" }));
  release(copy);
  await findPara("Paired Dune.");
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(para("1 paired this time")).toBeInTheDocument();
});

test("?copy= still ends on the book's page", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  vi.mocked(api.labelCopy).mockResolvedValue(copy);
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  await click("stub label");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(screen.queryByText(/^Paired/)).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "See it" })).not.toBeInTheDocument();
});

test.each(["?label=T7K2Q9XZMB", "?label=nonsense"])("%s still ends on the book's page", async (search) => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show(search);
  await toConfirm();
  await click("Yes");
  if (search === "?label=nonsense") await click("stub label");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
  expect(api.addCopy).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/^Paired/)).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "See it" })).not.toBeInTheDocument();
});

// ---- Pair faster: fix round 1 ----

const sentCodes = () => vi.mocked(api.addCopy).mock.calls.map((c) => c[0].code);
const GONE_ONE = "That collection was just deleted, so this goes in Home library.";

test.each([
  ["a save refused because the collection was deleted", async () => {
    vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
    await toPicker();
    mineIs([col("h", "Home library", true)]);
    await click("stub label");
    await screen.findByText(GONE_ONE);
  }],
  ["a label read while New collection… is picked", async () => {
    await toPicker("new");
    await click("stub label");
    await screen.findByText("Create the new collection first, or pick another.");
  }],
])("after %s, Start over forgets the label: the next book asks for a scan", async (_n, arrange) => {
  await arrange();
  const before = sentCodes().length;
  await click("Start over");
  vi.mocked(api.lookupBook).mockResolvedValue({ book: emma });
  await click("stub isbn");
  await screen.findByText("Is this the book?");
  await click("Yes");
  await screen.findByText("Now scan a blank label.");
  expect(wantOf()).toBe("label");
  expect(screen.queryByRole("button", { name: "Use this label" })).not.toBeInTheDocument();
  expect(sentCodes().length).toBe(before);
});

test("?label=: Start over keeps the code from the address", async () => {
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show(LINKED);
  await toConfirm();
  await click("Start over");
  await toConfirm();
  await click("Yes");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/t7k2q9xzmb"));
});

test("after Use this label pairs, the next book asks for a scan, not the same label", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  await toPicker();
  mineIs([col("h", "Home library", true)]);
  await click("stub label");
  await screen.findByText(GONE_ONE);
  await click("Use this label");
  await findPara("Paired Dune.");
  await toConfirm();
  await click("Yes");
  await screen.findByText("Now scan a blank label.");
  expect(wantOf()).toBe("label");
  expect(screen.queryByRole("button", { name: "Use this label" })).not.toBeInTheDocument();
  expect(api.addCopy).toHaveBeenCalledTimes(2);
});

test("?label= refused, then another label read, still ends on the book's page", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(409, "label-in-use")).mockResolvedValue({ ...copy, code: "mmmmmmmmmm" });
  show(LINKED);
  await toConfirm();
  await click("Yes");
  await screen.findByText("That label is already on a book. Use a blank one.");
  await click("stub other label");
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/b/mmmmmmmmmm"));
  expect(screen.queryByText(/^Paired/)).not.toBeInTheDocument();
});

test("'used last is gone' is not shown again for the next book", async () => {
  localStorage.setItem("nll.pair-collection.1", "deleted");
  mineIs(two);
  vi.mocked(api.addCopy).mockResolvedValue(copy);
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("Collection");
  expect(para("The collection you used last is gone, so this goes in Home library.")).toBeInTheDocument();
  await click("stub label");
  await findPara("Paired Dune.");
  await toConfirm();
  await click("Yes");
  await screen.findByLabelText("Collection");
  expect(queryPara("The collection you used last is gone, so this goes in Home library.")).not.toBeInTheDocument();
});

test("a late 'collection deleted' answer does not land on the next book", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(404, "not-found")).mockResolvedValue(copy);
  await toPicker();
  const slow = deferred<Awaited<ReturnType<typeof api.myCollections>>>();
  vi.mocked(api.myCollections).mockReturnValueOnce(slow.promise);
  await click("stub label");
  await click("Use this label");
  await findPara("Paired Dune.");
  await act(async () => slow.resolve({ owner, collections: [col("h", "Home library", true), col("k", "Kitchen")] }));
  await sleep(20);
  expect(wantOf()).toBe("isbn");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("the note's status region is there, empty, while saving, and is the one that fills", async () => {
  let release: (c: CopyView) => void = () => {};
  vi.mocked(api.addCopy).mockReturnValue(new Promise((r) => (release = r)));
  show();
  await pairOnce();
  await screen.findByText("Saving…");
  const region = screen.getByRole("status");
  expect(region).toBeEmptyDOMElement();
  release(copy);
  await findPara("Paired Dune.");
  expect(screen.getByRole("status")).toBe(region);
  expect(region).toHaveTextContent("Paired Dune.");
});

test("a refused camera is not asked for again after each book", async () => {
  vi.mocked(api.addCopy).mockResolvedValue({ ...copy, book: emma });
  show();
  await click("stub denied");
  const denied = "Camera access was refused. You can allow it in your browser's settings, or type instead.";
  expect(screen.getByText(denied)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Title"), "Emma");
  await click("Continue");
  await userEvent.type(await screen.findByLabelText("Or type the code printed under it"), "t7k2q9xzmb");
  await click("Use this code");
  await findPara("Paired Emma.");
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(screen.getByText(denied)).toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveValue("");
  await userEvent.type(screen.getByLabelText("Title"), "Emma");
  await click("Continue");
  expect(await screen.findByLabelText("Or type the code printed under it")).toBeInTheDocument();
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  expect(screen.getByText(denied)).toBeInTheDocument();
});

test("after a refused camera, Start over tries the camera again", async () => {
  show();
  await click("stub denied");
  await userEvent.type(screen.getByLabelText("Title"), "Emma");
  await click("Continue");
  await screen.findByLabelText("Or type the code printed under it");
  expect(screen.queryByTestId("scanner")).not.toBeInTheDocument();
  await click("Start over");
  expect(wantOf()).toBe("isbn");
});

test("plain /pair: a picked copy gone before the save offers Start over and keeps the count", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async (q) => (q.title !== undefined ? { sameIsbn: null, similar: [item("c5", "Dune")] } : { sameIsbn: null, similar: [] }));
  vi.mocked(api.labelCopy).mockResolvedValueOnce({ ...copy, copyId: "c5" }).mockRejectedValueOnce(refuse(404, "not-found"));
  show();
  await toConfirm();
  await click("Yes");
  await click(/^This one/);
  await click("stub label");
  await findPara("Paired Dune. It stays in Imported.");
  await toConfirm();
  await click("Yes");
  await click(/^This one/);
  await click("stub other label");
  await screen.findByText("That book can't take a label here.");
  await click("Start over");
  expect(wantOf()).toBe("isbn");
  expect(para("1 paired this time")).toBeInTheDocument();
  expect(assign).not.toHaveBeenCalled();
});

// ---- Add without a label ----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BARE = "Add without a label";
const ADDED = "Added Dune. Put a label on it when you're home.";
// The server answers with the copy made under the id sent, so an ordinary add echoes it back.
const echo = (over: Partial<CopyView> = {}) =>
  vi.mocked(api.addUnlabelledCopy).mockImplementation(async (i) => ({ ...copy, code: null, ownerCode: null, copyId: i.copyId, ...over }));
const sentIds = () => vi.mocked(api.addUnlabelledCopy).mock.calls.map((c) => c[0].copyId);
const bare = () => screen.queryByRole("button", { name: BARE });
const addBare = async () => userEvent.click(await screen.findByRole("button", { name: BARE }));

test("a new book can be added without a label, and the run carries on", async () => {
  echo();
  show();
  await toConfirm();
  await click("Yes");
  await addBare();
  await findPara(ADDED);
  expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1);
  expect(api.addUnlabelledCopy).toHaveBeenCalledWith({ copyId: expect.stringMatching(UUID), isbn: "9780000000002" });
  expect(api.addCopy).not.toHaveBeenCalled();
  const answered = await vi.mocked(api.addUnlabelledCopy).mock.results[0].value;
  expect(screen.getByRole("link", { name: "See it" })).toHaveAttribute("href", `/copies/${answered.copyId}`);
  expect(para("1 paired this time")).toBeInTheDocument();
  expect(wantOf()).toBe("isbn");
  expect(assign).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { level: 1, name: "Pair a book" })).toHaveFocus();
});

test("the next book in the run gets a new copy id", async () => {
  echo();
  show();
  await toConfirm();
  await click("Yes");
  await addBare();
  await findPara(ADDED);
  echo({ book: emma });
  vi.mocked(api.lookupBook).mockResolvedValue({ book: emma });
  await click("stub isbn");
  await screen.findByText("Is this the book?");
  await click("Yes");
  await addBare();
  await findPara("Added Emma. Put a label on it when you're home.");
  const ids = sentIds();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toMatch(UUID);
  expect(ids[1]).not.toBe(ids[0]);
  expect(para("2 paired this time")).toBeInTheDocument();
});

test("a retry after a failed save sends the same copy id", async () => {
  vi.mocked(api.addUnlabelledCopy).mockRejectedValueOnce(new Error("network"));
  show();
  await toConfirm();
  await click("Yes");
  await addBare();
  expect(await screen.findByText("Something went wrong saving that. Try again.")).toBeInTheDocument();
  echo();
  await click("Try again");
  await findPara(ADDED);
  const ids = sentIds();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(api.addUnlabelledCopy).toHaveBeenLastCalledWith({ copyId: ids[0], isbn: "9780000000002" });
  expect(api.addCopy).not.toHaveBeenCalled();
});

test("a double tap on Add without a label sends one request", async () => {
  const slow = deferred<CopyView>();
  vi.mocked(api.addUnlabelledCopy).mockReturnValue(slow.promise);
  show();
  await toConfirm();
  await click("Yes");
  await userEvent.dblClick(await screen.findByRole("button", { name: BARE }));
  await act(async () => slow.resolve({ ...copy, code: null, copyId: sentIds()[0] }));
  await findPara(ADDED);
  expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1);
  expect(para("1 paired this time")).toBeInTheDocument();
});

test("Add without a label uses the picked collection", async () => {
  echo({ collection: { id: "g", name: "Garage" } });
  await toPicker("g");
  await addBare();
  await findPara(ADDED);
  expect(api.addUnlabelledCopy).toHaveBeenCalledWith({ copyId: expect.stringMatching(UUID), isbn: "9780000000002", collectionId: "g" });
});

test("Add without a label waits while a new collection is uncreated", async () => {
  vi.mocked(api.createCollection).mockResolvedValue(col("n", "Cabin"));
  echo();
  await toPicker("new");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  expect(bare()).not.toBeInTheDocument();
  expect(api.addUnlabelledCopy).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText("Name"), "Cabin");
  await click("Create");
  await waitFor(() => expect(screen.getByLabelText("Collection")).toHaveValue("n"));
  await addBare();
  await waitFor(() => expect(api.addUnlabelledCopy).toHaveBeenCalledWith(expect.objectContaining({ collectionId: "n" })));
});

test("Add without a label is not offered for a copy already on the shelf", async () => {
  vi.mocked(api.getCandidates).mockResolvedValue({ sameIsbn: item("c9", "Dune"), similar: [] });
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByText("Now scan a blank label.");
  expect(para("It stays in Imported.")).toBeInTheDocument();
  expect(bare()).not.toBeInTheDocument();
});

test("Add without a label is not offered for a copy picked from similar", async () => {
  vi.mocked(api.getCandidates).mockImplementation(async (q) => (q.title !== undefined ? { sameIsbn: null, similar: [item("c5", "Dune")] } : { sameIsbn: null, similar: [] }));
  show();
  await toConfirm();
  await click("Yes");
  await click(/^This one/);
  await screen.findByText("Now scan a blank label.");
  expect(bare()).not.toBeInTheDocument();
});

test("Add without a label is not offered on /pair?copy=", async () => {
  vi.mocked(api.getCopy).mockResolvedValue({ ...copy, code: null, book, actions: ["label"] } as CopyView);
  show("?copy=c1");
  await screen.findByText("Now scan a blank label.");
  expect(bare()).not.toBeInTheDocument();
});

test("Add without a label is not offered while collections are unknown", async () => {
  vi.mocked(api.myCollections).mockRejectedValue(refuse(503, null));
  show();
  await toConfirm();
  await click("Yes");
  await screen.findByText("We couldn't load your collections.");
  expect(bare()).not.toBeInTheDocument();
});

test("a collection deleted before Add without a label is read again", async () => {
  vi.mocked(api.addUnlabelledCopy).mockRejectedValueOnce(refuse(404, "not-found"));
  await toPicker("g");
  mineIs([col("h", "Home library", true), col("k", "Kitchen")]);
  const reads = vi.mocked(api.myCollections).mock.calls.length;
  await addBare();
  await screen.findByText("That collection was just deleted. Pick another.");
  expect(vi.mocked(api.myCollections).mock.calls.length).toBeGreaterThan(reads);
  const select = screen.getByLabelText("Collection");
  expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual(["Home library", "Kitchen", "New collection…"]);
  expect(select).toHaveValue("h");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  echo();
  await addBare();
  await findPara(ADDED);
  // Nothing was made by the refused try, so the same book keeps its id.
  expect(api.addUnlabelledCopy).toHaveBeenLastCalledWith({ copyId: sentIds()[0], isbn: "9780000000002", collectionId: "h" });
});

test("a book the lookup can't find goes to typing", async () => {
  vi.mocked(api.addUnlabelledCopy).mockRejectedValue(refuse(404, "book-not-found"));
  show();
  await toConfirm();
  await click("Yes");
  await addBare();
  expect(await screen.findByText("We couldn't find that book. Type the title instead.")).toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toBeInTheDocument();
  expect(screen.getByLabelText("ISBN (optional)")).toHaveValue("9780000000002");
});

test("a typed title after a scanned ISBN that missed sends that ISBN", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  echo();
  show();
  await click("stub isbn");
  await click("Type the title");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await addBare();
  await waitFor(() => expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.addUnlabelledCopy).mock.calls[0][0]).toStrictEqual({ copyId: sentIds()[0], title: "Home Made", authors: [], isbn: "9780000000002" });
});

test("a typed title with no ISBN sends none", async () => {
  echo();
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await userEvent.type(screen.getByLabelText("Author"), "A. Person");
  await click("Continue");
  await addBare();
  await waitFor(() => expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.addUnlabelledCopy).mock.calls[0][0]).toStrictEqual({ copyId: sentIds()[0], title: "Home Made", authors: ["A. Person"] });
});

test.each([
  ["a code that doesn't parse", "?label=nonsense"],
  ["a refused code", LINKED],
])("from a label link with %s, Add without a label opens the copy page", async (_n, search) => {
  vi.mocked(api.addCopy).mockRejectedValue(refuse(409, "label-in-use"));
  echo();
  show(search);
  await toConfirm();
  await click("Yes");
  await screen.findByText("Now scan a blank label.");
  await addBare();
  await waitFor(() => expect(assign).toHaveBeenCalledWith(`/copies/${sentIds()[0]}`));
  expect(screen.queryByText(/^Added/)).not.toBeInTheDocument();
});

test("from a label link, a copy answered in another collection says it stays there and opens by id", async () => {
  mineIs(two);
  echo({ collection: { id: "i", name: "Imported" } });
  show("?label=nonsense");
  await toConfirm();
  await click("Yes");
  await userEvent.selectOptions(await screen.findByLabelText("Collection"), "g");
  await addBare();
  expect(await findPara("This book was already in Imported; it stays there.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", `/copies/${sentIds()[0]}`);
  expect(assign).not.toHaveBeenCalled();
});

test("an existing unlabelled copy answered in another collection says it stays there", async () => {
  echo({ collection: { id: "i", name: "Imported" } });
  await toPicker("g");
  await addBare();
  expect(await findPara(`${ADDED} It stays in Imported.`)).toBeInTheDocument();
  expect(para("1 paired this time")).toBeInTheDocument();
});

test("a copy answered under another id was already on the shelf: its own link, and not counted", async () => {
  vi.mocked(api.addUnlabelledCopy).mockResolvedValue({ ...copy, code: null, copyId: "c7", collection: { id: "i", name: "Imported" } });
  await toPicker("g");
  await addBare();
  expect(await findPara("Dune was already on your shelf. It stays in Imported.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See it" })).toHaveAttribute("href", "/copies/c7");
  expect(screen.queryByText(/paired this time/)).not.toBeInTheDocument();
  expect(wantOf()).toBe("isbn");
});

test("a typed title sends no ISBN once the scanned one is cleared from the field", async () => {
  vi.mocked(api.lookupBook).mockResolvedValue({ book: null });
  echo();
  show();
  await click("stub isbn");
  await click("Type the title");
  await userEvent.clear(screen.getByLabelText("ISBN (optional)"));
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await click("Continue");
  await addBare();
  await waitFor(() => expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.addUnlabelledCopy).mock.calls[0][0]).toStrictEqual({ copyId: sentIds()[0], title: "Home Made", authors: [] });
});

test("a typed title with a typed ISBN-10 sends it in 13-digit form", async () => {
  echo();
  show();
  await click("No barcode? Type it in");
  await userEvent.type(screen.getByLabelText("Title"), "Home Made");
  await userEvent.type(screen.getByLabelText("ISBN (optional)"), "0-00-000000-0");
  await click("Continue");
  await addBare();
  await waitFor(() => expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.addUnlabelledCopy).mock.calls[0][0]).toStrictEqual({ copyId: sentIds()[0], title: "Home Made", authors: [], isbn: "9780000000002" });
});

test("a lost session on Add without a label shows sign-in", async () => {
  vi.mocked(api.addUnlabelledCopy).mockRejectedValue(refuse(401, "signed-out"));
  show();
  await toConfirm();
  await click("Yes");
  await addBare();
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
});

test("a labelled pair works where randomUUID throws: no copy id is made for it", async () => {
  const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() => { throw new Error("not a secure context"); });
  try {
    vi.mocked(api.addCopy).mockResolvedValue(copy);
    show();
    await pairOnce();
    await findPara("Paired Dune.");
    await pairOnce("stub other label");
    await waitFor(() => expect(api.addCopy).toHaveBeenCalledTimes(2));
    expect(para("2 paired this time")).toBeInTheDocument();
    expect(uuid).not.toHaveBeenCalled();
  } finally {
    uuid.mockRestore();
  }
});

// ---- Add without a label: fix round 1 ----

test("after a refused add without a label, a labelled save's Try again resends the label, not an add without one", async () => {
  vi.mocked(api.addUnlabelledCopy).mockRejectedValueOnce(refuse(404, "not-found"));
  vi.mocked(api.addCopy).mockRejectedValueOnce(new Error("network")).mockResolvedValue(copy);
  await toPicker("g");
  mineIs([col("h", "Home library", true), col("k", "Kitchen")]);
  await addBare();
  await screen.findByText("That collection was just deleted. Pick another.");
  await click("stub label");
  expect(await screen.findByText("Something went wrong saving that. Try again.")).toBeInTheDocument();
  await click("Try again");
  await findPara("Paired Dune.");
  expect(api.addCopy).toHaveBeenCalledTimes(2);
  expect(api.addCopy).toHaveBeenLastCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002", collectionId: "h" });
  expect(api.addUnlabelledCopy).toHaveBeenCalledTimes(1);
});

test("a labelled save whose answer went missing is not offered without a label, until the next book", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce(refuse(409, "label-in-use"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await screen.findByText("Something went wrong saving that. Try again.");
  await click("Try again");
  await screen.findByText("That label is already on a book. Use a blank one.");
  expect(screen.getByText("Now scan a blank label.")).toBeInTheDocument();
  expect(bare()).not.toBeInTheDocument();
  await click("Start over");
  await toConfirm();
  await click("Yes");
  expect(await screen.findByRole("button", { name: BARE })).toBeInTheDocument();
  expect(api.addUnlabelledCopy).not.toHaveBeenCalled();
});

test("a first-try label-in-use still offers Add without a label", async () => {
  vi.mocked(api.addCopy).mockRejectedValueOnce(refuse(409, "label-in-use"));
  show();
  await toConfirm();
  await click("Yes");
  await click("stub label");
  await screen.findByText("That label is already on a book. Use a blank one.");
  expect(await screen.findByRole("button", { name: BARE })).toBeInTheDocument();
});

test("where randomUUID throws, Add without a label says so and a scanned label still saves", async () => {
  const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() => { throw new Error("not a secure context"); });
  try {
    vi.mocked(api.addCopy).mockResolvedValue(copy);
    show();
    await toConfirm();
    await click("Yes");
    await addBare();
    expect(await screen.findByText("This can't be added without a label here. Scan a label instead.")).toBeInTheDocument();
    expect(api.addUnlabelledCopy).not.toHaveBeenCalled();
    await click("stub label");
    await findPara("Paired Dune.");
    expect(api.addCopy).toHaveBeenCalledWith({ code: "t7k2q9xzmb", isbn: "9780000000002" });
  } finally {
    uuid.mockRestore();
  }
});
