import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import * as api from "./api";
import { clearCount, newEpoch, remember } from "./readMemory";
import { item, shelfOf, summary } from "./screens/shelfFixtures";

vi.mock("./api");

const natalie = { id: "1", name: "Natalie", email: "n@example.com", pictureUrl: null, isAdmin: true };
const reload = vi.fn();
const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getMe).mockResolvedValue(null);
  vi.mocked(api.logout).mockResolvedValue();
  // Me reads the stats on every visit; an empty member's answer keeps these tests about the shell.
  vi.mocked(api.getMyStats).mockResolvedValue({
    owned: 0, collections: [], outNow: 0, holdingNow: 0, lentAllTime: 0, borrowedAllTime: 0,
    addedByYear: [], addedByMonth: [], topAuthors: [], lentTo: 0, topBorrower: null, topLender: null, mostTravelled: null, labelled: 0,
  });
  reload.mockReset();
  assign.mockReset();
  vi.stubGlobal("location", { pathname: "/", search: "", hash: "", reload, assign });
  // localStorage is the test setup's in-memory one (the labels page and the read memory's epoch use it).
  // Walls save their place per path as they unmount; each test starts with none.
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

function at(url: string) {
  // Split by hand: new URL("//b/abc") would read "b" as a host.
  const [rest, hash = ""] = url.split(/(?=#)/);
  const [pathname, search = ""] = rest.split(/(?=\?)/);
  vi.stubGlobal("location", { pathname, search, hash, reload, assign });
}

test("while loading shows only the heading", () => {
  vi.mocked(api.getMe).mockReturnValue(new Promise(() => {}));
  render(<App />);
  expect(screen.getByRole("heading", { name: "Natalie's Little Library" })).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("signed in at /me shows Me", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "Me" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Me" })).toHaveAttribute("aria-current", "page");
});

test("/more shows Me and rewrites the address to /me", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/more?x=1#top");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "Me" })).toBeInTheDocument();
  expect(replace).toHaveBeenCalledExactlyOnceWith(null, "", "/me?x=1#top");
});

test("a failed getMe is treated as signed out", async () => {
  vi.mocked(api.getMe).mockRejectedValue(new Error("network"));
  render(<App />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("refused is shown, then removed from the address bar", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/?refused=not-invited");
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("invite-only");
  expect(replace).toHaveBeenCalled();
  expect(replace.mock.calls.at(-1)?.[2]).toBe("/");
});

test("returnTo drops refused and keeps other parameters", async () => {
  at("/?x=1&refused=removed&y=2");
  render(<App />);
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", `/auth/login?returnTo=${encodeURIComponent("/?x=1&y=2")}`);
});

test("returnTo is the bare path when refused was the only parameter", async () => {
  at("/?refused=removed");
  render(<App />);
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2F");
});

test("sign out goes to / only after the API call resolves", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  let finish!: () => void;
  vi.mocked(api.logout).mockReturnValue(new Promise<void>((r) => { finish = r; }));
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(api.logout).toHaveBeenCalledOnce();
  expect(assign).not.toHaveBeenCalled();
  finish();
  await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith("/"));
});

test("a failed sign-out says so, stays signed in, and does not reload", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.logout).mockRejectedValue(new Error("offline"));
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't sign out. Check your connection and try again.");
  expect(screen.getByRole("heading", { level: 1, name: "Me" })).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});

test("a path starting with // still renders and loads the member once", async () => {
  at("//b/abc");
  render(<App />);
  expect(await screen.findByText("We couldn't find that page.")).toBeInTheDocument();
  expect(api.getMe).toHaveBeenCalledOnce();
  expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
  expect(api.getLabel).not.toHaveBeenCalled();
});

test("on a label page, signed out, the sign-in link returns to that page", async () => {
  vi.mocked(api.getLabel).mockResolvedValue({
    kind: "public", code: "abc", book: { title: "Dune", authors: [], coverUrl: null },
  });
  at("/b/abc");
  render(<App />);
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2Fb%2Fabc");
  expect(api.getLabel).toHaveBeenCalledWith("abc");
});

test("the pair page signed out signs back in to /pair with its label", async () => {
  at("/pair?label=T7K2Q9XZMB");
  render(<App />);
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2Fpair%3Flabel%3DT7K2Q9XZMB");
});

test("the labels page signed out signs back in to /labels", async () => {
  at("/labels");
  render(<App />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/auth/login?returnTo=%2Flabels");
});

test("the labels page signed in shows the sheet picker", async () => {
  at("/labels");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  render(<App />);
  expect(await screen.findByLabelText("Label sheet")).toBeInTheDocument();
});

test("removing refused keeps ?label= on the pair page", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/pair?refused=failed&label=T7K2Q9XZMB");
  render(<App />);
  await screen.findByRole("alert");
  expect(replace.mock.calls[0][2]).toBe("/pair?label=T7K2Q9XZMB");
});

test("removing refused keeps the fragment", async () => {
  const replace = vi.spyOn(history, "replaceState");
  vi.mocked(api.getLabel).mockResolvedValue({ kind: "unknown" });
  at("/b/abc?refused=failed#x");
  render(<App />);
  await screen.findByRole("alert");
  expect(replace).toHaveBeenCalledOnce();
  expect(replace.mock.calls[0][2]).toBe("/b/abc#x");
});

test("replaceState is not called when there is no refused parameter", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/?x=1");
  render(<App />);
  await screen.findByRole("link", { name: "Sign in with Google" });
  expect(replace).not.toHaveBeenCalled();
});

test("if replaceState throws the page still renders the refusal and sign-in link", async () => {
  vi.spyOn(history, "replaceState").mockImplementation(() => { throw new DOMException("no", "SecurityError"); });
  at("/?refused=failed");
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in didn't finish");
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
  expect(api.getMe).toHaveBeenCalledOnce();
});

test.each([
  ["not-invited", "This library is invite-only right now. Ask Natalie to add you."],
  ["removed", "This account no longer has access."],
  ["unverified", "Google hasn't verified that email address yet."],
  ["failed", "Sign-in didn't finish. Please try again."],
  ["unavailable", "The library is having trouble right now. Please try again later."],
  ["something-else", "Sign-in didn't finish. Please try again."],
])("refusal %s is explained", async (reason, text) => {
  at(`/?refused=${reason}`);
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(screen.getByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
});

test("a refusal shows above the screen on another route", async () => {
  vi.mocked(api.getLabel).mockResolvedValue({ kind: "unknown" });
  at("/b/abc?refused=removed");
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("This account no longer has access.");
  expect(await screen.findByText("This label isn't one of ours.")).toBeInTheDocument();
});

test("no refusal alert when not refused", async () => {
  render(<App />);
  await screen.findByRole("link", { name: "Sign in with Google" });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a 503 from getMe shows the trouble message and Try again, with no sign-in link", async () => {
  const { ApiError } = await vi.importActual<typeof import("./api")>("./api");
  vi.mocked(api.getMe).mockRejectedValue(new ApiError(503, "unavailable"));
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The library is having trouble right now. Please try again later.");
  expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(reload).toHaveBeenCalledOnce();
});

test("a restored page reloads; a fresh one does not", async () => {
  render(<App />);
  await screen.findByRole("link", { name: "Sign in with Google" });
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
  expect(reload).not.toHaveBeenCalled();
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(reload).toHaveBeenCalledOnce();
});

test("an unknown path renders the not-found screen", async () => {
  at("/nope");
  render(<App />);
  expect(await screen.findByText("We couldn't find that page.")).toBeInTheDocument();
});

test("signed in at /more, the screen links to the label printer", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  render(<App />);
  expect(await screen.findByRole("link", { name: "Print labels" })).toHaveAttribute("href", "/labels");
});

test("signed in at /, the My books screen shows and Me does not", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [] });
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
});

test("/mine rewrites the address to / and shows My books", async () => {
  const replace = vi.spyOn(history, "replaceState");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [] });
  at("/mine");
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  expect(replace).toHaveBeenCalledWith(null, "", "/");
});

test("/mine still renders if replaceState throws", async () => {
  vi.spyOn(history, "replaceState").mockImplementation(() => { throw new DOMException("no", "SecurityError"); });
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [] });
  at("/mine");
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
});

test.each([
  ["/me", "%2Fme"],
  ["/more", "%2Fme"],
  ["/more?x=1", "%2Fme%3Fx%3D1"],
])("signed out at %s shows sign-in that returns to /me, and no tab bar", async (path, returnTo) => {
  at(path);
  render(<App />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", `/auth/login?returnTo=${returnTo}`);
  expect(main()).not.toBeInTheDocument();
});

test("/more?refused= shows the refusal and rewrites the address once, to /me", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/more?refused=removed");
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("This account no longer has access.");
  expect(replace).toHaveBeenCalledExactlyOnceWith(null, "", "/me");
});

test.each([401, 500, 502])("a %i from getMe is signed out, not the trouble message", async (status) => {
  const { ApiError } = await vi.importActual<typeof import("./api")>("./api");
  vi.mocked(api.getMe).mockRejectedValue(new ApiError(status, null));
  render(<App />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
});

test.each(["constructor", "toString"])("refused=%s falls back to the generic refusal text", async (reason) => {
  at(`/?refused=${reason}`);
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in didn't finish. Please try again.");
});

test("a refusal on a label page keeps returnTo at that page", async () => {
  vi.mocked(api.getLabel).mockResolvedValue({
    kind: "public", code: "abc", book: { title: "Dune", authors: [], coverUrl: null },
  });
  at("/b/abc?refused=removed");
  render(<App />);
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link).toHaveAttribute("href", "/auth/login?returnTo=%2Fb%2Fabc");
});

test("a copy reached by id loads with getCopy and never asks for a label", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.getCopy).mockResolvedValue({
    copyId: "c1", code: null, ownerCode: null, book: { isbn: null, title: "Dune", authors: [], coverUrl: null }, owner: { id: "1", name: "Natalie", pictureUrl: null },
    holder: { kind: "member", person: { id: "1", name: "Natalie", pictureUrl: null } }, request: null, home: true, collection: null, history: [], actions: [],
  });
  at("/copies/c1");
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Dune" })).toBeInTheDocument();
  expect(api.getCopy).toHaveBeenCalledWith("c1");
  expect(api.getLabel).not.toHaveBeenCalled();
});

test("the shelf screens are routed", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [] });
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  vi.mocked(api.listMembers).mockResolvedValue({ members: [] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [] });
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: { id: "2", name: "Ann", pictureUrl: null }, collections: [] });
  vi.mocked(api.getShelf).mockRejectedValue(Object.assign(new api.ApiError(404, null), { status: 404 }));
  for (const [path, text] of [
    ["/holding", "You aren’t holding anyone’s books."],
    ["/members", "No one else is here yet."],
    ["/members/2", "No books here yet."],
    ["/collections/k1", "That collection isn't here."],
  ] as const) {
    at(path);
    const { unmount } = render(<App />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    unmount();
  }
});

test("the import screen is routed", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "1", name: "Natalie", pictureUrl: null }, collections: [] });
  at("/import");
  render(<App />);
  expect(await screen.findByLabelText(/StoryGraph export/)).toBeInTheDocument();
});

const main = () => screen.queryByRole("navigation", { name: "Main" });

test("signed in at /holding, the Main navigation is there and Holding is current", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  at("/holding");
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Holding" })).toHaveAttribute("aria-current", "page");
  expect(within(nav).getAllByRole("link")).toHaveLength(5);
});

test("signed out at /, there is no Main navigation", async () => {
  render(<App />);
  await screen.findByRole("link", { name: "Sign in with Google" });
  expect(main()).not.toBeInTheDocument();
});

test("when the screen's load answers 401 and falls back to sign-in, the navigation goes away", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  // The module is auto-mocked, so the class the screen tests against is the mock; give it the status by hand.
  vi.mocked(api.getHolding).mockRejectedValue(Object.assign(new api.ApiError(401, null), { status: 401 }));
  at("/holding");
  render(<App />);
  await screen.findByRole("link", { name: "Sign in with Google" });
  await waitFor(() => expect(main()).not.toBeInTheDocument());
});

test("while getMe is pending there is no navigation", () => {
  vi.mocked(api.getMe).mockReturnValue(new Promise(() => {}));
  at("/holding");
  render(<App />);
  expect(main()).not.toBeInTheDocument();
});

test("a 503 from getMe shows no navigation", async () => {
  const { ApiError } = await vi.importActual<typeof import("./api")>("./api");
  vi.mocked(api.getMe).mockRejectedValue(new ApiError(503, "unavailable"));
  render(<App />);
  await screen.findByRole("alert");
  expect(main()).not.toBeInTheDocument();
});

test("at /b/x no tab is current until the screen reports one", async () => {
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.getLabel).mockReturnValue(new Promise(() => {}));
  at("/b/x");
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Main" });
  for (const l of within(nav).getAllByRole("link")) expect(l).not.toHaveAttribute("aria-current");
});

test("#root reserves room for the bar only while the bar is shown", async () => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  const { unmount } = render(<App />);
  await screen.findByRole("navigation", { name: "Main" });
  expect(root).toHaveClass("has-tab-bar");
  unmount();
  expect(root).not.toHaveClass("has-tab-bar");
  root.remove();
});

test.each([
  ["an unknown label", "/b/zzz", () => vi.mocked(api.getLabel).mockResolvedValue({ kind: "unknown" })],
  ["a label still loading", "/b/zzz", () => vi.mocked(api.getLabel).mockReturnValue(new Promise(() => {}))],
  ["an unknown path", "/nope", () => {}],
])("signed out on %s: no navigation and no room reserved", async (_name, path, setup) => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  setup();
  at(path);
  const { unmount } = render(<App />);
  await waitFor(() => expect(api.getMe).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  expect(main()).not.toBeInTheDocument();
  expect(root).not.toHaveClass("has-tab-bar");
  unmount();
  root.remove();
});

test("a refused sign-in that started on /mine ends with the address at /", async () => {
  const replace = vi.spyOn(history, "replaceState");
  at("/mine?refused=removed");
  render(<App />);
  await screen.findByRole("alert");
  expect(replace.mock.calls.at(-1)?.[2]).toBe("/");
});

test("Sign out is disabled while a logout is in flight, and again enabled after a failure", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  let fail!: () => void;
  vi.mocked(api.logout).mockReturnValue(new Promise<void>((_, r) => { fail = () => r(new Error("offline")); }));
  render(<App />);
  const button = await screen.findByRole("button", { name: "Sign out" });
  await userEvent.click(button);
  expect(button).toBeDisabled();
  await userEvent.click(button);
  expect(api.logout).toHaveBeenCalledOnce();
  fail();
  await screen.findByRole("alert");
  expect(button).toBeEnabled();
});

test("the sign-out notice clears when the member tries again", async () => {
  at("/me");
  vi.mocked(api.getMe).mockResolvedValue(natalie);
  vi.mocked(api.logout).mockRejectedValueOnce(new Error("offline")).mockReturnValue(new Promise(() => {}));
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  await screen.findByRole("alert");
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

// The boot read remembers the member, so a return visit draws at once and /api/me checks behind it.
const ann = { id: "2", name: "Ann", email: "a@example.com", pictureUrl: null, isAdmin: false };
const readKeys = () => Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)).filter((k) => k?.startsWith("read:"));
const meHeading = () => screen.queryByRole("heading", { level: 1, name: "Me" });

function rememberNatalie() {
  remember("read:me", natalie.id, natalie, clearCount());
  remember("read:mine:requests", natalie.id, [], clearCount());
}

test("a remembered member draws the screen before /api/me answers", () => {
  rememberNatalie();
  vi.mocked(api.getMe).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.myCollections).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.listRequests).mockReturnValue(new Promise(() => {}));
  render(<App />);
  expect(screen.getByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  expect(main()).toBeInTheDocument();
});

test.each([
  ["another member", ann],
  ["signed out", null],
])("/api/me answering %s after a remembered member clears, bumps the epoch and reloads", async (_name, answer) => {
  at("/");
  rememberNatalie();
  let seen: { epoch: string | null; keys: unknown[] } | undefined;
  reload.mockImplementation(() => { seen = { epoch: localStorage.getItem("read-epoch"), keys: readKeys() }; });
  let land: (m: typeof answer) => void = () => {};
  vi.mocked(api.getMe).mockReturnValue(new Promise((r) => { land = r; }));
  render(<App />);
  await act(async () => land(answer));
  expect(reload).toHaveBeenCalledOnce();
  expect(seen).toEqual({ epoch: "1", keys: [] });
  // The reload is the only way on: no sign-in is drawn before it.
  // That the answered member is never *set* shows in no screen (none shows a name); the cross-member wall-place test
  // below pins it, by a wall place restored for the wrong member.
  expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
});

test("signed out with nothing remembered neither reloads nor bumps the epoch", async () => {
  render(<App />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
  expect(localStorage.getItem("read-epoch")).toBeNull();
});

test("the same member answering is remembered, and the screen stays", async () => {
  at("/me");
  rememberNatalie();
  vi.mocked(api.getMe).mockResolvedValue({ ...natalie, name: "Nat" });
  render(<App />);
  expect(meHeading()).toBeInTheDocument();
  await waitFor(() => expect(JSON.parse(sessionStorage.getItem("read:me")!).data.name).toBe("Nat"));
  expect(reload).not.toHaveBeenCalled();
});

test("a 503 with a remembered member keeps the screen; with nothing remembered it is the trouble page", async () => {
  const { ApiError } = await vi.importActual<typeof import("./api")>("./api");
  vi.mocked(api.getMe).mockRejectedValue(new ApiError(503, "unavailable"));
  at("/me");
  rememberNatalie();
  const { unmount } = render(<App />);
  await waitFor(() => expect(api.getMe).toHaveBeenCalled());
  await act(async () => {});
  expect(meHeading()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
  unmount();
  sessionStorage.clear();
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("The library is having trouble right now.");
});

test("the sign-in link bumps the epoch when followed", async () => {
  // jsdom can't follow the link; stop it trying, which leaves React's handler to run.
  const stay = (e: Event) => e.preventDefault();
  document.addEventListener("click", stay);
  try {
    render(<App />);
    const link = await screen.findByRole("link", { name: "Sign in with Google" });
    expect(localStorage.getItem("read-epoch")).toBeNull();
    fireEvent.click(link);
    expect(localStorage.getItem("read-epoch")).toBe("1");
    // A middle click (open in a new tab) fires only auxclick.
    fireEvent(link, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(localStorage.getItem("read-epoch")).toBe("2");
  } finally {
    document.removeEventListener("click", stay);
  }
});

test("a failed network check with a remembered member keeps the screen", async () => {
  vi.mocked(api.getMe).mockRejectedValue(new TypeError("Failed to fetch"));
  at("/me");
  rememberNatalie();
  render(<App />);
  await waitFor(() => expect(api.getMe).toHaveBeenCalled());
  await act(async () => {});
  expect(meHeading()).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});

test("another tab's sign-in or sign-out while /api/me is in flight: the landing doesn't remember the member", async () => {
  at("/me");
  rememberNatalie();
  let land: (m: typeof natalie) => void = () => {};
  vi.mocked(api.getMe).mockReturnValue(new Promise((r) => { land = r; }));
  render(<App />);
  expect(meHeading()).toBeInTheDocument();
  localStorage.setItem("read-epoch", "1");
  await act(async () => land(natalie));
  expect(sessionStorage.getItem("read:me")).toBeNull();
});

const scrollYOwn = Object.getOwnPropertyDescriptor(window, "scrollY");

test.each([
  // /api/me answers Ann on a tab that remembered Natalie; a real reload fires pagehide, which saves the wall's place.
  ["the cross-member reload", true],
  // Natalie signs out (the wall saved its place as it went) and Ann signs in on the same tab.
  ["a sign-out then sign-in", false],
])("after %s, one member's wall place is never restored for another", async (_name, viaReload) => {
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const home = summary({ id: "k1", name: "Home library", isDefault: true, count: 2 });
    const wall = { collections: [home], items: [item({ copyId: "a" }), item({ copyId: "b", home: false })], failed: 0 };
    remember("read:me", natalie.id, natalie, clearCount());
    remember("read:mine:wall", natalie.id, wall, clearCount());
    remember("read:mine:requests", natalie.id, [], clearCount());
    let land: (m: typeof ann) => void = () => {};
    vi.mocked(api.getMe).mockReturnValue(new Promise((r) => { land = r; }));
    vi.mocked(api.myCollections).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.listRequests).mockReturnValue(new Promise(() => {}));
    reload.mockImplementation(() => window.dispatchEvent(new Event("pagehide")));
    const first = render(<App />);
    // Natalie finds a book, picks a filter and scrolls down.
    await userEvent.type(screen.getByRole("searchbox", { name: "Find a book" }), "dune");
    await userEvent.click(screen.getByRole("button", { name: "Lent out" }));
    Object.defineProperty(window, "scrollY", { value: 400, configurable: true });
    window.dispatchEvent(new Event("scroll"));
    if (viaReload) {
      await act(async () => land(ann));
      expect(reload).toHaveBeenCalledOnce();
      first.unmount();
    } else {
      first.unmount();
      newEpoch();
    }
    // Her place was saved, with what she typed, so Ann's boot has something it must not restore.
    const places = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!)
      .filter((k) => k.startsWith("wall:")).map((k) => sessionStorage.getItem(k));
    expect(places).toEqual([expect.stringContaining('"q":"dune"')]);
    if (scrollYOwn) Object.defineProperty(window, "scrollY", scrollYOwn);
    else Reflect.deleteProperty(window, "scrollY");

    // The next page: Ann.
    scrollTo.mockClear();
    const annHome = summary({ id: "k9", name: "Ann's books", isDefault: true, count: 2 });
    vi.mocked(api.getMe).mockResolvedValue(ann);
    vi.mocked(api.myCollections).mockResolvedValue({ owner: { id: "2", name: "Ann", pictureUrl: null }, collections: [annHome] });
    vi.mocked(api.getShelf).mockResolvedValue(shelfOf(annHome, [item({ copyId: "x" }), item({ copyId: "y", home: false })]));
    vi.mocked(api.listRequests).mockResolvedValue({ requests: [] });
    render(<App />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "All" })).toBeInTheDocument());
    await act(async () => {});
    expect(screen.getByRole("searchbox", { name: "Find a book" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Book x, An Author" })).toBeInTheDocument();
  } finally {
    scrollTo.mockRestore();
    if (scrollYOwn) Object.defineProperty(window, "scrollY", scrollYOwn);
    else Reflect.deleteProperty(window, "scrollY");
  }
});

test.each([
  ["/", "/"],
  // The legacy address: Mine draws before App's effect rewrites it to /, and the place was saved at /.
  ["/mine", "/mine"],
])("a remembered wall at %s restores its place with the tab bar's room already made", (_name, path) => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  // Without the room the document is shorter, and a scroll near the bottom would be clamped short of the place.
  const calls: { y: unknown; room: boolean }[] = [];
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(((_x: number, y: number) => {
    calls.push({ y, room: root.classList.contains("has-tab-bar") });
  }) as typeof window.scrollTo);
  try {
    const home = summary({ id: "k1", name: "Home library", isDefault: true, count: 2 });
    remember("read:me", natalie.id, natalie, clearCount());
    remember("read:mine:wall", natalie.id, { collections: [home], items: [item({ copyId: "a" }), item({ copyId: "b" })], failed: 0 }, clearCount());
    remember("read:mine:requests", natalie.id, [], clearCount());
    sessionStorage.setItem(`wall:${natalie.id}:/`, JSON.stringify({ filter: { status: "all", collectionId: null }, scrollY: 600 }));
    vi.mocked(api.getMe).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.myCollections).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.listRequests).mockReturnValue(new Promise(() => {}));
    at(path);
    render(<App />);
    expect(calls).toEqual([{ y: 600, room: true }]);
  } finally {
    scrollTo.mockRestore();
    root.remove();
  }
});
