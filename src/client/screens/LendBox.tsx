import { useEffect, useId, useRef, useState } from "react";
import type { Holder, LendTo, Person } from "../../shared/types";
import { listMembers, listPeople } from "../api";
import { cleanName } from "../../shared/name";
import { Name } from "./BookCard";

type Choice = { key: string; group: "app" | "off" | "new"; label: string; note: string; to: LendTo; isNew?: boolean };
type Loaded = { ownerName: string | null; members: Person[]; unlinked: { id: string; name: string }[]; linked: { name: string; member: Person }[] };

const ON_APP_NOTE = "sees it under Holding";
const fold = (s: string) => s.normalize("NFC").toLowerCase();
const keyOf = (name: string) => cleanName(name)?.key ?? name.trim().normalize("NFC").toLowerCase();

// Who a book can be lent to: the owner's own people, the other members, or any name typed.
// The copy's current holder is never suggested: lending a book to whoever has it is refused.
export function LendBox({ ownerId, holder, onLend, onCancel, busy }: { ownerId: string; holder: Holder | null; onLend: (to: LendTo) => void; onCancel: () => void; busy: boolean }) {
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const holderMember = holder?.kind === "member" ? holder.person.id : null;
  const holderPerson = holder?.kind === "person" ? holder.id : null;
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([listPeople(), listMembers()]).then(
      ([p, m]) => {
        if (!live) return;
        setLoaded({
          ownerName: m.members.find((x) => x.id === ownerId)?.name ?? null,
          members: m.members.filter((x) => x.id !== ownerId && !x.removed),
          unlinked: p.people.filter((x) => x.linked === null).map((x) => ({ id: x.id, name: x.name })),
          linked: p.people.flatMap((x) => (x.linked === null ? [] : [{ name: x.name, member: x.linked }])),
        });
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [ownerId]);

  const clean = cleanName(typed);
  const needle = typed.trim().normalize("NFC").toLowerCase();
  const choices: Choice[] = [];
  if (loaded) {
    // An empty box matches everyone: includes("") is true for every name.
    for (const m of loaded.members) if (m.id !== holderMember && fold(m.name).includes(needle)) choices.push({ key: `m${m.id}`, group: "app", label: m.name, note: ON_APP_NOTE, to: { member: m.id } });
    for (const p of loaded.unlinked) if (p.id !== holderPerson && fold(p.name).includes(needle)) choices.push({ key: `p${p.id}`, group: "off", label: p.name, note: "lent before", to: { person: p.id } });
    // A typed name the server would resolve to a linked member offers that member, if they can still be lent to.
    const link = clean && loaded.linked.find((l) => keyOf(l.name) === clean.key);
    if (link && !link.member.removed && link.member.id !== ownerId && link.member.id !== holderMember && !choices.some((c) => c.key === `m${link.member.id}`)) {
      choices.push({ key: `m${link.member.id}`, group: "app", label: link.member.name, note: ON_APP_NOTE, to: { member: link.member.id } });
    }
    choices.sort((a, b) => a.label.localeCompare(b.label, "en"));
  }
  const tooLong = clean === null && Array.from(typed.trim()).length > 60;
  const taken =
    clean !== null &&
    ((loaded?.ownerName != null && keyOf(loaded.ownerName) === clean.key) ||
      (loaded?.members.some((m) => keyOf(m.name) === clean.key) ?? false) ||
      (loaded?.unlinked.some((p) => keyOf(p.name) === clean.key) ?? false) ||
      (loaded?.linked.some((l) => keyOf(l.name) === clean.key) ?? false));

  // Until the lists are in (or failed) a typed name might be a member, so it is not offered as new.
  const offerTyped = clean !== null && !taken && (loaded !== undefined || failed);

  const suggestions = choices.length;
  const newChoice: Choice | undefined = offerTyped ? { key: `new:${clean.key}`, group: "new", label: clean.name, note: "Only you see this name. You can link it to their account later in People.", to: { name: clean.name }, isNew: true } : undefined;
  if (newChoice) choices.push(newChoice);

  // The pick is the manual one while its row is still listed; otherwise the one exact match, or the new name when nothing else is listed.
  const exact = choices.slice(0, suggestions).filter((c) => fold(c.label) === needle);
  const auto = exact.length === 1 ? exact[0] : suggestions === 0 && offerTyped ? choices[0] : undefined;
  const pick = choices.find((c) => c.key === picked) ?? auto;
  if (picked !== null && !choices.some((c) => c.key === picked)) setPicked(null); // a pick whose row left is forgotten, not revived

  // The button or Enter (the phone keyboard's Go): lends to the pick, and only with one.
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !pick) return;
    onLend(pick.to);
  }

  return (
    <form className="lend-box" onSubmit={submit}>
      <label>
        Who's borrowing it?
        <input ref={input} type="text" value={typed} onChange={(e) => setTyped(e.target.value)} dir="auto" autoComplete="off" enterKeyHint="go" />
      </label>
      {loaded === undefined && !failed && <p>Loading your people.</p>}
      {failed && <p>Couldn't load your people, but you can still type a name.</p>}
      {tooLong && <p>Names are up to 60 characters.</p>}
      <div className="lend-actions">
        <button type="submit" disabled={busy || !pick}>{busy ? "Lending…" : pick ? <>Lend to <Name>{pick.label}</Name>{pick.isNew && " (not on the app)"}</> : "Lend"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
      {(["On the app", "Not on the app"] as const).map((heading, g) => {
        const rows = choices.filter((c) => c.group === (g === 0 ? "app" : "off"));
        if (rows.length === 0) return null;
        return (
          <div key={heading} role="group" aria-labelledby={`${uid}-${g}`} className="lend-group">
            <h2 id={`${uid}-${g}`}>{heading}</h2>
            <ul>
              {rows.map((c) => (
                <li key={c.key}>
                  <label>
                    <input type="radio" name="lend-to" checked={pick?.key === c.key} disabled={busy} onChange={() => setPicked(c.key)} onClick={() => setPicked(c.key)} />
                    <span><Name>{c.label}</Name>{" "}<span className="note">{c.note}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {newChoice && (
        <ul className="lend-new">
          <li>
            <label>
              <input type="radio" name="lend-to" checked={pick?.key === newChoice.key} disabled={busy} aria-labelledby={`${uid}-add`} aria-describedby={`${uid}-note`} onChange={() => setPicked(newChoice.key)} onClick={() => setPicked(newChoice.key)} />
              <span>
                <span id={`${uid}-add`}>Add "<Name>{newChoice.label}</Name>" as someone not on the app</span>{" "}
                <span id={`${uid}-note`} className="note">{newChoice.note}</span>
              </span>
            </label>
          </li>
        </ul>
      )}
    </form>
  );
}
