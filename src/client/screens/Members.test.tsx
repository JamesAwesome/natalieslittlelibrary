import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "../api";
import { clearCount, remember } from "../readMemory";
import { wallKey } from "../wall/memory";
import { Members } from "./Members";
import { ann, item, me, natalie, shelfOf, summary } from "./shelfFixtures";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, listMembers: vi.fn(), memberCollections: vi.fn(), getShelf: vi.fn(), listPeople: vi.fn() };
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [] }); // the friends list reads one per member
  vi.mocked(api.listPeople).mockResolvedValue({ people: [] });
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

const beach = summary({ id: "k9", name: "Beach house", count: 1 });
const kids = summary({ id: "k8", name: "Kids", count: 1 });
const annItem = (copyId: string, k: { id: string; name: string }, over = {}) => item({ copyId, owner: ann, holder: { kind: "member", person: ann }, collection: { id: k.id, name: k.name }, ...over });
const covers = () => screen.queryAllByRole("link", { name: /^Book .*, An Author$/ }).map((l) => l.getAttribute("href"));
const line = (t: string) => (_: string, el: Element | null) => el?.tagName === "P" && el.textContent === t;

function annWall(fail?: string) {
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [beach, kids] });
  vi.mocked(api.getShelf).mockImplementation(async (id) => {
    if (id === fail) throw new api.ApiError(500, null);
    return id === "k9" ? shelfOf(beach, [annItem("x", beach, { home: false })], ann) : shelfOf(kids, [annItem("y", kids)], ann);
  });
}

test("lists other members by name, omitting the signed-in one, each linking to their page", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  render(<Members member={me} returnTo="/members" />);
  const link = await screen.findByRole("link", { name: "Ann" });
  expect(link).toHaveAttribute("href", "/members/2");
  expect(link.tagName).toBe("A");
  expect(screen.queryByText("Natalie")).not.toBeInTheDocument();
});

const sarah = { id: "p1", name: "Sarah", linked: null, holding: [item({ copyId: "h1" }), item({ copyId: "h2" })] };
const grandad = { id: "p2", name: "Grandad", linked: null, holding: [] };
const tom = { id: "p3", name: "Tom", linked: ann, holding: [] }; // linked: already listed as Ann
const group = (name: string) => screen.getByRole("heading", { level: 2, name }).closest("section")!;

test("people you've lent to who aren't on the app follow the members, each opening their entry in People", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [sarah, grandad, tom] });
  render(<Members member={me} returnTo="/members" />);
  const row = await screen.findByRole("link", { name: "Sarah" });
  expect(row).toHaveAttribute("href", "/people#person-p1");
  expect(row).toHaveAccessibleDescription("has 2 books");
  expect(screen.getByRole("link", { name: "Grandad" })).not.toHaveAccessibleDescription();
  expect(screen.queryByRole("link", { name: "Tom" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["On the app", "Not on the app"]);
  expect(within(group("On the app")).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/members/2"]);
  expect(within(group("Not on the app")).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/people#person-p1", "/people#person-p2"]);
});

test("with no one off the app, the list is the members alone, with no group headings", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [tom] });
  render(<Members member={me} returnTo="/members" />);
  await screen.findByRole("link", { name: "Ann" });
  await waitFor(() => expect(api.listPeople).toHaveBeenCalled());
  expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
});

test("no other members yet still shows the people off the app", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [grandad] });
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Grandad" })).toBeInTheDocument();
  expect(within(group("On the app")).getByText("No one else is here yet.")).toBeInTheDocument();
});

test("a failed read of the people off the app leaves the members list as it is", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockRejectedValue(new api.ApiError(500, null));
  render(<Members member={me} returnTo="/members" />);
  await screen.findByRole("link", { name: "Ann" });
  await waitFor(() => expect(api.listPeople).toHaveBeenCalled());
  expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a lost session on the people read shows sign-in", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockRejectedValue(new api.ApiError(401, null));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: /sign in/i })).toBeInTheDocument();
});

test("on a return visit both groups draw at once from memory, and the member rows stay put when the reads land", async () => {
  remember("read:members", me.id, [natalie, ann], clearCount());
  remember("read:people", me.id, [sarah], clearCount());
  let land!: (v: { people: typeof sarah[] }) => void;
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockReturnValue(new Promise((r) => { land = r; }));
  render(<Members member={me} returnTo="/members" />);
  const row = screen.getByRole("link", { name: "Ann" });
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["On the app", "Not on the app"]);
  land({ people: [sarah, grandad] });
  expect(await screen.findByRole("link", { name: "Grandad" })).toBeInTheDocument();
  expect(row.isConnected).toBe(true);
});

test("on a first visit the list waits for both reads, so the group never arrives after the rows", async () => {
  let land!: (v: { people: typeof sarah[] }) => void;
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  vi.mocked(api.listPeople).mockReturnValue(new Promise((r) => { land = r; }));
  render(<Members member={me} returnTo="/members" />);
  await waitFor(() => expect(api.listMembers).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole("link", { name: "Ann" })).not.toBeInTheDocument();
  land({ people: [sarah] });
  expect(await screen.findByRole("link", { name: "Ann" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sarah" })).toBeInTheDocument();
});

test("a member's page is their wall: every collection read and merged under their name", async () => {
  annWall();
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("link", { name: "Book x, An Author" })).toHaveAttribute("href", "/copies/x");
  expect(screen.getByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
  expect(covers()).toEqual(["/copies/x", "/copies/y"]);
  expect(api.memberCollections).toHaveBeenCalledWith("2");
  expect(vi.mocked(api.getShelf).mock.calls.map((c) => c[0]).sort()).toEqual(["k8", "k9"]);
  expect(screen.getByText("2 books")).toBeInTheDocument();
  expect(screen.getByText(line("Out"))).toBeInTheDocument();
  for (const name of ["All", "At home", "Collection"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Lent out" })).not.toBeInTheDocument();
});

test("a friend's Collection ▾ lists their collections and has nothing to manage or create", async () => {
  annWall();
  render(<Members id="2" member={me} returnTo="/members/2" />);
  await userEvent.click(await screen.findByRole("button", { name: "Collection" }));
  expect(screen.getAllByRole("menuitemradio").map((m) => m.textContent)).toEqual(["All collections", "Beach house", "Kids"]);
  expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("menuitemradio", { name: "Kids" }));
  expect(covers()).toEqual(["/copies/y"]);
});

test("coming back to a friend's wall restores the picked collection and the scroll", async () => {
  annWall();
  sessionStorage.setItem(wallKey(me), JSON.stringify({ filter: { status: "all", collectionId: "k8" }, scrollY: 200 }));
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("button", { name: "Collection: Kids" })).toBeInTheDocument();
  expect(covers()).toEqual(["/copies/y"]);
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 200);
  scrollTo.mockRestore();
});

test("one of a friend's shelves failing shows the rest with an alert and Try again", async () => {
  annWall("k8");
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Some books couldn’t load.");
  expect(covers()).toEqual(["/copies/x"]);
  expect(screen.queryByText(/^\d+ books?$/)).not.toBeInTheDocument();
  annWall();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: "Book y, An Author" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("one failing shelf beside an empty one shows the alert, not the empty line", async () => {
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [beach, kids] });
  vi.mocked(api.getShelf).mockImplementation(async (id) => {
    if (id === "k8") throw new api.ApiError(500, null);
    return shelfOf(beach, [], ann);
  });
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Some books couldn’t load.");
  expect(screen.queryByText("No books here yet.")).not.toBeInTheDocument();
});

test("every one of a friend's shelves failing is trouble", async () => {
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [beach] });
  vi.mocked(api.getShelf).mockRejectedValue(new api.ApiError(500, null));
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("having trouble");
});

test("a friend with no collections has an empty wall", async () => {
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [] });
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByText("No books here yet.")).toBeInTheDocument();
  expect(api.getShelf).not.toHaveBeenCalled();
});

test("a removed or unknown member shows not-found, not an error", async () => {
  vi.mocked(api.memberCollections).mockRejectedValue(new api.ApiError(404, null));
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByText("That member isn't here.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to my books" })).toHaveAttribute("href", "/");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("signed out: only the sign-in link", () => {
  render(<Members member={null} returnTo="/members" />);
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/auth/login?returnTo=%2Fmembers");
});

test("a 401 on load shows sign-in", async () => {
  vi.mocked(api.listMembers).mockRejectedValue(new api.ApiError(401, null));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
});

test("navigating to another member starts from nothing", async () => {
  annWall();
  const { rerender } = render(<Members id="2" member={me} returnTo="/members/2" />);
  await screen.findByRole("link", { name: "Book x, An Author" });
  vi.mocked(api.memberCollections).mockReturnValue(new Promise(() => {}));
  rerender(<Members id="3" member={me} returnTo="/members/3" />);
  expect(covers()).toEqual([]);
  expect(screen.queryByRole("heading", { level: 1, name: "Ann" })).not.toBeInTheDocument();
});

test("long unbroken names sit in bdi", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [{ id: "5", name: "W".repeat(80), pictureUrl: null }] });
  render(<Members member={me} returnTo="/members" />);
  expect((await screen.findByText("W".repeat(80))).tagName).toBe("BDI");
});

test("the list's h1 is Friends and the member page's h1 is the member's name", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann] });
  const { unmount } = render(<Members member={me} returnTo="/members" />);
  expect(screen.getByRole("heading", { level: 1, name: "Friends" })).toBeInTheDocument();
  await screen.findByRole("link", { name: "Ann" });
  expect(screen.queryByRole("heading", { name: "Friends' shelves" })).not.toBeInTheDocument();
  unmount();
  vi.mocked(api.memberCollections).mockResolvedValue({ owner: ann, collections: [] });
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
});

test("signed out, the h1 is the app name", () => {
  render(<Members member={null} returnTo="/members" />);
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
});

test("a lost session turns the h1 into the app name", async () => {
  vi.mocked(api.listMembers).mockRejectedValue(new api.ApiError(401, null));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Friends" })).not.toBeInTheDocument();
});

test("a member page's h1 is Friends until the name is known, and when gone or failed; the app name only signed out", async () => {
  vi.mocked(api.memberCollections).mockReturnValue(new Promise(() => {}));
  const a = render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(screen.getByRole("heading", { level: 1, name: "Friends" })).toBeInTheDocument();
  a.unmount();
  vi.mocked(api.memberCollections).mockRejectedValue(new api.ApiError(404, null));
  const b = render(<Members id="2" member={me} returnTo="/members/2" />);
  await screen.findByText("That member isn't here.");
  expect(screen.getByRole("heading", { level: 1, name: "Friends" })).toBeInTheDocument();
  b.unmount();
  vi.mocked(api.memberCollections).mockRejectedValue(new api.ApiError(500, null));
  const c = render(<Members id="2" member={me} returnTo="/members/2" />);
  await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByRole("heading", { level: 1, name: "Friends" })).toBeInTheDocument();
  c.unmount();
  render(<Members id="2" member={null} returnTo="/members/2" />);
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
});

test("a friend's name, once known, stays the h1 through a failed read and Try again", async () => {
  annWall("k8");
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Some books couldn’t load.");
  expect(screen.getByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
  vi.mocked(api.memberCollections).mockRejectedValue(new api.ApiError(500, null));
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The library is having trouble right now. Please try again later.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
  vi.mocked(api.memberCollections).mockReturnValue(new Promise(() => {}));
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
});

const bob = { id: "3", name: "Bob", pictureUrl: null };
const counted = (n: number) => ({ owner: ann, collections: [summary({ id: "a", name: "A", count: n }), summary({ id: "b", name: "B", count: 1 })] });

test("each friend row shows the sum of their collection counts, loaded after the list", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie, ann, bob] });
  vi.mocked(api.memberCollections).mockImplementation(async (id) => (id === "2" ? counted(2) : { owner: bob, collections: [summary({ id: "c", name: "C", count: 1 })] }));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Ann" })).toHaveAttribute("href", "/members/2");
  expect(await screen.findByText("3 books")).toBeInTheDocument();
  expect(await screen.findByText("1 book")).toBeInTheDocument();
  expect(api.memberCollections).not.toHaveBeenCalledWith("1");
  expect(screen.getByRole("link", { name: "Bob" })).toHaveAccessibleDescription("1 book");
});

test("a row whose count fails shows none; the others keep theirs", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [ann, bob] });
  vi.mocked(api.memberCollections).mockImplementation(async (id) => {
    if (id === "3") throw new api.ApiError(500, null);
    return counted(2);
  });
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByText("3 books")).toBeInTheDocument();
  expect(screen.getAllByText(/books?$/)).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Bob" })).toBeInTheDocument();
});

test("a 401 on a count read sends the whole screen to sign-in", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [ann, bob] });
  vi.mocked(api.memberCollections).mockImplementation(async (id) => {
    if (id === "3") throw new api.ApiError(401, null);
    return counted(2);
  });
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Ann" })).not.toBeInTheDocument();
});

test("the list does not wait for the counts", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [ann] });
  vi.mocked(api.memberCollections).mockReturnValue(new Promise(() => {}));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Ann" })).toBeInTheDocument();
  expect(screen.queryByText(/books?$/)).not.toBeInTheDocument();
});

test("a picture that fails to load shows the initial; a missing one does too", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [{ ...ann, pictureUrl: "https://example.com/a.jpg" }, bob] });
  vi.mocked(api.memberCollections).mockResolvedValue(counted(0));
  const { container } = render(<Members member={me} returnTo="/members" />);
  await screen.findByRole("link", { name: "Ann" });
  const img = container.querySelector("img.avatar")!;
  expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
  expect(img).toHaveAttribute("alt", "");
  expect(container.querySelectorAll(".avatar-initial")).toHaveLength(1);
  expect(screen.getByText("B")).toHaveAttribute("aria-hidden", "true");
  fireEvent.error(img);
  await waitFor(() => expect(container.querySelector("img.avatar")).toBeNull());
  expect(screen.getByText("A")).toHaveAttribute("aria-hidden", "true");
});

test("a removed member reads as removed in the row", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [{ ...bob, removed: true }] });
  vi.mocked(api.memberCollections).mockResolvedValue(counted(0));
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByRole("link", { name: "Bob (no longer a member)" })).toBeInTheDocument();
});

test("with no one else, it says so", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [natalie] });
  render(<Members member={me} returnTo="/members" />);
  expect(await screen.findByText("No one else is here yet.")).toBeInTheDocument();
  expect(api.memberCollections).not.toHaveBeenCalled();
});

test("a return visit to the list draws the remembered members at once", () => {
  remember("read:members", me.id, [natalie, ann], clearCount());
  remember("read:people", me.id, [], clearCount()); // stored by the same visit, and cleared with it
  vi.mocked(api.listMembers).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.listPeople).mockReturnValue(new Promise(() => {}));
  render(<Members member={me} returnTo="/members" />);
  expect(screen.getByRole("link", { name: "Ann" })).toHaveAttribute("href", "/members/2");
});

test("a return visit to a friend's wall draws it remembered, with no skeleton", () => {
  remember("read:member:2", me.id, {
    owner: ann, collections: [beach, kids], items: [annItem("x", beach, { home: false }), annItem("y", kids)], failed: 0,
  }, clearCount());
  vi.mocked(api.memberCollections).mockReturnValue(new Promise(() => {}));
  const { container } = render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(container.querySelector(".wall-skeleton")).toBeNull();
  expect(screen.getByRole("heading", { level: 1, name: "Ann" })).toBeInTheDocument();
  expect(covers()).toEqual(["/copies/x", "/copies/y"]);
});

test("a friend's partial wall is not remembered", async () => {
  annWall("k8");
  render(<Members id="2" member={me} returnTo="/members/2" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Some books couldn’t load.");
  expect(sessionStorage.getItem("read:member:2")).toBeNull();
  // The whole wall is remembered once it loads whole.
  annWall();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(sessionStorage.getItem("read:member:2")).not.toBeNull());
});
