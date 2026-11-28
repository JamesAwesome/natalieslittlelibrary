import { useContext, useLayoutEffect, useState } from "react";
import { embeddedBrowser } from "../embedded";
import { newEpoch } from "../readMemory";
import { ShellContext } from "../shell";

// No query or hash: the address is for sharing, not for carrying this visit's state.
const address = () => location.origin + location.pathname;

function CopyLink() {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(address());
      setState("copied");
    } catch {
      setState("manual");
    }
  }
  return (
    <>
      <button type="button" onClick={copy}>{state === "copied" ? "Copied" : "Copy link"}</button>
      {state === "manual" && (
        <p>
          <input type="text" readOnly aria-label="Address of this page" value={address()}
            onFocus={(e) => e.currentTarget.select()} />
        </p>
      )}
    </>
  );
}

export function SignIn({ returnTo }: { returnTo: string }) {
  // Signing in is a signed-out state: the shell hides the tab bar while this is on screen.
  const { setSignedOut } = useContext(ShellContext);
  // A layout effect, so the bar and the sign-in link never share a painted frame.
  useLayoutEffect(() => {
    setSignedOut(true);
    return () => setSignedOut(false);
  }, [setSignedOut]);
  const app = embeddedBrowser(navigator.userAgent);
  if (app !== null) {
    return (
      <>
        <p>Google won't let you sign in inside {app}. Open this page in Safari or Chrome.</p>
        <CopyLink />
      </>
    );
  }
  // Starting a sign-in starts a new epoch, so no tab draws this visitor's (or anyone's) remembered reads after it.
  // A middle click opens the link in a new tab and fires only auxclick.
  return (
    <a className="button" href={`/auth/login?returnTo=${encodeURIComponent(returnTo)}`}
      onClick={() => newEpoch()} onAuxClick={() => newEpoch()}>Sign in with Google</a>
  );
}
