import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { MyStats } from "../../shared/types";
import * as api from "../api";
import { Me } from "./Me";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, getMyStats: vi.fn() };
});

const natalie = { id: "1", name: "Natalie", email: "n@example.com", pictureUrl: null, isAdmin: true };
const stats: MyStats = {
  owned: 3, collections: [{ id: "k1", name: "Home", count: 3 }], outNow: 1, holdingNow: 0, lentAllTime: 1, borrowedAllTime: 0,
  addedByYear: [{ year: 2026, count: 3 }], addedByMonth: [{ year: 2026, month: 11, count: 3 }], topAuthors: [], lentTo: 1, topBorrower: null, topLender: null, mostTravelled: null, labelled: 2,
};
const tools = [["Print labels", "/labels"], ["People", "/people"], ["Import from StoryGraph", "/import"]];
const toolLinks = () => tools.map(([name]) => screen.queryByRole("link", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getMyStats).mockResolvedValue(stats);
});

test("signed in shows the heading, the stats, then the tools in order", async () => {
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  expect(screen.getByRole("heading", { level: 1, name: "Me" })).toBeInTheDocument();
  expect(await screen.findByText("2 of 3 labelled")).toBeInTheDocument();
  expect(screen.queryByText(/^Hi, /)).not.toBeInTheDocument();
  const links = screen.getAllByRole("link");
  expect(links.slice(-3).map((l) => [l.textContent, l.getAttribute("href")])).toEqual(tools);
  expect(api.getMyStats).toHaveBeenCalledOnce();
});

test("while the stats load, only the heading shows", async () => {
  vi.mocked(api.getMyStats).mockReturnValue(new Promise(() => {}));
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  await act(async () => {});
  expect(screen.getByRole("heading", { level: 1, name: "Me" })).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("the stats are read again on each visit, not remembered", async () => {
  const { unmount } = render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  await screen.findByText("2 of 3 labelled");
  unmount();
  vi.mocked(api.getMyStats).mockReturnValue(new Promise(() => {}));
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  await act(async () => {});
  expect(screen.queryByText("2 of 3 labelled")).not.toBeInTheDocument();
  expect(api.getMyStats).toHaveBeenCalledTimes(2);
});

test("Pair a book is not here: it has its own tab", async () => {
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  await screen.findByRole("button", { name: "Sign out" });
  expect(screen.queryByRole("link", { name: "Pair a book" })).not.toBeInTheDocument();
});

test("Sign out calls onLogout", async () => {
  const onLogout = vi.fn();
  render(<Me member={natalie} onLogout={onLogout} returnTo="/me" />);
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(onLogout).toHaveBeenCalledOnce();
});

test("a notice is an alert above Sign out", async () => {
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" notice="Couldn't sign out." />);
  const button = await screen.findByRole("button", { name: "Sign out" });
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Couldn't sign out.");
  expect(alert.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test.each([
  ["a 503", () => new api.ApiError(503, "unavailable")],
  ["the network down", () => new TypeError("Failed to fetch")],
  ["a 404", () => new api.ApiError(404, null)],
])("a failed stats read (%s) still shows the tools and Sign out, with a retry", async (_name, error) => {
  vi.mocked(api.getMyStats).mockRejectedValueOnce(error());
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  expect(await screen.findByText("The library is having trouble right now. Please try again later.")).toBeInTheDocument();
  expect(toolLinks().map((l) => l?.getAttribute("href"))).toEqual(tools.map(([, href]) => href));
  expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  let land: (s: MyStats) => void = () => {};
  vi.mocked(api.getMyStats).mockReturnValueOnce(new Promise((r) => { land = r; }));
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  // The tools stay put while the retry is in flight.
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(screen.queryByText(/trouble/)).not.toBeInTheDocument();
  await act(async () => land(stats));
  expect(screen.getByText("2 of 3 labelled")).toBeInTheDocument();
  expect(toolLinks().every((l) => l !== null)).toBe(true);
});

test("a stats read that hangs times out after 10 seconds: the tools, Sign out and the retry show", async () => {
  // The real read, over a fetch that answers only by failing when its signal aborts, as the browser's does.
  const actual = await vi.importActual<typeof import("../api")>("../api");
  vi.mocked(api.getMyStats).mockImplementation(actual.getMyStats);
  const fetch = vi.fn((_path: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  }));
  vi.stubGlobal("fetch", fetch);
  vi.useFakeTimers();
  try {
    render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
    expect(fetch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByText("The library is having trouble right now. Please try again later.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(toolLinks().map((l) => l?.getAttribute("href"))).toEqual(tools.map(([, href]) => href));
    expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("a 401 on the stats read shows sign-in", async () => {
  vi.mocked(api.getMyStats).mockRejectedValue(new api.ApiError(401, null));
  render(<Me member={natalie} onLogout={() => {}} returnTo="/me" />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/auth/login?returnTo=%2Fme");
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  expect(toolLinks().every((l) => l === null)).toBe(true);
});

test("signed out shows the sign-in link back to this page, no tools, and reads nothing", () => {
  render(<Me member={null} onLogout={() => {}} returnTo="/me" />);
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/auth/login?returnTo=%2Fme");
  expect(screen.queryByRole("link", { name: "Pair a book" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  expect(api.getMyStats).not.toHaveBeenCalled();
});

test("signed out in an in-app browser explains instead of linking to Google", () => {
  const ua = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone) AppleWebKit/605 Mobile/15E148 Instagram 300.0");
  render(<Me member={null} onLogout={() => {}} returnTo="/me" />);
  expect(screen.getByText("Google won't let you sign in inside Instagram. Open this page in Safari or Chrome.")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Sign in with Google" })).not.toBeInTheDocument();
  ua.mockRestore();
});
