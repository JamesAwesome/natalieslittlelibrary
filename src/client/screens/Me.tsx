import type { Member } from "../../shared/types";
import { APP_NAME } from "../shell";
import { SignIn } from "./SignIn";

const tools = [
  { href: "/labels", label: "Print labels" },
  { href: "/people", label: "People" },
  { href: "/import", label: "Import from StoryGraph" },
];

export function Me(props: {
  member: Member | null;
  returnTo: string;
  notice?: string;
  busy?: boolean;
  onLogout: () => void;
}) {
  const { member, returnTo, notice, busy, onLogout } = props;
  if (!member) {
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
      <ul className="me-tools">
        {tools.map((t) => (
          <li key={t.href}><a href={t.href}>{t.label}</a></li>
        ))}
      </ul>
      <div className="me-signout">
        {notice !== undefined && <p role="alert" className="refusal">{notice}</p>}
        <button type="button" disabled={busy} onClick={onLogout}>Sign out</button>
      </div>
    </div>
  );
}
