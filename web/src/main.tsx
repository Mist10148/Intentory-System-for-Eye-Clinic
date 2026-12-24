import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import { api, ApiError, useData, write } from "./api";
import { Workspace } from "./workspace";
import { Booking } from "./clinical-appointments";
import { forgetActor, offlineSession, rememberActor, sessionEnded, sharedSignOut, signOutKey } from "./offline-store";
import "./styles.css";

const demoKey = "optical-demo-session";
const supabaseKey = "optical-supabase-session";
function clearLocalSession() {
  sessionStorage.removeItem(demoKey);
  sessionStorage.removeItem(supabaseKey);
}
const issuer = import.meta.env.VITE_COGNITO_ISSUER;
const client = import.meta.env.VITE_COGNITO_CLIENT_ID;
const oidc = issuer && client ? new UserManager({
  authority: issuer,
  client_id: client,
  redirect_uri: window.location.origin + "/",
  post_logout_redirect_uri: window.location.origin + "/",
  response_type: "code",
  scope: "openid",
  automaticSilentRenew: false,
  monitorSession: false,
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
}) : null;

async function initialToken() {
  const search = new URLSearchParams(window.location.search);
  if (oidc && search.has("state") && (search.has("code") || search.has("error"))) {
    try {
      return (await oidc.signinRedirectCallback()).access_token;
    } finally {
      window.history.replaceState({}, "", "/");
    }
  }
  if (oidc) {
    const user = await oidc.getUser();
    return user && !user.expired ? user.access_token : "";
  }
  return sessionStorage.getItem(supabaseKey) || sessionStorage.getItem(demoKey) || "";
}

function Login({ onSignIn, message }: { onSignIn: (token: string) => Promise<void>; message: string }) {
  const [attempt, setAttempt] = useState(0);
  const options = useData<{ mode: string }>("/auth/options", "", attempt);
  const demos = useData<{ id: string; name: string }[]>(options?.data?.mode === "demo" ? "/auth/demo-users" : null, "", attempt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const retry = () => setAttempt((value) => value + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);
  async function signIn(credentials?: string | { email: string; password: string }) {
    setBusy(true);
    setError("");
    try {
      if (!credentials && oidc) return await oidc.signinRedirect();
      const passwordSignIn = typeof credentials === "object";
      const path = passwordSignIn ? "/auth/supabase-session" : "/auth/demo-session";
      const { token } = await api<{ token: string }>(path, "", write("POST",
        passwordSignIn ? credentials : { staffId: credentials }));
      await onSignIn(token);
      clearLocalSession();
      sessionStorage.setItem(passwordSignIn ? supabaseKey : demoKey, token);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return <main className="login-wrap">
    <div className="login-heading"><img src="/icon-192.png" width="48" height="48" alt="" /><div><p>Iloilo clinic system</p><h1>Optical Operations</h1></div></div>
    <section className="panel">
      <h2>Staff sign-in</h2>
      {(error || message || demos?.error || options?.error) && <p role="alert" className="notice error">{error || message || demos?.error || options?.error}</p>}
      {!options && <p role="status">Checking sign-in availability…</p>}
      {options && (!options.data?.mode || demos?.error) && <button type="button" className="secondary"
        onClick={() => setAttempt((value) => value + 1)}>Retry connection</button>}
      {options?.data?.mode === "demo" && <><p className="muted">Local demo accounts</p><div className="demo-grid">
        {demos?.data?.map((account) => <button key={account.id} disabled={busy} onClick={() => void signIn(account.id)}>{account.name}</button>)}
      </div></>}
      {options?.data?.mode === "cognito" && oidc && <button disabled={busy} onClick={() => void signIn()}>Continue to staff sign-in</button>}
      {options?.data?.mode === "supabase" && <form className="field-grid" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void signIn({ email: String(form.get("email")), password: String(form.get("password")) });
      }}>
        <label className="full">Email<input type="email" name="email" autoComplete="username" required maxLength={320} /></label>
        <label className="full">Password<input type="password" name="password" autoComplete="current-password" required maxLength={1024} /></label>
        <div className="full"><button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></div>
      </form>}
      {(options?.data?.mode === "disabled" || (options?.data?.mode === "cognito" && !oidc)) &&
        <p className="notice">Staff sign-in is unavailable in this environment.</p>}
    </section>
  </main>;
}

function App() {
  const [access, setAccess] = useState<{ token: string; session: import("./api").Session }>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  async function signIn(token: string, restoring = false) {
    const session = await api<import("./api").Session>("/session", token);
    if (restoring && sessionEnded()) {
      forgetActor();
      clearLocalSession();
      await oidc?.removeUser();
      return;
    }
    rememberActor(session.actor.id);
    setAccess({ token, session });
    setMessage("");
  }
  useEffect(() => {
    async function restore() {
      let token = "";
      try {
        if (sessionEnded()) {
          forgetActor();
          clearLocalSession();
          await oidc?.removeUser();
          return;
        }
        token = await initialToken();
        if (token) await signIn(token, true);
        else {
          const health = await api<{ status: string }>("/health/live");
          if (health?.status !== "ok") throw new Error("The service is unreachable.");
        }
      } catch (error) {
        if (!(error instanceof ApiError) || error.status >= 500) {
          const cached = await offlineSession().catch(() => undefined);
          if (cached) { setAccess({ token, session: cached }); return; }
        }
        forgetActor();
        clearLocalSession();
        setMessage(error instanceof ApiError ? error.message : "Could not restore sign-in.");
      }
    }
    void restore().finally(() => setLoading(false));
  }, []);
  const actorId = access?.session.actor.id;
  useEffect(() => {
    if (!actorId) return;
    function onStorage(event: StorageEvent) {
      if (event.key !== signOutKey(actorId!) || !sessionEnded()) return;
      window.history.replaceState({}, "", "/");
      forgetActor();
      clearLocalSession();
      setAccess(undefined);
      setMessage("This account signed out in another tab.");
      void oidc?.removeUser().catch(() => {});
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [actorId]);
  async function signOut() {
    const token = access?.token;
    window.history.replaceState({}, "", "/");
    setAccess(undefined);
    if (actorId) sharedSignOut(actorId);
    forgetActor();
    if (oidc) {
      await oidc.removeUser();
      const domain = import.meta.env.VITE_COGNITO_LOGIN_DOMAIN;
      if (domain && client) {
        const search = new URLSearchParams({ client_id: client, logout_uri: window.location.origin + "/" });
        window.location.assign(domain.replace(/\/$/, "") + "/logout?" + search.toString());
      }
    } else {
      const path = sessionStorage.getItem(supabaseKey) ? "/auth/supabase-session" : "/auth/demo-session";
      clearLocalSession();
      if (token) await api(path, token, write("DELETE")).catch(() => undefined);
    }
  }
  if (loading) return <main className="login-wrap" role="status">Checking your session…</main>;
  if (!access) return <Login onSignIn={signIn} message={message} />;
  return <Workspace key={access.session.actor.id} token={access.token} seedSession={access.session} signOut={() => void signOut()} />;
}

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing.");
createRoot(root).render(window.location.pathname === "/booking" ? <Booking /> : <App />);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/offline-worker.js").catch(() => {});
}
