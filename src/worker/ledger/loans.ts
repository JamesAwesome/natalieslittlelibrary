export type ReplayEvent = {
  id: number; copyId: string; at: number; type: string; actorId: string;
  subjectMemberId: string | null; subjectPersonId: string | null;
  linkedMemberId: string | null; // the subject placeholder's linked member, if any
};
export type Recipient = { member: string } | { person: string };
export type Loan = { copyId: string; id: number; at: number; ownerId: string | null; to: Recipient };

const byCopy = (events: ReplayEvent[]): Map<string, ReplayEvent[]> => {
  const copies = new Map<string, ReplayEvent[]>();
  for (const e of events) {
    let list = copies.get(e.copyId);
    if (list === undefined) copies.set(e.copyId, (list = []));
    list.push(e);
  }
  for (const list of copies.values()) list.sort((a, b) => a.id - b.id);
  return copies;
};

/** Events of any number of copies, in any order; each copy is replayed in id order. */
export function loansOf(events: ReplayEvent[]): Loan[] {
  const loans: Loan[] = [];
  for (const [copyId, list] of byCopy(events)) {
    // Every copy starts with `added`; without one the owner is unknown, so null.
    let owner: string | null = list.find((e) => e.type === "added")?.actorId ?? null;
    for (const e of list) {
      switch (e.type) {
        case "given": case "approved": owner = e.subjectMemberId; break;
        case "adopted": owner = e.actorId; break;
        case "released": owner = null; break;
        case "claimed": loans.push({ copyId, id: e.id, at: e.at, ownerId: owner, to: { member: e.actorId } }); break;
        case "lent": {
          const member = e.subjectMemberId ?? e.linkedMemberId;
          const to = member ? { member } : e.subjectPersonId ? { person: e.subjectPersonId } : null;
          if (to) loans.push({ copyId, id: e.id, at: e.at, ownerId: owner, to });
          break;
        }
      }
    }
  }
  return loans;
}

/** Per copy, the time of the latest event that made `viewerId` its owner (given/approved to them, adopted by them). */
export function becameOwnerAt(viewerId: string, events: ReplayEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [copyId, list] of byCopy(events)) {
    for (const e of list) {
      const made = ((e.type === "given" || e.type === "approved") && e.subjectMemberId === viewerId) || (e.type === "adopted" && e.actorId === viewerId);
      if (made) out.set(copyId, e.at);
    }
  }
  return out;
}

export type LoanSummary = {
  lentAllTime: number; borrowedAllTime: number; lentTo: number;
  topBorrower: { to: Recipient; loans: number } | null;
  topLender: { ownerId: string; loans: number } | null;
  mostTravelled: { copyId: string; loans: number } | null;
};

const recipientKey = (r: Recipient): string => ("member" in r ? `m:${r.member}` : `p:${r.person}`);

// The key with the most loans; a tie goes to the one whose latest loan has the larger id.
function top<T>(loans: Loan[], keyOf: (l: Loan) => string, make: (l: Loan, n: number) => T): T | null {
  const seen = new Map<string, { n: number; last: Loan }>();
  for (const l of loans) {
    const k = keyOf(l);
    const s = seen.get(k);
    seen.set(k, { n: (s?.n ?? 0) + 1, last: s && s.last.id > l.id ? s.last : l });
  }
  let best: { n: number; last: Loan } | null = null;
  for (const s of seen.values()) if (!best || s.n > best.n || (s.n === best.n && s.last.id > best.last.id)) best = s;
  return best ? make(best.last, best.n) : null;
}

export function summarize(viewerId: string, loans: Loan[], ownedNow: Set<string>): LoanSummary {
  const lent = loans.filter((l) => l.ownerId === viewerId);
  const borrowed = loans.filter((l) => "member" in l.to && l.to.member === viewerId);
  return {
    lentAllTime: lent.length,
    borrowedAllTime: borrowed.length,
    lentTo: new Set(lent.map((l) => recipientKey(l.to))).size,
    topBorrower: top(lent, (l) => recipientKey(l.to), (l, loans) => ({ to: l.to, loans })),
    topLender: top(borrowed.filter((l) => l.ownerId !== null), (l) => l.ownerId!, (l, n) => ({ ownerId: l.ownerId!, loans: n })),
    mostTravelled: top(lent.filter((l) => ownedNow.has(l.copyId)), (l) => l.copyId, (l, n) => ({ copyId: l.copyId, loans: n })),
  };
}
