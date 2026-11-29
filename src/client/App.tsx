import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Member, RefusalReason } from "../shared/types";
import { getMe, logout } from "./api";
import { clearCount, newEpoch, recall, remember } from "./readMemory";
import { matchRoute } from "./route";
import { APP_NAME, ShellContext, tabFor, type Tab } from "./shell";
import { TabBar } from "./TabBar";
import { CopyPage } from "./screens/CopyPage";
import { Holding } from "./screens/Holding";
import { Import } from "./screens/Import";
import { Me } from "./screens/Me";
import { Members } from "./screens/Members";
import { Mine } from "./screens/Mine";
import { People } from "./screens/People";
import { Shelf } from "./screens/Shelf";
import { NotFound } from "./screens/NotFound";

// Pairing and label printing carry the barcode decoder and the QR drawer; the other pages need neither.
const Pair = lazy(() => import("./screens/Pair").then((m) => ({ default: m.Pair })));
const Labels = lazy(() => import("./screens/Labels").then((m) => ({ default: m.Labels })));

const refusalText: Record<RefusalReason, string> = {
  "not-invited": "This library is invite-only right now. Ask Natalie to add you.",
  removed: "This account no longer has access.",
  unverified: "Google hasn't verified that email address yet.",
  failed: "Sign-in didn't finish. Please try again.",
  unavailable: "The library is having trouble right now. Please try again later.",
};

function explain(refused: string): string {
  return Object.hasOwn(refusalText, refused) ? refusalText[refused as RefusalReason] : refusalText.failed;
}

function readLocation() {
  const params = new URLSearchParams(location.search);
  const refused = params.get("refused");
  const hadRefused = params.has("refused");
  params.delete("refused");
  const query = params.toString();
  const route = matchRoute(location.pathname);
  // The legacy /more is /me from here on, so sign-in never returns to it.
  const returnTo = (route.name === "more" ? "/me" : location.pathname) + (query ? `?${query}` : "");
  return { refused, hadRefused, returnTo, cleanUrl: returnTo + location.hash, route };
}

export function App() {
  // Read once: the refusal is shown, then dropped from the address bar so a reload does not repeat it.
  const [{ refused, hadRefused, returnTo, cleanUrl, route }] = useState(readLocation);
  // The member last seen in this tab, if its epoch is current: the screen draws at once and /api/me checks behind it.
  const [remembered] = useState(() => recall<Member>("read:me"));
  const [member, setMember] = useState<Member | null | undefined>(remembered);
  const [trouble, setTrouble] = useState(false);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<Tab | null>(() => tabFor(route));
  const [signingOut, setSigningOut] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const shell = useMemo(() => ({ setTab, setSignedOut }), []);
  const showBar = member !== undefined && member !== null && !signedOut;

  // Made during render, not only in the effect: a remembered wall restores its place in its own layout effect, which
  // runs before any effect of App's, and without the room a scroll near the wall's end is clamped short.
  if (showBar) document.getElementById("root")?.classList.add("has-tab-bar");
  useEffect(() => {
    if (!showBar) return;
    const root = document.getElementById("root");
    root?.classList.add("has-tab-bar");
    return () => root?.classList.remove("has-tab-bar");
  }, [showBar]);

  useEffect(() => {
    // One write: the refusal is dropped and /mine becomes / and /more becomes /me, so neither undoes the other.
    if (hadRefused || route.name === "mine" || route.name === "more") {
      try {
        history.replaceState(null, "", route.name === "mine" ? "/" : cleanUrl);
      } catch {
        // An odd path (e.g. "//x") can make this throw; the page must still render.
      }
    }
    let live = true;
    const since = clearCount();
    getMe().then(
      (m) => {
        if (!live) return;
        if (remembered !== undefined && m?.id !== remembered.id) {
          // Signed out, or someone else: start afresh, so nothing of the remembered member reaches another render.
          newEpoch();
          location.reload();
          return;
        }
        if (m === null) return setMember(null);
        remember("read:me", m.id, m, since);
        setMember((shown) => (JSON.stringify(shown) === JSON.stringify(m) ? shown : m));
      },
      (e: unknown) => {
        // A remembered member stays on screen through a failed check, as the screens keep their data.
        if (!live || remembered !== undefined) return;
        if ((e as { status?: unknown } | null)?.status === 503) setTrouble(true);
        else setMember(null);
      },
    );
    return () => {
      live = false;
    };
  }, [hadRefused, cleanUrl, route.name, remembered]);

  useEffect(() => {
    // A page restored from the back-forward cache keeps old state; start it afresh.
    const onPageShow = (e: Event) => {
      if ((e as PageTransitionEvent).persisted) location.reload();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  if (trouble) {
    return (
      <>
        <h1>{APP_NAME}</h1>
        <p role="alert" className="refusal">{refusalText.unavailable}</p>
        <button type="button" onClick={() => location.reload()}>Try again</button>
      </>
    );
  }

  if (member === undefined) return <h1>{APP_NAME}</h1>;

  // `route` never changes within App, so the keys below are inert: insurance in case navigation stops being a full page load.
  const screen =
    route.name === "me" || route.name === "more" ? (
      <Me
        member={member}
        returnTo={returnTo}
        notice={notice}
        busy={signingOut}
        onLogout={() => {
          if (signingOut) return;
          setNotice(undefined);
          setSigningOut(true);
          logout().then(
            // Land on the wall, so the next sign-in does not return to Me.
            () => location.assign("/"),
            () => {
              setSigningOut(false);
              setNotice("Couldn't sign out. Check your connection and try again.");
            },
          );
        }}
      />
    ) : route.name === "copy" ? (
      <CopyPage code={route.code} member={member} returnTo={returnTo} />
    ) : route.name === "copy-by-id" ? (
      <CopyPage copyId={route.id} member={member} returnTo={returnTo} />
    ) : route.name === "pair" ? (
      <Pair member={member} returnTo={returnTo} />
    ) : route.name === "labels" ? (
      <Labels member={member} returnTo={returnTo} />
    ) : route.name === "home" || route.name === "mine" ? (
      <Mine member={member} returnTo={returnTo} />
    ) : route.name === "shelf" ? (
      <Shelf key={route.id} id={route.id} member={member} returnTo={returnTo} />
    ) : route.name === "holding" ? (
      <Holding member={member} returnTo={returnTo} />
    ) : route.name === "import" ? (
      <Import member={member} returnTo={returnTo} />
    ) : route.name === "members" ? (
      <Members member={member} returnTo={returnTo} />
    ) : route.name === "people" ? (
      <People member={member} returnTo={returnTo} />
    ) : route.name === "member" ? (
      <Members key={route.id} id={route.id} member={member} returnTo={returnTo} />
    ) : (
      <NotFound />
    );

  return (
    <ShellContext.Provider value={shell}>
      {refused !== null && <p role="alert" className="refusal app-chrome">{explain(refused)}</p>}
      <Suspense fallback={<p>Loading…</p>}>{screen}</Suspense>
      {showBar && <TabBar active={tab} />}
    </ShellContext.Provider>
  );
}
