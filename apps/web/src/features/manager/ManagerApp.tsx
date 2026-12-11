import { Purchases } from "./views/Purchases";
import { useEffect, useState, type FormEvent } from "react";
import type { ManagerApi, Session } from "./types";
import { Overview } from "./views/Overview";
import { AlertList } from "./views/AlertList";
import { AlertView } from "./views/AlertView";
import { QualityList } from "./views/QualityList";
import { LotView } from "./views/LotView";
import { Transfers } from "./views/Transfers";
import { Audit } from "./views/Audit";

const TABS = [
  ["overview", "Overview"],
  ["alerts", "Action queue"],
  ["quality", "Lot quality"],
  ["transfers", "Transfers"],
  ["purchases", "Replenishment"],
  ["audit", "Audit trail"],
] as const;

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "") || "overview";
  const [route, set] = useState(read);
  useEffect(() => {
    const on = () => {
      set(read());
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function ManagerApp({ api }: { api: ManagerApi }) {
  const [session, setSession] = useState<Session | null>(
    api.illustrative ? { token: "mock", email: "manager@demo.test" } : null,
  );
  const route = useRoute();
  const [section, id] = route.split("/");
  if (!session) return <SignIn api={api} done={setSession} />;
  const number = Number(id);
  return (
    <>
      {api.illustrative && (
        <p className="banner" role="note">
          <strong>Illustrative mockup.</strong> Every name and number is made
          up. Nothing here is a measured result.
        </p>
      )}
      <header className="top">
        <div className="brand">
          Warehouse Network <span>Manager</span>
        </div>
        <nav aria-label="Manager sections">
          {TABS.map(([key, label]) => (
            <a
              key={key}
              href={`#/${key}`}
              aria-current={section === key ? "page" : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="who">
          {session.email}
          {!api.illustrative && (
            <button className="link" onClick={() => location.reload()}>
              Sign out
            </button>
          )}
        </div>
      </header>
      <main>
        {section === "overview" && <Overview api={api} />}
        {section === "alerts" &&
          (id ? (
            <AlertView key={id} api={api} id={number} />
          ) : (
            <AlertList api={api} />
          ))}
        {section === "quality" &&
          (id ? (
            <LotView key={id} api={api} id={number} />
          ) : (
            <QualityList api={api} />
          ))}
        {section === "transfers" && <Transfers api={api} />}
        {section === "purchases" && <Purchases api={api} />}
        {section === "audit" && <Audit api={api} />}
      </main>
    </>
  );
}

function SignIn({
  api,
  done,
}: {
  api: ManagerApi;
  done: (s: Session) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      done(
        await api.login(
          String(form.get("email")),
          String(form.get("password")),
        ),
      );
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="signin">
      <form className="card" onSubmit={submit}>
        <h1>Manager sign in</h1>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
