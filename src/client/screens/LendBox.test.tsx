import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { Holder, PersonSummary } from "../../shared/types";
import * as api from "../api";
import { LendBox } from "./LendBox";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, listPeople: vi.fn(), listMembers: vi.fn() };
});

const owner = { id: "1", name: "Natalie", pictureUrl: null };
const sam = { id: "2", name: "Sam", pictureUrl: null };
const kim = { id: "3", name: "Kim", pictureUrl: null };
const sarah: PersonSummary = { id: "p1", name: "Sarah", linked: null, holding: [] };
const sasha: PersonSummary = { id: "p2", name: "Sasha", linked: kim, holding: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, sam, kim] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [sarah, sasha] });
});

async function typed(text: string, onLend = vi.fn(), holder: Holder | null = null, onCancel = vi.fn()) {
  render(<LendBox ownerId="1" holder={holder} onLend={onLend} onCancel={onCancel} busy={false} />);
  const box = await screen.findByRole("textbox");
  await act(async () => {});
  await userEvent.type(box, text);
  return onLend;
}

const radio = (name: RegExp) => screen.getByRole("radio", { name });
const group = (heading: string) => screen.getByRole("group", { name: heading });
const lendButton = (name: string | RegExp = "Lend") => screen.getByRole("button", { name });

test("typing lists matching members and unlinked placeholders, not linked ones or the owner", async () => {
  await typed("sa");
  expect(await screen.findByRole("radio", { name: /^Sam\b/ })).toBeInTheDocument();
  expect(radio(/^Sarah\b/)).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /^Sasha\b/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /^Natalie\b/ })).not.toBeInTheDocument();
});

test("the rows are one radio group, so the arrow keys move within it", async () => {
  await typed("sa");
  const names = screen.getAllByRole("radio").map((r) => r.getAttribute("name"));
  expect(names).toHaveLength(3);
  expect(new Set(names).size).toBe(1);
});

test("offers the typed name as a row when nothing matches exactly", async () => {
  await typed("sa");
  expect(await screen.findByRole("radio", { name: /^Add "sa" as someone not on the app/ })).toBeInTheDocument();
});

test("no typed-name row when a suggestion matches exactly, ignoring case and spaces at the ends", async () => {
  await typed(" sARAH ");
  await screen.findByRole("radio", { name: /^Sarah\b/ });
  expect(screen.queryByRole("radio", { name: /^Add "/ })).not.toBeInTheDocument();
});

test("picking a row lends nothing until the button is pressed", async () => {
  const onLend = await typed("sa");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam\b/ }));
  expect(onLend).not.toHaveBeenCalled();
  expect(lendButton("Lend to Sam")).toBeEnabled();
  await userEvent.click(lendButton("Lend to Sam"));
  expect(onLend.mock.calls).toEqual([[{ member: "2" }]]);
});

test("picking each lends to a member, a person or a name", async () => {
  const onLend = await typed("sa");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam\b/ }));
  await userEvent.click(lendButton("Lend to Sam"));
  await userEvent.click(radio(/^Sarah\b/));
  await userEvent.click(lendButton("Lend to Sarah"));
  await userEvent.click(radio(/^Add "sa" as someone not on the app/));
  await userEvent.click(lendButton("Lend to sa (not on the app)"));
  expect(onLend.mock.calls).toEqual([[{ member: "2" }], [{ person: "p1" }], [{ name: "sa" }]]);
});

test("the button is a disabled Lend until someone is picked", async () => {
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  expect(lendButton("Lend")).toBeDisabled();
});

test("Enter on a fragment with several matches lends nothing", async () => {
  const onLend = await typed("sa{Enter}");
  expect(onLend).not.toHaveBeenCalled();
  expect(lendButton("Lend")).toBeDisabled();
});

test("Enter lends to the one exact match, ignoring case", async () => {
  const onLend = await typed("sARAH{Enter}");
  expect(onLend.mock.calls).toEqual([[{ person: "p1" }]]);
});

test("Enter on a name nothing matches lends to the new name", async () => {
  const onLend = await typed("Zed");
  expect(lendButton("Lend to Zed (not on the app)")).toBeEnabled();
  await userEvent.type(screen.getByRole("textbox"), "{Enter}");
  expect(onLend.mock.calls).toEqual([[{ name: "Zed" }]]);
});

test("Enter lends to a manual pick", async () => {
  const onLend = await typed("sa");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam\b/ }));
  await userEvent.type(screen.getByRole("textbox"), "{Enter}");
  expect(onLend.mock.calls).toEqual([[{ member: "2" }]]);
});

test("a pick that stops matching is cleared", async () => {
  await typed("sa");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam\b/ }));
  expect(lendButton("Lend to Sam")).toBeEnabled();
  await userEvent.type(screen.getByRole("textbox"), "r");
  expect(lendButton("Lend")).toBeDisabled();
});

test("a cleared pick is not revived when its row matches again", async () => {
  await typed("sa");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam\b/ }));
  await userEvent.type(screen.getByRole("textbox"), "r{Backspace}");
  expect(lendButton("Lend")).toBeDisabled();
});

test("a name that is a linked placeholder offers its member instead of a new name", async () => {
  const onLend = await typed("sasha");
  expect(screen.queryByRole("radio", { name: /^Add "/ })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("radio", { name: /^Kim\b/ }));
  await userEvent.click(lendButton("Lend to Kim"));
  expect(onLend).toHaveBeenCalledWith({ member: "3" });
});

test("a name that is a linked placeholder whose member is gone offers nothing", async () => {
  vi.mocked(api.listPeople).mockResolvedValue({ people: [{ ...sasha, linked: { ...kim, removed: true } }] });
  await typed("sasha");
  await screen.findByRole("textbox");
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
});

test("a failed suggestions load still allows typing a name", async () => {
  vi.mocked(api.listPeople).mockRejectedValue(new Error("down"));
  vi.mocked(api.listMembers).mockRejectedValue(new Error("down"));
  const onLend = vi.fn();
  render(<LendBox ownerId="1" holder={null} onLend={onLend} onCancel={vi.fn()} busy={false} />);
  await userEvent.type(screen.getByRole("textbox"), "Zed");
  await userEvent.click(await screen.findByRole("button", { name: "Lend to Zed (not on the app)" }));
  expect(onLend).toHaveBeenCalledWith({ name: "Zed" });
});

test("busy shows Lending… and Enter does nothing", async () => {
  const onLend = vi.fn();
  const { rerender } = render(<LendBox ownerId="1" holder={null} onLend={onLend} onCancel={vi.fn()} busy={false} />);
  await userEvent.type(screen.getByRole("textbox"), "Zed");
  expect(await screen.findByRole("button", { name: "Lend to Zed (not on the app)" })).toBeEnabled();
  rerender(<LendBox ownerId="1" holder={null} onLend={onLend} onCancel={vi.fn()} busy />);
  expect(lendButton("Lending…")).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox"), "{Enter}");
  expect(onLend).not.toHaveBeenCalled();
});

test("Cancel calls onCancel", async () => {
  const onCancel = vi.fn();
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={onCancel} busy={false} />);
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledOnce();
});

test("a member and a placeholder with the same name are told apart by their group and lend to their own target", async () => {
  vi.mocked(api.listPeople).mockResolvedValue({ people: [{ id: "p9", name: "Sam", linked: null, holding: [] }] });
  const onLend = await typed("sam");
  await userEvent.click(within(group("On the app")).getByRole("radio", { name: /^Sam\b/ }));
  await userEvent.click(lendButton("Lend to Sam"));
  await userEvent.click(within(group("Not on the app")).getByRole("radio", { name: /^Sam\b/ }));
  await userEvent.click(lendButton("Lend to Sam"));
  expect(onLend.mock.calls).toEqual([[{ member: "2" }], [{ person: "p9" }]]);
});

test("members and people sit under their own headings", async () => {
  await typed("s");
  const on = within(group("On the app"));
  expect(on.getByRole("radio", { name: "Sam sees it under Holding" })).toBeInTheDocument();
  expect(on.queryByRole("radio", { name: /^Sarah\b/ })).not.toBeInTheDocument();
  const off = within(group("Not on the app"));
  expect(off.getByRole("radio", { name: "Sarah lent before" })).toBeInTheDocument();
  expect(off.queryByRole("radio", { name: /^Sam\b/ })).not.toBeInTheDocument();
});

test("a new name is its own choice with its note", async () => {
  await typed("Zed");
  expect(screen.getByRole("radio", { name: 'Add "Zed" as someone not on the app' })).toBeChecked();
  expect(screen.getByText("Only you see this name. You can link it to their account later in People.")).toBeInTheDocument();
});

test("an empty group has no heading", async () => {
  await typed("Sar");
  await screen.findByRole("radio", { name: /^Sarah\b/ });
  expect(screen.queryByRole("group", { name: "On the app" })).not.toBeInTheDocument();
  expect(group("Not on the app")).toBeInTheDocument();
});

test("Not on the app has no heading when no person matches", async () => {
  await typed("sam");
  await screen.findByRole("radio", { name: /^Sam\b/ });
  expect(screen.queryByRole("group", { name: "Not on the app" })).not.toBeInTheDocument();
});

test("the groups are ordered On the app, Not on the app, then the Add choice", async () => {
  await typed("sa");
  const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const add = screen.getByRole("radio", { name: /^Add "sa"/ });
  expect(follows(group("On the app"), group("Not on the app"))).toBe(true);
  expect(follows(group("Not on the app"), add)).toBe(true);
  expect(group("On the app")).not.toContainElement(add);
  expect(group("Not on the app")).not.toContainElement(add);
});

test("the Add choice describes itself with the note", async () => {
  await typed("Zed");
  expect(screen.getByRole("radio", { name: /^Add "Zed"/ })).toHaveAccessibleDescription("Only you see this name. You can link it to their account later in People.");
});

test("the owner's own name is not offered as a new name", async () => {
  const onLend = await typed("Natalie{Enter}");
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
  expect(onLend).not.toHaveBeenCalled();
});

test("group headings are level 2", async () => {
  await typed("sa");
  expect(screen.getByRole("heading", { level: 2, name: "On the app" })).toBeInTheDocument();
});

test("a linked person's name offers their member under On the app", async () => {
  const onLend = await typed("sasha");
  await userEvent.click(within(group("On the app")).getByRole("radio", { name: "Kim sees it under Holding" }));
  await userEvent.click(lendButton("Lend to Kim"));
  expect(onLend).toHaveBeenCalledWith({ member: "3" });
});

test("a name over 60 characters says so and offers nothing", async () => {
  await typed("x".repeat(61));
  expect(await screen.findByText("Names are up to 60 characters.")).toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
});

test("an NFD member name is suggested when typed as NFC", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, { id: "5", name: "Jose\u0301", pictureUrl: null }] });
  const onLend = await typed("Jos\u00e9");
  await userEvent.click(await screen.findByRole("radio", { name: /^Jose\u0301 sees it under Holding/ }));
  await userEvent.click(lendButton(/^Lend to Jose\u0301/));
  expect(onLend).toHaveBeenCalledWith({ member: "5" });
});

test("the current holder is not suggested, member or placeholder", async () => {
  await typed("sa", vi.fn(), { kind: "member", person: sam });
  await screen.findByRole("radio", { name: /^Sarah\b/ });
  expect(screen.queryByRole("radio", { name: /^Sam\b/ })).not.toBeInTheDocument();
  cleanup();
  await typed("sa", vi.fn(), { kind: "person", id: "p1", name: "Sarah" });
  await screen.findByRole("radio", { name: /^Sam\b/ });
  expect(screen.queryByRole("radio", { name: /^Sarah\b/ })).not.toBeInTheDocument();
});

test("a holder who is a linked placeholder's member is not offered through the link either", async () => {
  await typed("sasha", vi.fn(), { kind: "member", person: kim });
  await screen.findByRole("textbox");
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
});

test("the input has focus when the box opens", async () => {
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  expect(screen.getByRole("textbox")).toHaveFocus();
});

test("the input is labelled Who's borrowing it?", async () => {
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  expect(screen.getByLabelText("Who's borrowing it?")).toBe(screen.getByRole("textbox"));
});

test("before the lists load a typed name is not offered as new, and Enter lends nothing", async () => {
  let release!: (v: { members: typeof owner[] }) => void;
  vi.mocked(api.listMembers).mockReturnValue(new Promise((r) => { release = r; }));
  const onLend = vi.fn();
  render(<LendBox ownerId="1" holder={null} onLend={onLend} onCancel={vi.fn()} busy={false} />);
  await userEvent.type(screen.getByRole("textbox"), "Sam{Enter}");
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
  expect(onLend).not.toHaveBeenCalled();
  await act(async () => release({ members: [owner, sam, kim] }));
  expect(await screen.findByRole("button", { name: "Lend to Sam" })).toBeEnabled();
  expect(radio(/^Sam\b/)).toBeChecked();
});

test("Enter lends nothing when a member and a placeholder both match exactly", async () => {
  vi.mocked(api.listPeople).mockResolvedValue({ people: [{ id: "p9", name: "Sam", linked: null, holding: [] }] });
  const onLend = await typed("sam{Enter}");
  expect(onLend).not.toHaveBeenCalled();
  expect(lendButton("Lend")).toBeDisabled();
});

test("a manual pick wins over the automatic one", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, sam, { id: "7", name: "Samantha", pictureUrl: null }] });
  const onLend = await typed("sam");
  await screen.findByRole("radio", { name: /^Sam\b/ });
  expect(radio(/^Sam sees it under Holding/)).toBeChecked();
  await userEvent.click(radio(/^Samantha\b/));
  await userEvent.click(lendButton("Lend to Samantha"));
  expect(onLend.mock.calls).toEqual([[{ member: "7" }]]);
});

test("tapping the already auto-picked row keeps it picked when the text changes", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, sam, { id: "7", name: "Samantha", pictureUrl: null }] });
  await typed("sam");
  await userEvent.click(await screen.findByRole("radio", { name: /^Sam sees it under Holding/ }));
  await userEvent.type(screen.getByRole("textbox"), "{Backspace}");
  expect(lendButton("Lend to Sam")).toBeEnabled();
});

async function opened(holder: Holder | null = null, onLend = vi.fn()) {
  render(<LendBox ownerId="1" holder={holder} onLend={onLend} onCancel={vi.fn()} busy={false} />);
  await screen.findByRole("radio", { name: /^Kim\b/ });
  return onLend;
}
const names = (g: string) => within(group(g)).getAllByRole("radio").map((r) => r.closest("label")?.textContent?.split(/ (?=sees it|lent before)/)[0]);

test("an empty box lists everyone, alphabetically, in their groups", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, sam, kim] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [sarah, sasha] });
  await opened();
  expect(names("On the app")).toEqual(["Kim", "Sam"]);
  expect(names("Not on the app")).toEqual(["Sarah"]);
  expect(screen.queryByRole("radio", { name: /^Natalie\b/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /^Add "/ })).not.toBeInTheDocument();
  expect(screen.getAllByRole("radio").every((r) => !(r as HTMLInputElement).checked)).toBe(true);
  expect(lendButton("Lend")).toBeDisabled();
});

test("whitespace alone counts as an empty box", async () => {
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  await screen.findByRole("radio", { name: /^Kim\b/ });
  await userEvent.type(screen.getByRole("textbox"), "   ");
  expect(screen.getAllByRole("radio")).toHaveLength(3);
  expect(screen.queryByRole("radio", { name: /^Add "/ })).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
});

test("each group is sorted by name, in the typed results too", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, { id: "9", name: "Zoe", pictureUrl: null }, { id: "8", name: "émile", pictureUrl: null }, sam, kim] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [{ id: "p5", name: "Sasha", linked: null, holding: [] }, sarah] });
  await opened();
  expect(names("On the app")).toEqual(["émile", "Kim", "Sam", "Zoe"]);
  expect(names("Not on the app")).toEqual(["Sarah", "Sasha"]);
  await userEvent.type(screen.getByRole("textbox"), "sa");
  expect(names("On the app")).toEqual(["Sam"]);
  expect(names("Not on the app")).toEqual(["Sarah", "Sasha"]);
});

test("the holder is not listed in the empty box either", async () => {
  await opened({ kind: "member", person: sam });
  expect(names("On the app")).toEqual(["Kim"]);
  cleanup();
  await opened({ kind: "person", id: "p1", name: "Sarah" });
  expect(screen.queryByRole("radio", { name: /^Sarah\b/ })).not.toBeInTheDocument();
});

test("a failed load with an empty box shows the message and no groups; typing Zed still lends", async () => {
  vi.mocked(api.listPeople).mockRejectedValue(new Error("down"));
  vi.mocked(api.listMembers).mockRejectedValue(new Error("down"));
  const onLend = vi.fn();
  render(<LendBox ownerId="1" holder={null} onLend={onLend} onCancel={vi.fn()} busy={false} />);
  expect(await screen.findByText("Couldn't load your people, but you can still type a name.")).toBeInTheDocument();
  expect(screen.queryByRole("group")).not.toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(lendButton("Lend")).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox"), "Zed");
  expect(screen.getByRole("radio", { name: /^Add "Zed"/ })).toBeChecked();
  await userEvent.click(lendButton("Lend to Zed (not on the app)"));
  expect(onLend).toHaveBeenCalledWith({ name: "Zed" });
});

test("typing filters the full list", async () => {
  await opened();
  await userEvent.type(screen.getByRole("textbox"), "ki");
  expect(screen.getAllByRole("radio", { name: /sees it|lent before/ })).toHaveLength(1);
  expect(radio(/^Kim\b/)).toBeInTheDocument();
});

test("while the lists load the box says so, and stops once they are in", async () => {
  let release!: (v: { members: typeof owner[] }) => void;
  vi.mocked(api.listMembers).mockReturnValue(new Promise((r) => { release = r; }));
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  expect(screen.getByText("Loading your people.")).toBeInTheDocument();
  await act(async () => release({ members: [owner, sam, kim] }));
  expect(screen.queryByText("Loading your people.")).not.toBeInTheDocument();
  expect(await screen.findByRole("radio", { name: /^Kim\b/ })).toBeInTheDocument();
});

test("a failed load shows the message, not the loading line", async () => {
  vi.mocked(api.listPeople).mockRejectedValue(new Error("down"));
  vi.mocked(api.listMembers).mockRejectedValue(new Error("down"));
  render(<LendBox ownerId="1" holder={null} onLend={vi.fn()} onCancel={vi.fn()} busy={false} />);
  await screen.findByText("Couldn't load your people, but you can still type a name.");
  expect(screen.queryByText("Loading your people.")).not.toBeInTheDocument();
});

test("a manual Add pick is dropped when the text changes, so Enter cannot create a person from a fragment", async () => {
  vi.mocked(api.listMembers).mockResolvedValue({ members: [owner, { id: "9", name: "Zoe", pictureUrl: null }] });
  vi.mocked(api.listPeople).mockResolvedValue({ people: [] });
  const onLend = await typed("Zed");
  await userEvent.click(await screen.findByRole("radio", { name: /^Add "Zed"/ }));
  const box = screen.getByRole("textbox");
  await userEvent.type(box, "{Backspace}{Backspace}o");
  expect(await screen.findByRole("radio", { name: /^Zoe\b/ })).not.toBeChecked();
  expect(screen.getByRole("radio", { name: /^Add "Zo"/ })).not.toBeChecked();
  expect(lendButton("Lend")).toBeDisabled();
  await userEvent.type(box, "{Enter}");
  expect(onLend).not.toHaveBeenCalled();
});
