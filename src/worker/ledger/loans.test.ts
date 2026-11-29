import { expect, test } from "vitest";
import { becameOwnerAt, loansOf, summarize, type Loan, type ReplayEvent } from "./loans";

let next = 1;
const ev = (copyId: string, type: string, actorId: string, over: Partial<ReplayEvent> = {}): ReplayEvent => ({
  id: next++, copyId, at: next * 10, type, actorId,
  subjectMemberId: null, subjectPersonId: null, linkedMemberId: null, ...over,
});
const loan = (id: number, copyId: string, ownerId: string | null, to: Loan["to"]): Loan => ({ copyId, id, at: id, ownerId, to });

test("the added actor owns the copy at the start, and a lend to a member is a loan", () => {
  const e = [ev("c", "added", "a"), ev("c", "lent", "a", { subjectMemberId: "b" })];
  expect(loansOf(e)).toEqual([{ copyId: "c", id: e[1].id, at: e[1].at, ownerId: "a", to: { member: "b" } }]);
});

test("a claim is a loan to its actor", () => {
  const e = [ev("c", "added", "a"), ev("c", "claimed", "b")];
  expect(loansOf(e).map((l) => [l.ownerId, l.to])).toEqual([["a", { member: "b" }]]);
});

test("a placeholder counts as the member it links to, else as itself", () => {
  const e = [
    ev("c", "added", "a"),
    ev("c", "lent", "a", { subjectPersonId: "p1", linkedMemberId: "m-sam" }),
    ev("c", "lent", "a", { subjectPersonId: "p2" }),
  ];
  expect(loansOf(e).map((l) => l.to)).toEqual([{ member: "m-sam" }, { person: "p2" }]);
});

test("give, approve, adopt and release move the owner, and a later loan carries it", () => {
  const e = [
    ev("c", "added", "a"),
    ev("c", "given", "a", { subjectMemberId: "b" }), ev("c", "lent", "b", { subjectMemberId: "x" }),
    ev("c", "approved", "b", { subjectMemberId: "d" }), ev("c", "lent", "d", { subjectMemberId: "x" }),
    ev("c", "released", "d"), ev("c", "claimed", "x"),
    ev("c", "adopted", "e"), ev("c", "lent", "e", { subjectMemberId: "x" }),
  ];
  expect(loansOf(e).map((l) => l.ownerId)).toEqual(["b", "d", null, "e"]);
});

test.each(["returned", "labelled", "relabelled", "requested", "withdrawn", "declined"])("%s is not a loan", (type) => {
  expect(loansOf([ev("c", "added", "a"), ev("c", type, "b")])).toEqual([]);
});

test("events out of id order replay in id order", () => {
  const e = [ev("c", "added", "a"), ev("c", "given", "a", { subjectMemberId: "b" }), ev("c", "lent", "b", { subjectMemberId: "x" })];
  expect(loansOf([e[2], e[0], e[1]]).map((l) => l.ownerId)).toEqual(["b"]);
});

test("a copy with no added event starts with no owner", () => {
  expect(loansOf([ev("c", "lent", "a", { subjectMemberId: "b" })])[0].ownerId).toBeNull();
});

test("a loan before the viewer gave the copy away still counts for them, not for the new owner", () => {
  const e = [
    ev("c", "added", "a"), ev("c", "lent", "a", { subjectMemberId: "x" }),
    ev("c", "given", "a", { subjectMemberId: "b" }),
  ];
  const loans = loansOf(e);
  expect(summarize("a", loans, new Set()).lentAllTime).toBe(1);
  const theirs = summarize("b", loans, new Set(["c"]));
  expect(theirs.lentAllTime).toBe(0);
  expect(theirs.mostTravelled).toBeNull();
});

test("when A gives to B and B lends to the viewer, the owner at the time is B", () => {
  const e = [
    ev("c", "added", "a"), ev("c", "given", "a", { subjectMemberId: "b" }),
    ev("c", "lent", "b", { subjectMemberId: "v" }),
  ];
  expect(summarize("v", loansOf(e), new Set()).topLender).toEqual({ ownerId: "b", loans: 1 });
});

test("lentTo counts a member once, however they were reached; kinds stay distinct", () => {
  const loans = [
    loan(1, "c", "v", { member: "x" }), loan(2, "c", "v", { member: "x" }),
    loan(3, "c", "v", { person: "x" }),
  ];
  const s = summarize("v", loans, new Set());
  expect(s.lentTo).toBe(2);
  expect(s.borrowedAllTime).toBe(0);
});

test("topBorrower and topLender break a tie by the most recent loan id", () => {
  const out = [loan(1, "c", "v", { member: "x" }), loan(2, "c", "v", { member: "y" }), loan(3, "c", "v", { member: "x" }), loan(4, "c", "v", { member: "y" })];
  expect(summarize("v", out, new Set()).topBorrower).toEqual({ to: { member: "y" }, loans: 2 });
  const inn = [loan(1, "c", "p", { member: "v" }), loan(2, "c", "q", { member: "v" })];
  expect(summarize("v", inn, new Set()).topLender).toEqual({ ownerId: "q", loans: 1 });
});

test("mostTravelled counts only the viewer's own loans of copies they own now", () => {
  const loans = [
    loan(1, "c1", "v", { member: "x" }), loan(2, "c1", "w", { member: "x" }),
    loan(3, "c2", "v", { member: "x" }), loan(4, "c3", "v", { member: "x" }), loan(5, "c3", "v", { member: "y" }),
  ];
  expect(summarize("v", loans, new Set(["c1", "c2"])).mostTravelled).toEqual({ copyId: "c2", loans: 1 });
  expect(summarize("v", loans, new Set(["c1", "c2", "c3"])).mostTravelled).toEqual({ copyId: "c3", loans: 2 });
  expect(summarize("v", [], new Set(["c1"])).mostTravelled).toBeNull();
});

test("becameOwnerAt takes the latest transfer to the viewer and ignores others", () => {
  const e = [
    ev("c", "added", "a"),
    ev("c", "given", "a", { subjectMemberId: "v", at: 100 }),
    ev("c", "given", "v", { subjectMemberId: "z", at: 200 }),
    ev("c", "adopted", "v", { at: 300 }),
    ev("d", "approved", "a", { subjectMemberId: "z", at: 400 }),
  ];
  expect([...becameOwnerAt("v", e)]).toEqual([["c", 300]]);
});
