import { useState } from "react";
import type { Member } from "../../shared/types";
import { getMyStats } from "../api";
import { APP_NAME } from "../shell";
import { MeStats } from "./MeStats";
import { SignIn } from "./SignIn";
import { Trouble } from "./Trouble";
import { useLoaded } from "./useLoaded";

const tools = [
  { href: "/labels", label: "Print labels" },
  { href: "/people", label: "People" },
  { href: "/import", label: "Import from StoryGraph" },
];

// The stats are read on every visit and never remembered. Until the first read settles (it times out after 10s) only the
// heading shows; then the stats (or the retry) and the tools appear together. The tools stay mounted through a retry,
// so Sign out stays reachable while it runs.
export function Me(props: {
  member: Member | null;
  returnTo: string;
  notice?: string;
  busy?: boolean;
  onLogout: () => void;
}) {
  const { member, returnTo, notice, busy, onLogout } = props;
  const { state, retry } = useLoaded(getMyStats, member !== null);
  const [settled, setSettled] = useState(false);
  if (!settled && state.status !== "loading") setSettled(true);
  if (!member || state.status === "lost") {
    return (
      <>
        <h1>{APP_NAME}</h1>
        <SignIn returnTo={returnTo} />
      </>
    );
  }
  return (
    <div className="me-page">
      <h1>Me</h1>
      {state.status === "ok" ? <MeStats stats={state.data} />
        : state.status !== "loading" && <div className="me-trouble"><Trouble onRetry={retry} /></div>}
      {settled && <MeTools notice={notice} busy={busy} onLogout={onLogout} />}
    </div>
  );
}

// More's tools as they were, and Sign out with its notice. Exported for the dev preview.
export function MeTools({ notice, busy, onLogout }: { notice?: string; busy?: boolean; onLogout: () => void }) {
  return (
    <>
      <ul className="me-tools">
        {tools.map((t) => (
          <li key={t.href}><a href={t.href}>{t.label}</a></li>
        ))}
      </ul>
      <div className="me-signout">
        {notice !== undefined && <p role="alert" className="refusal">{notice}</p>}
        <button type="button" disabled={busy} onClick={onLogout}>Sign out</button>
      </div>
    </>
  );
}
