import { ActivityLog } from "./activity";
import { AccessManagement } from "./accounts";
import { Brand, Icon } from "./brand";
import { ConfirmDialog, confirmAction } from "./dialog";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, query, roleNames, stockRoles, useData, write, type Session } from "./api";
import { Branches } from "./branches";
import { Inventory, Ledger } from "./inventory";
import { Purchasing } from "./purchasing";
import { Transfers } from "./transfers";
import { ClinicalAdmin, Handoffs, Patients } from "./clinical";
import { Appointments } from "./clinical-appointments";
import { MyAttendance } from "./staff-time";
import { Recalls } from "./clinical-recalls";
import { Checkout } from "./checkout";
import { PriceSettings, StockCounts, SyncQueue } from "./operations";
import { useOfflineSync } from "./offline-sync";
import { OpticalJobs } from "./optical-jobs";
import { CounterSales, CounterSettingsView, CounterShifts } from "./counter-records";
import { Dashboard } from "./dashboard";
import { ReportRecords } from "./reporting";
import { StaffRecords } from "./staff-records";
import { ReportAnalytics } from "./report-analytics";
import { ReportPerformance } from "./report-performance";
import { Imports } from "./imports";
import { OwnerAlerts } from "./owner-alerts";

export type ViewProps = {
  token: string; session: Session; branchId: string; revision: number;
  refresh: (message: string) => void; setDirty: (dirty: boolean) => void; navigate: (url: string) => void;
  // Runs the action now, or after the person agrees to lose what they typed.
  discard: (action: () => void) => void;
  // Lets a screen replace the line above its title and place controls beside the title.
  setSubtitle: (text: string) => void; headingTools: HTMLElement | null;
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
    let requestKey: string | undefined;
    const creating = method === "POST";
    try {
      if (creating) {
        const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([path, data])));
        pendingKey = `optical.pending.${props.session.actor.id}.${Array.from(new Uint8Array(fingerprint), (byte) =>
          byte.toString(16).padStart(2, "0")).join("")}`;
        requestKey = sessionStorage.getItem(pendingKey) ?? crypto.randomUUID();
        sessionStorage.setItem(pendingKey, requestKey);
        if (keyed) data = { ...data, requestKey };
      }
      const result = await api<T>(path, props.token, write(method, data, requestKey));
      if (pendingKey) sessionStorage.removeItem(pendingKey);
      props.setDirty(false);
      props.refresh(typeof message === "function" ? message(result) : message);
      done?.(result);
    } catch (problem) {
      const rejected = problem instanceof ApiError && problem.status < 500 && problem.status !== 408;
      if (pendingKey && rejected) sessionStorage.removeItem(pendingKey);
      setUncertain(Boolean(pendingKey && !rejected));
      setError(creating && !rejected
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
  const [subtitle, setSubtitle] = useState({ section: "", text: "" });
  const [headingTools, setHeadingTools] = useState<HTMLElement | null>(null);
  const dirty = useRef(false);
  const current = useRef(location);
  const heading = useRef<HTMLHeadingElement>(null);
  const refreshed = useData<Session>("/session", token, revision);
  const session = refreshed?.data ?? seedSession;
  const sync = useOfflineSync(session.actor.id, token, () => setRevision((value) => value + 1));
  const url = new URL(location, window.location.origin);
  const owner = session.actor.owner;
  const auth = useData<{mode:string}>(owner && !session.demo ? "/auth/options" : null, "");
  const [visits, setVisits] = useState(0);
  const unseen = useData<{ count: number }>(owner ? "/reports/alerts/unseen" : null, token, revision + visits);
  const manageAccess = owner && auth?.data?.mode === "supabase";
  const clinicianBranch = session.branches.find((item) => item.active && item.roles.includes("optometrist"));
  const counterBranch = session.branches.find((item) => item.active && item.roles.includes("counter"));
  const landing = clinicianBranch ? `/patients?branch=${clinicianBranch.id}`
    : owner ? "/dashboard" : counterBranch ? `/checkout?branch=${counterBranch.id}` : "/branches";
  const route = url.pathname === "/" ? new URL(landing, window.location.origin) : url;
  const effectiveBranch = route.searchParams.get("branch") || "";
  const selected = session.branches.find((item) => item.id === effectiveBranch);
  const canReadStock = owner || (selected
    ? selected.roles.some((role) => stockRoles.includes(role))
    : session.branches.some((item) => item.roles.some((role) => stockRoles.includes(role))));
  const hasRole = (roles: string[]) => (selected ? [selected] : session.branches)
    .some((branch) => branch.roles.some((role) => roles.includes(role)));
  const canFindPatients = owner || hasRole(["optometrist", "counter"]);
  const canHandOff = hasRole(["optometrist", "counter"]);
  const canSchedule = hasRole(["optometrist", "counter"]);
  const canCheckout = hasRole(["counter"]);
  const canUseJobs = owner || hasRole(["counter", "optometrist"]);
  const canReviewSales = owner || canCheckout;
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

  function discard(action: () => void) {
    if (!dirty.current) { action(); return; }
    void confirmAction({ title: "Discard unsaved changes?", detail: "What you typed on this screen has not been saved.",
      action: "Discard changes", cancel: "Keep editing" }).then((agreed) => { if (agreed) { dirty.current = false; action(); } });
  }
  function setRoute(next: string) {
    current.current = next;
    dirty.current = false;
    setMessage("");
    setMore(false);
    setLocation(next);
    setVisits((value) => value + 1);
  }
  function navigate(next: string) {
    if (next === current.current) return;
    discard(() => { window.history.pushState({}, "", next); setRoute(next); });
  }

  useEffect(() => {
    function onPop() {
      const next = window.location.pathname + window.location.search;
      if (!dirty.current) { setRoute(next); return; }
      // Stay on the form until the person decides.
      window.history.pushState({}, "", current.current);
      navigate(next);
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
    token, session, branchId: effectiveBranch, revision, navigate, discard, headingTools,
    setSubtitle(text) { setSubtitle({ section, text }); },
    setDirty(value) { dirty.current = value; },
    refresh(notice) { setMessage(notice); setRevision((value) => value + 1); },
  };
  const scope = query({ branch: selected?.id || "" });
  const headings: Record<string, string> = {
    "/dashboard": "Dashboard", "/report-records": "Report records",
    "/staff-records": "Staff records", "/my-attendance": "My attendance", "/access":"Access management",
    "/analytics": "Analytics", "/performance": "Targets and commissions", "/owner-alerts": "Owner alerts", "/activity": "Activity log", "/imports": "Import records",
    "/branches": "Branches", "/inventory": "Inventory", "/ledger": "Stock ledger",
    "/purchasing": "Purchasing", "/transfers": "Stock transfers",
    "/patients": "Patient records", "/handoffs": "Prescription handoffs", "/appointments": "Appointments", "/reminders": "Exam reminders", "/clinical-admin": "Clinical settings",
    "/checkout": "New sale", "/stock-counts": "Physical stock counts", "/sync": "Sync queue", "/prices": "Checkout prices",
    "/jobs": "Job orders", "/sales": "Sales and balances", "/shifts": "Close shift", "/counter-settings": "Counter setup",
  };
  const localRoute = section === "/checkout" || section === "/stock-counts" || section === "/sync";
  const waiting = sync.entries.filter((entry) => entry.status === "pending" || entry.status === "staged").length;
  const failed = sync.entries.filter((entry) => entry.status === "review").length;
  const secondary = [
    [owner,"/dashboard","Dashboard"],
    [owner,"/staff-records","Staff records"], [manageAccess,"/access","Access management"],
    [owner,"/analytics","Analytics"], [owner,"/performance","Targets and commissions"], [owner,"/owner-alerts","Owner alerts"], [owner,"/activity","Activity log"], [owner || canFindPatients,"/imports","Import records"],
    [true,"/branches","Branches"], [canReadStock,"/inventory","Inventory"], [canReadStock,"/purchasing","Purchasing"],
    [canReadStock,"/transfers","Transfers"], [canReadStock,"/ledger","Stock ledger"], [canFindPatients,"/patients","Patients"],
    [owner || hasRole(["optometrist"]),"/eye-exams","Eye exams"], [canHandOff,"/handoffs","Prescription handoffs"], [canSchedule,"/appointments","Appointments"],
    [hasRole(["optometrist"]),"/reminders","Exam reminders"],
    [owner,"/clinical-admin","Clinical settings"], [canCheckout,"/checkout","Sales"],
    [canUseJobs,"/jobs","Job orders"], [canReviewSales,"/sales","Sales and balances"],
    [canReviewSales,"/shifts","Close shift"], [owner,"/counter-settings","Counter setup"],
    [canReadStock,"/stock-counts","Stock counts"], [owner,"/prices","Checkout prices"], [true,"/my-attendance","My attendance"], [true,"/sync","Sync queue"],
  ] as const;
  const order = ["/dashboard","/analytics","/inventory","/transfers","/patients","/eye-exams","/jobs"];
  // The counter starts from the sale; the owner starts from the numbers.
  order.splice(owner ? order.length : 0, 0, "/checkout");
  order.push("/shifts");
  const primary = order.flatMap((key) => secondary.filter(([visible,path]) => visible && path === key));
  const extra = secondary.filter(([visible,path]) => visible && !order.includes(path));
  const priority = owner ? ["/dashboard", canCheckout ? "/checkout" : "/shifts", "/jobs"] : [canCheckout ? "/checkout" : canHandOff ? "/patients" : "/dashboard",
    canCheckout ? "/jobs" : "/appointments", "/sync"];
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
        <div className="who">{session.actor.name}</div>
      </aside>
      <div className="workspace-body">
      <header className="shell-header">
        <div className="mobile-mark"><Brand /></div>
        <div className="header-actions">
          {session.demo && <span className="brand demo-tag">Demo data</span>}
          <div className="sync-indicator" data-online={sync.connection === "online"} role="status">
        {sync.connection === "online" ? "Online" : sync.connection === "sign-in" ? "Sign in to sync" : sync.connection === "checking" ? "Checking connection" : "Offline"}
        {waiting > 0 && ` · ${waiting} waiting`}{failed > 0 && <> · <button className="link" onClick={() => navigate("/sync")}>{failed} need{failed === 1 ? "s" : ""} review</button></>}
      </div>
          <span className="role-tag">{owner ? "Owner" : labels.join(", ") || "Staff"}</span>
          <select aria-label="Active branch" value={selected?.id || ""} onChange={(event) => {
          const reporting = ["/dashboard", "/analytics", "/report-records", "/performance", "/owner-alerts", "/imports"].includes(section);
          const filters = new URLSearchParams(reporting ? route.search : "");
          for (const key of ["branch", "compare", "page", "record", "positionBranch"]) filters.delete(key);
          if (event.target.value) filters.set("branch", event.target.value);
          const next = filters.toString();
          navigate(section + (next ? "?" + next : ""));
        }}>
          <option value="">All permitted branches</option>
          {session.branches.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (archived)"}</option>)}
        </select>
          {owner && <button className="bell" aria-label={unseen?.data?.count ? `Open owner alerts, ${unseen.data.count} new` : "Open owner alerts"} onClick={() => navigate("/owner-alerts?" + scope)}><Icon path="/owner-alerts" />{Boolean(unseen?.data?.count) && <span className="bell-count">{unseen!.data!.count > 99 ? "99+" : unseen!.data!.count}</span>}</button>}
          {canCheckout && <button onClick={() => navigate("/checkout?" + query({branch: selected?.id || counterBranch?.id || ""}))}>+ New sale</button>}
          <div className="staff"><button title={session.actor.name} className="secondary" onClick={() => discard(signOut)}>Sign out</button></div>
        </div>
      </header>
      <main id="content" data-view={section}>
        <div className="page-heading"><h1 ref={heading} tabIndex={-1}>{exam ? route.searchParams.get("create")==="1" ? "New eye exam" : "Eye exams" : headings[section] ?? "View unavailable"}</h1><p className="eyebrow">{(!exam && subtitle.section === section && subtitle.text) || (subtitles[section] ?? context + " · " + day)}</p><div className="heading-tools" ref={setHeadingTools} /></div>
        {message && <p className="notice success" role="status">{message}</p>}
        {refreshed?.error && !localRoute ? <p role="alert" className="notice error">{refreshed.error}</p>
          : notInScope ? <p className="notice error" role="alert">This branch is outside your access.</p>
          : section === "/dashboard" && owner ? <Dashboard key={route.href} {...props} params={route.searchParams} />
          : section === "/report-records" && owner ? <ReportRecords key={route.href} {...props} params={route.searchParams} />
          : section === "/access" && manageAccess ? <AccessManagement {...props} />
          : section === "/staff-records" && owner ? <StaffRecords key={route.href} {...props} params={route.searchParams} />
          : section === "/analytics" && owner ? <ReportAnalytics key={route.href} {...props} params={route.searchParams} />
          : section === "/performance" && owner ? <ReportPerformance key={route.href} {...props} params={route.searchParams} />
          : section === "/activity" && owner ? <ActivityLog {...props} params={route.searchParams} />
          : section === "/owner-alerts" && owner ? <OwnerAlerts key={route.href} {...props} params={route.searchParams} />
          : section === "/branches" ? <Branches key={effectiveBranch} {...props} />
          : section === "/inventory" && canReadStock ? <Inventory key={route.href} {...props} params={route.searchParams} />
          : section === "/purchasing" && canReadStock ? <Purchasing key={route.href} {...props} params={route.searchParams} />
          : section === "/transfers" && canReadStock ? <Transfers key={route.href} {...props} params={route.searchParams} />
          : section === "/ledger" && canReadStock ? <Ledger key={route.href} {...props} params={route.searchParams} />
          : section === "/patients" && canFindPatients ? <Patients {...props} params={route.searchParams} />
          : section === "/handoffs" && canHandOff ? <Handoffs key={route.href} {...props} params={route.searchParams} />
          : section === "/imports" && (owner || canFindPatients) ? <Imports key={section + effectiveBranch + route.searchParams.get("kind")} {...props} params={route.searchParams} />
          : section === "/my-attendance" ? <MyAttendance key={route.href} {...props} />
          : section === "/reminders" && hasRole(["optometrist"]) ? <Recalls key={route.href} {...props} />
          : section === "/appointments" && canSchedule ? <Appointments key={route.href} {...props} />
          : section === "/clinical-admin" && owner ? <ClinicalAdmin key={route.href} {...props} />
          : section === "/checkout" && canCheckout ? <Checkout key={route.href} {...props} sync={sync} handoffId={route.searchParams.get("handoff") ?? undefined}
            patientId={route.searchParams.get("patient") ?? undefined} />
          : section === "/jobs" && canUseJobs ? <OpticalJobs key={effectiveBranch} {...props} params={route.searchParams} />
          : section === "/sales" && canReviewSales ? <CounterSales key={effectiveBranch} {...props} params={route.searchParams} />
          : section === "/shifts" && canReviewSales ? <CounterShifts key={route.href} {...props} sync={sync}
            focusedShift={route.searchParams.get("shift") ?? undefined} />
          : section === "/counter-settings" && owner ? <CounterSettingsView key={effectiveBranch} {...props} />
          : section === "/stock-counts" && canReadStock ? <StockCounts key={route.href} {...props} sync={sync}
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
    <ConfirmDialog />
  </>;
}
