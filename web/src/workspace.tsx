import { AccessManagement } from "./accounts";
import { Brand, Icon } from "./brand";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, query, roleNames, stockRoles, useData, write, type Session } from "./api";
import { Branches } from "./branches";
import { Inventory, Ledger } from "./inventory";
import { Purchasing } from "./purchasing";
import { Transfers } from "./transfers";
import { ClinicalAdmin, Handoffs, Patients } from "./clinical";
import { Appointments } from "./clinical-appointments";
import { Checkout, PriceSettings, StockCounts, SyncQueue } from "./operations";
import { useOfflineSync } from "./offline-sync";
import { OpticalJobs } from "./optical-jobs";
import { CounterSales, CounterSettingsView, CounterShifts } from "./counter-records";
import { Dashboard } from "./dashboard";
import { ReportRecords } from "./reporting";
import { StaffRecords } from "./staff-records";
import { ReportAnalytics } from "./report-analytics";
import { ReportPerformance } from "./report-performance";
import { OwnerAlerts } from "./owner-alerts";

export type ViewProps = {
  token: string; session: Session; branchId: string; revision: number;
  refresh: (message: string) => void; setDirty: (dirty: boolean) => void; navigate: (url: string) => void;
  canDiscard: () => boolean;
};

export function useSave(props: ViewProps) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  async function save<T>(path: string, method: string, data: object | undefined,
    message: string | ((result: T) => string), done?: (result: T) => void, keyed = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    setUncertain(false);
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
      setUncertain(Boolean(pendingKey && !rejected));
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
  return { save, post, busy, error, uncertain };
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

  const [more, setMore] = useState(false);
  const dirty = useRef(false);
  const current = useRef(location);
  const heading = useRef<HTMLHeadingElement>(null);
  const refreshed = useData<Session>("/session", token, revision);
  const session = refreshed?.data ?? seedSession;
  const sync = useOfflineSync(session.actor.id, token, () => setRevision((value) => value + 1));
  const url = new URL(location, window.location.origin);
  const owner = session.actor.owner;
  const auth = useData<{mode:string}>(owner && !session.demo ? "/auth/options" : null, "");
  const manageAccess = owner && auth?.data?.mode === "supabase";
  const landedBranch = session.branches.find((item) => item.active && item.roles.some((role) => stockRoles.includes(role)));
  const clinicianBranch = session.branches.find((item) => item.active && item.roles.includes("optometrist"));
  const counterBranch = session.branches.find((item) => item.active && item.roles.includes("counter"));
  const dispensingBranch = session.branches.find((item) => item.active && item.roles.includes("dispensing"));
  const managerBranch = session.branches.find((item) => item.active && item.roles.includes("manager"));
  const landing = clinicianBranch ? `/patients?branch=${clinicianBranch.id}`
    : owner ? "/dashboard" : counterBranch ? `/checkout?branch=${counterBranch.id}`
      : dispensingBranch ? `/jobs?branch=${dispensingBranch.id}` : managerBranch ? `/dashboard?branch=${managerBranch.id}`
      : landedBranch ? `/inventory?branch=${landedBranch.id}` : "/branches";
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
  const canCheckout = hasRole(["counter"]);
  const canManageCounter = owner || hasRole(["manager"]);
  const canUseJobs = canManageCounter || hasRole(["counter", "dispensing"]);
  const canReviewSales = canManageCounter || canCheckout;
  const notInScope = Boolean(effectiveBranch && !selected);
  const labels = [...new Set([...(owner ? ["Owner"] : []),
    ...(selected ? selected.roles : session.branches.flatMap((item) => item.roles)).map((role) => roleNames[role])])];
  const section = route.pathname;
  const exam = section === "/patients" && route.searchParams.get("tab") === "checkups";
  const context = selected?.name ?? "All branches";
  const day = new Intl.DateTimeFormat("en-GB", { weekday:"long", day:"numeric", month:"long", timeZone:"Asia/Manila" }).format(new Date());
  const subtitles: Record<string,string> = {
    "/transfers":"Pick an item, then the route. Branch chips show current stock.",
    "/jobs":context + " · Oldest in each column first",
    "/analytics":"Revenue and sales across " + context,
    "/checkout":context + " · Cashier " + session.actor.name,
    "/shifts":context + " · " + session.actor.name,
    "/patients":exam ? "Optometrist on duty · " + context : context,
    "/inventory":context + " · Available stock after reservations",
  };

  function allowLeave() {
    return !dirty.current || window.confirm("Discard your unsaved changes?");
  }
  function setRoute(next: string) {
    current.current = next;
    dirty.current = false;
    setMessage("");
    setMore(false);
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
    if (heading.current) document.title = heading.current.textContent + " · Your Optical Co.";
  }, [location]);
  useEffect(() => {
    if (more) document.querySelector<HTMLAnchorElement>("#phone-links a")?.focus();
  }, [more]);

  const props: ViewProps = {
    token, session, branchId: effectiveBranch, revision, navigate, canDiscard: allowLeave,
    setDirty(value) { dirty.current = value; },
    refresh(notice) { setMessage(notice); setRevision((value) => value + 1); },
  };
  const scope = query({ branch: selected?.id || "" });
  const headings: Record<string, string> = {
    "/dashboard": "Dashboard", "/report-records": "Report records",
    "/staff-records": "Staff records", "/access":"Access management",
    "/analytics": "Analytics", "/performance": "Targets and commissions", "/owner-alerts": "Owner alerts",
    "/branches": "Branches", "/inventory": "Inventory", "/ledger": "Stock ledger",
    "/purchasing": "Purchasing", "/transfers": "Stock transfers",
    "/patients": "Patient records", "/handoffs": "Prescription handoffs", "/appointments": "Appointments", "/clinical-admin": "Clinical settings",
    "/checkout": "New sale", "/stock-counts": "Physical stock counts", "/sync": "Sync queue", "/prices": "Checkout prices",
    "/jobs": "Job orders", "/sales": "Sales and balances", "/shifts": "Close shift", "/counter-settings": "Counter setup",
  };
  const localRoute = section === "/checkout" || section === "/stock-counts" || section === "/sync";
  const pending = sync.entries.filter((entry) => entry.status === "pending" || entry.status === "review" || entry.status === "staged").length;
  const secondary = [
    [canManageCounter,"/dashboard","Dashboard"],
    [owner,"/staff-records","Staff records"], [manageAccess,"/access","Access management"],
    [canManageCounter,"/analytics","Analytics"], [canManageCounter,"/performance","Targets and commissions"], [owner,"/owner-alerts","Owner alerts"],
    [true,"/branches","Branches"], [canReadStock,"/inventory","Inventory"], [canReadLedger,"/purchasing","Purchasing"],
    [canReadLedger,"/transfers","Transfers"], [canReadLedger,"/ledger","Stock ledger"], [canFindPatients,"/patients","Patients"],
    [hasRole(["optometrist"]),"/eye-exams","Eye exams"], [canFindPatients,"/handoffs","Prescription handoffs"], [canSchedule,"/appointments","Appointments"],
    [owner,"/clinical-admin","Clinical settings"], [canCheckout,"/checkout","Sales"],
    [canUseJobs,"/jobs","Job orders"], [canReviewSales,"/sales","Sales and balances"],
    [canReviewSales,"/shifts","Close shift"], [canManageCounter,"/counter-settings","Counter setup"],
    [canReadLedger,"/stock-counts","Stock counts"], [owner,"/prices","Checkout prices"], [true,"/sync","Sync queue"],
  ] as const;
  const order = ["/dashboard","/analytics","/inventory","/transfers","/patients","/eye-exams","/jobs","/checkout","/shifts"];
  const primary = order.flatMap((key) => secondary.filter(([visible,path]) => visible && path === key));
  const extra = secondary.filter(([visible,path]) => visible && !order.includes(path));
  const priority = [canCheckout ? "/checkout" : canFindPatients && !hasRole(["dispensing"]) ? "/patients" : canManageCounter ? "/dashboard" : canUseJobs ? "/jobs" : "/inventory",
    canCheckout ? "/jobs" : canManageCounter ? "/shifts" : canSchedule ? "/appointments" : hasRole(["dispensing"]) ? "/patients" : "/stock-counts", "/sync"];
  const phonePrimary = priority.flatMap((path) => secondary.filter((entry) => entry[0] && entry[1] === path));
  function nav(path: string, label: string) {
    const href = path === "/eye-exams" ? "/patients?" + query({branch:effectiveBranch || clinicianBranch?.id || "",tab:"checkups",
      patient:section === "/patients" ? route.searchParams.get("patient") || "" : ""}) : path + (scope ? "?" + scope : "");
    return <a key={path} href={href} aria-current={(exam ? "/eye-exams" : section) === path ? "page" : undefined}
      onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(href); } }}><Icon path={path} /><span>{label}</span></a>;
  }

  return <>
    <a className="skip-link" href="#content">Skip to content</a>
    <div className="shell">
      <aside className="side-rail">
        <Brand />
        <nav id="workspace-nav" aria-label="Workspace">
          {primary.map(([,path,label]) => nav(path,label))}
          <details open={extra.some(([,path]) => path === section)}>
            <summary><Icon path="more" />More</summary>
            {extra.map(([,path,label]) => nav(path,label))}
          </details>
        </nav>
        <div className="who">{session.demo ? "Prototype with example data" : session.actor.name}</div>
      </aside>
      <div className="workspace-body">
      <header className="shell-header">
        <div className="mobile-mark"><Brand /></div>
        <div className="header-actions">
          {session.demo && <span className="brand demo-tag">Demo data</span>}
          <div className="sync-indicator" data-online={sync.connection === "online"} role="status">
        {sync.connection === "online" ? "Online" : sync.connection === "sign-in" ? "Sign in to sync" : sync.connection === "checking" ? "Checking connection" : "Offline"}
        {pending > 0 && ` · ${pending} to sync or review`}
      </div>
          <span className="role-tag">{owner ? "Owner" : labels.join(", ") || "Staff"}</span>
          <select aria-label="Active branch" value={selected?.id || ""} onChange={(event) => {
          const reporting = ["/dashboard", "/analytics", "/report-records", "/performance", "/owner-alerts"].includes(section);
          const filters = new URLSearchParams(reporting ? route.search : "");
          for (const key of ["branch", "compare", "page", "record", "positionBranch"]) filters.delete(key);
          if (event.target.value) filters.set("branch", event.target.value);
          const next = filters.toString();
          navigate(section + (next ? "?" + next : ""));
        }}>
          <option value="">All permitted branches</option>
          {session.branches.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (archived)"}</option>)}
        </select>
          {owner && <button className="bell" aria-label="Open owner alerts" onClick={() => navigate("/owner-alerts?" + scope)}><Icon path="/owner-alerts" /></button>}
          {canCheckout && <button onClick={() => navigate("/checkout?" + query({branch: selected?.id || counterBranch?.id || ""}))}>+ New sale</button>}
          <div className="staff"><button title={session.actor.name} className="secondary" onClick={() => { if (allowLeave()) { dirty.current = false; signOut(); } }}>Sign out</button></div>
        </div>
      </header>
      <main id="content" data-view={section}>
        <div className="page-heading"><h1 ref={heading} tabIndex={-1}>{exam ? route.searchParams.get("create")==="1" ? "New eye exam" : "Eye exams" : headings[section] ?? "View unavailable"}</h1><p className="eyebrow">{subtitles[section] ?? context + " · " + day}</p></div>
        {message && <p className="notice success" role="status">{message}</p>}
        {refreshed?.error && !localRoute ? <p role="alert" className="notice error">{refreshed.error}</p>
          : notInScope ? <p className="notice error" role="alert">This branch is outside your access.</p>
          : section === "/dashboard" && canManageCounter ? <Dashboard key={route.href} {...props} params={route.searchParams} />
          : section === "/report-records" && canManageCounter ? <ReportRecords key={route.href} {...props} params={route.searchParams} />
          : section === "/access" && manageAccess ? <AccessManagement {...props} />
          : section === "/staff-records" && owner ? <StaffRecords key={route.href} {...props} params={route.searchParams} />
          : section === "/analytics" && canManageCounter ? <ReportAnalytics key={route.href} {...props} params={route.searchParams} />
          : section === "/performance" && canManageCounter ? <ReportPerformance key={route.href} {...props} params={route.searchParams} />
          : section === "/owner-alerts" && owner ? <OwnerAlerts key={route.href} {...props} params={route.searchParams} />
          : section === "/branches" ? <Branches key={effectiveBranch} {...props} />
          : section === "/inventory" && canReadStock ? <Inventory key={route.href} {...props} params={route.searchParams} />
          : section === "/purchasing" && canReadLedger ? <Purchasing key={route.href} {...props} params={route.searchParams} />
          : section === "/transfers" && canReadLedger ? <Transfers key={route.href} {...props} params={route.searchParams} />
          : section === "/ledger" && canReadLedger ? <Ledger key={route.href} {...props} params={route.searchParams} />
          : section === "/patients" && canFindPatients ? <Patients key={route.href} {...props} params={route.searchParams} />
          : section === "/handoffs" && canFindPatients ? <Handoffs key={route.href} {...props} params={route.searchParams} />
          : section === "/appointments" && canSchedule ? <Appointments key={route.href} {...props} />
          : section === "/clinical-admin" && owner ? <ClinicalAdmin key={route.href} {...props} />
          : section === "/checkout" && canCheckout ? <Checkout key={route.href} {...props} sync={sync} handoffId={route.searchParams.get("handoff") ?? undefined} />
          : section === "/jobs" && canUseJobs ? <OpticalJobs key={effectiveBranch} {...props} params={route.searchParams} />
          : section === "/sales" && canReviewSales ? <CounterSales key={effectiveBranch} {...props} params={route.searchParams} />
          : section === "/shifts" && canReviewSales ? <CounterShifts key={route.href} {...props} sync={sync}
            focusedShift={route.searchParams.get("shift") ?? undefined} />
          : section === "/counter-settings" && canManageCounter ? <CounterSettingsView key={effectiveBranch} {...props} />
          : section === "/stock-counts" && canReadLedger ? <StockCounts key={route.href} {...props} sync={sync}
            reviewId={route.searchParams.get("count") || undefined} />
          : section === "/prices" && owner ? <PriceSettings key={effectiveBranch} {...props} />
          : section === "/sync" ? <SyncQueue {...props} sync={sync} shiftId={route.searchParams.get("shift") || undefined} />
          : <p className="notice error" role="alert">This view is unavailable for your account.</p>}
      </main>
      </div>
    </div>
    <nav className="phone-nav" aria-label="Phone navigation" onKeyDown={(event) => {
      if (event.key === "Escape") { setMore(false); document.getElementById("phone-more")?.focus(); }
    }}>
      <div className="phone-more" id="phone-links" hidden={!more}>
        {secondary.filter(([visible,path]) => visible && !priority.includes(path)).map(([,path,label]) => nav(path,label))}
      </div>
      <div className="phone-tabs">{phonePrimary.map(([,path,label]) => nav(path,label))}
        <button id="phone-more" className="secondary" aria-controls="phone-links" aria-expanded={more}
          onClick={() => setMore((open) => !open)}><Icon path="more" />More</button></div>
    </nav>
  </>;
}
