import { useEffect, useRef, useState } from "react";
import { api, ApiError, query, roleNames, stockRoles, useData, write, type Session } from "./api";
import { Branches } from "./branches";
import { Inventory, Ledger } from "./inventory";
import { Purchasing } from "./purchasing";
import { Transfers } from "./transfers";
import { ClinicalAdmin, Handoffs, Patients } from "./clinical";
import { Appointments } from "./clinical-appointments";

export type ViewProps = {
  token: string; session: Session; branchId: string; revision: number;
  refresh: (message: string) => void; setDirty: (dirty: boolean) => void; navigate: (url: string) => void;
  canDiscard: () => boolean;
};

export function useSave(props: ViewProps) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save<T>(path: string, method: string, data: object | undefined,
    message: string | ((result: T) => string), done?: (result: T) => void, keyed = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    let pendingKey: string | undefined;
    try {
      if (keyed) {
        const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([path, data])));
        pendingKey = `optical.pending.${props.session.actor.id}.${Array.from(new Uint8Array(fingerprint), (byte) =>
          byte.toString(16).padStart(2, "0")).join("")}`;
        const requestKey = sessionStorage.getItem(pendingKey) ?? crypto.randomUUID();
        sessionStorage.setItem(pendingKey, requestKey);
        data = { ...data, requestKey };
      }
      const result = await api<T>(path, props.token, write(method, data));
      if (pendingKey) sessionStorage.removeItem(pendingKey);
      props.setDirty(false);
      props.refresh(typeof message === "function" ? message(result) : message);
      done?.(result);
    } catch (problem) {
      const rejected = problem instanceof ApiError && problem.status < 500 && problem.status !== 408;
      if (pendingKey && rejected) sessionStorage.removeItem(pendingKey);
      setError(keyed && !rejected
        ? "Could not confirm the result. Retry this submission with the same values."
        : problem instanceof Error ? problem.message : "Could not save the change.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function post<T>(path: string, data: object, message: string | ((result: T) => string), done?: (result: T) => void) {
    return save(path, "POST", data, message, done, true);
  }
  return { save, post, busy, error };
}

export function RequestMessage({ error, loading }: { error?: string; loading?: boolean }) {
  if (error) return <p role="alert" className="notice error">{error}</p>;
  return loading ? <p role="status" className="notice">Loading…</p> : null;
}

export function Workspace({ token, seedSession, signOut }: {
  token: string; seedSession: Session; signOut: () => void;
}) {
  const [location, setLocation] = useState(window.location.pathname + window.location.search);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const dirty = useRef(false);
  const current = useRef(location);
  const heading = useRef<HTMLHeadingElement>(null);
  const refreshed = useData<Session>("/session", token, revision);
  const session = refreshed?.data ?? seedSession;
  const url = new URL(location, window.location.origin);
  const owner = session.actor.owner;
  const landedBranch = session.branches.find((item) => item.active && item.roles.some((role) => stockRoles.includes(role)));
  const clinicianBranch = session.branches.find((item) => item.active && item.roles.includes("optometrist"));
  const landing = clinicianBranch ? `/patients?branch=${clinicianBranch.id}`
    : owner ? "/branches" : landedBranch ? `/inventory?branch=${landedBranch.id}` : "/branches";
  const route = url.pathname === "/" ? new URL(landing, window.location.origin) : url;
  const effectiveBranch = route.searchParams.get("branch") || "";
  const selected = session.branches.find((item) => item.id === effectiveBranch);
  const canReadStock = owner || (selected
    ? selected.roles.some((role) => stockRoles.includes(role))
    : session.branches.some((item) => item.roles.some((role) => stockRoles.includes(role))));
  const canReadLedger = owner || (selected
    ? selected.roles.includes("stock")
    : session.branches.some((item) => item.roles.includes("stock")));
  const hasRole = (roles: string[]) => (selected ? [selected] : session.branches)
    .some((branch) => branch.roles.some((role) => roles.includes(role)));
  const canFindPatients = hasRole(["optometrist", "counter", "dispensing"]);
  const canSchedule = hasRole(["optometrist", "counter"]);
  const notInScope = Boolean(effectiveBranch && !selected);
  const labels = [...new Set(owner ? ["Owner"] : (selected ? selected.roles : session.branches.flatMap((item) => item.roles)).map((role) => roleNames[role]))];
  const section = route.pathname;

  function allowLeave() {
    return !dirty.current || window.confirm("Discard your unsaved changes?");
  }
  function setRoute(next: string) {
    current.current = next;
    dirty.current = false;
    setMessage("");
    setLocation(next);
  }
  function navigate(next: string) {
    if (next === current.current || !allowLeave()) return;
    window.history.pushState({}, "", next);
    setRoute(next);
  }

  useEffect(() => {
    function onPop() {
      if (!allowLeave()) { window.history.pushState({}, "", current.current); return; }
      setRoute(window.location.pathname + window.location.search);
    }
    function onUnload(event: BeforeUnloadEvent) {
      if (dirty.current) { event.preventDefault(); event.returnValue = ""; }
    }
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [location]);

  const props: ViewProps = {
    token, session, branchId: effectiveBranch, revision, navigate, canDiscard: allowLeave,
    setDirty(value) { dirty.current = value; },
    refresh(notice) { setMessage(notice); setRevision((value) => value + 1); },
  };
  const scope = query({ branch: selected?.id || "" });
  const headings: Record<string, string> = {
    "/branches": "Branches", "/inventory": "Inventory", "/ledger": "Stock ledger",
    "/purchasing": "Purchasing", "/transfers": "Transfers",
    "/patients": "Patients", "/handoffs": "Prescription handoffs", "/appointments": "Appointments", "/clinical-admin": "Clinical settings",
  };
  function nav(path: string, label: string) {
    const href = path + (scope ? "?" + scope : "");
    return <a key={path} href={href} aria-current={section === path ? "page" : undefined}
      onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(href); } }}>{label}</a>;
  }

  return <>
    <a className="skip-link" href="#content">Skip to content</a>
    <header className="shell-header">
      <div className="brand"><img src="/icon-192.png" width="36" height="36" alt="" /><div><strong>Optical Operations</strong><span>Iloilo clinic system</span></div></div>
      <label className="scope">Active branch
        <select aria-label="Active branch" value={selected?.id || ""} onChange={(event) => {
          const next = query({ branch: event.target.value });
          navigate(section + (next ? "?" + next : ""));
        }}>
          <option value="">All permitted branches</option>
          {session.branches.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (archived)"}</option>)}
        </select>
      </label>
      <div className="staff"><span>{session.actor.name}</span><button className="secondary" onClick={() => { if (allowLeave()) { dirty.current = false; signOut(); } }}>Sign out</button></div>
    </header>
    <div className="shell">
      <nav aria-label="Workspace">
        {nav("/branches", "Branches")}
        {canReadStock && nav("/inventory", "Inventory")}
        {canReadLedger && nav("/purchasing", "Purchasing")}
        {canReadLedger && nav("/transfers", "Transfers")}
        {canReadLedger && nav("/ledger", "Stock ledger")}
        {canFindPatients && nav("/patients", "Patients")}
        {canFindPatients && nav("/handoffs", "Prescription handoffs")}
        {canSchedule && nav("/appointments", "Appointments")}
        {owner && nav("/clinical-admin", "Clinical settings")}
      </nav>
      <main id="content">
        <div className="page-heading"><p className="eyebrow">{selected?.name ?? "Branch operations"}{labels.length > 0 ? ` · ${labels.join(", ")}` : ""}</p>
          <h1 ref={heading} tabIndex={-1}>{headings[section] ?? "View unavailable"}</h1></div>
        {message && <p className="notice success" role="status">{message}</p>}
        {refreshed?.error ? <p role="alert" className="notice error">{refreshed.error}</p>
          : notInScope ? <p className="notice error" role="alert">This branch is outside your access.</p>
          : section === "/branches" ? <Branches key={effectiveBranch} {...props} />
          : section === "/inventory" && canReadStock ? <Inventory key={route.href} {...props} params={route.searchParams} />
          : section === "/purchasing" && canReadLedger ? <Purchasing key={route.href} {...props} params={route.searchParams} />
          : section === "/transfers" && canReadLedger ? <Transfers key={route.href} {...props} params={route.searchParams} />
          : section === "/ledger" && canReadLedger ? <Ledger key={route.href} {...props} params={route.searchParams} />
          : section === "/patients" && canFindPatients ? <Patients key={route.href} {...props} params={route.searchParams} />
          : section === "/handoffs" && canFindPatients ? <Handoffs key={route.href} {...props} params={route.searchParams} />
          : section === "/appointments" && canSchedule ? <Appointments key={route.href} {...props} />
          : section === "/clinical-admin" && owner ? <ClinicalAdmin key={route.href} {...props} />
          : <p className="notice error" role="alert">This view is unavailable for your account.</p>}
      </main>
    </div>
  </>;
}
