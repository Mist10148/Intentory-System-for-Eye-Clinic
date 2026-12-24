import { useEffect, useState } from "react";
import { stockRoles, useData } from "./api";
import { RequestMessage, type ViewProps } from "./workspace";

export type ReportContext = {
  branches: { id: string; name: string }[];
  from: string;
  to: string;
  today: string;
  asOf: string;
};
type RecordData = ReportContext & { page: number; totalRows: number; rows: ReportRow[] };
type ReportRow = Record<string, string | number | boolean | null> & { id: string; branchId: string; recordId: string };
const money = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
export const pesos = (value: number) => money.format(value / 100);
export const manilaTime = (value: string) => new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short",
}).format(new Date(value));
export const kindLabels: Record<string, string> = {
  sales: "Sales", collections: "Collections", balances: "Balances", jobs: "Jobs",
  stock: "Stock", purchasing: "Purchasing", transfers: "Transfers", shifts: "Closed shifts",
  original: "Original sale", sale: "Sale correction", job: "Job correction", reserved: "Reserved",
  at_lab: "At lab", ready: "Ready", collected: "Collected", cancelled: "Cancelled",
  in_transit: "In transit", draft: "Draft", cash: "Cash", card: "Card", ewallet: "E-wallet",
  company: "Company", hmo: "HMO",
};

export const quantity = new Intl.NumberFormat("en-PH");
export const wholePesos = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });
export const thousands = (centavos: number) => Math.abs(centavos) < 100_000 ? quantity.format(Math.round(centavos / 100))
  : quantity.format(Math.round(centavos / 10_000) / 10) + "k";
export const change = (now: number, before: number) => `${now >= before ? "Up" : "Down"} ${Math.round(Math.abs(now / before - 1) * 100)}%`;

export function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 700px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

// Round gridlines that cover every value, about three steps apart.
export function gridFor(values: number[]) {
  const low = Math.min(...values), high = Math.max(...values);
  const rough = Math.max(high - low, Math.abs(high) / 4, 10_000) / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((part) => part * size).find((part) => part >= rough)!;
  const first = Math.floor(low / step) * step;
  const count = Math.max(1, Math.ceil(high / step) - first / step);
  return Array.from({ length: count + 1 }, (_, index) => first + index * step);
}

export function reportFilters(branchId: string, params: URLSearchParams, fallback: string) {
  const filters = new URLSearchParams();
  for (const id of branchId ? [branchId] : params.getAll("compare")) filters.append("branches", id);
  filters.set("period", params.get("period") ?? fallback);
  for (const field of ["from", "to"]) {
    const value = params.get(field);
    if (value) filters.set(field, value);
  }
  return filters;
}

export function ReportContextLine({ report }: { report: ReportContext }) {
  return <p className="report-context">{report.branches.map((branch) => branch.name).join(", ") || "No branches"}
    {" · "}{report.from} to {report.to} · Read {manilaTime(report.asOf)} Manila time</p>;
}

export function ReportTable({ title, headings, rows }: {
  title: string; headings: string[]; rows: React.ReactNode[][];
}) {
  return <div className="report-table" role="region" aria-label={title} tabIndex={0}>
    <table><caption>{title}</caption><thead><tr>{headings.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
        column === 0 ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p>No matching records.</p>}
  </div>;
}

export function ReportLink({ to, navigate, children }: { to: string; navigate: ViewProps["navigate"]; children: React.ReactNode }) {
  return <a href={to} onClick={(event) => {
    if (!event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey) { event.preventDefault(); navigate(to); }
  }}>{children}</a>;
}

export function PageButtons({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  if (total <= pageSize) return null;
  return <nav className="pager" aria-label="Pages">
    <span>Showing {Math.min(total, (page - 1) * pageSize + 1)}–{Math.min(total, page * pageSize)} of {total.toLocaleString("en-PH")}</span>
    <button className="link" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous page</button>
    <button className="link" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>Next page</button>
  </nav>;
}

export function Pager({ page, pageSize = 25, total, href, navigate }: {
  page: number; pageSize?: number; total: number; href: (page: number) => string; navigate: ViewProps["navigate"];
}) {
  if (!total) return null;
  return <nav className="pager" aria-label="Pages">
    <span>Showing {Math.min(total, (page - 1) * pageSize + 1)}–{Math.min(total, page * pageSize)} of {total.toLocaleString("en-PH")}</span>
    {page > 1 && <ReportLink to={href(page - 1)} navigate={navigate}>Previous page</ReportLink>}
    {page * pageSize < total && <ReportLink to={href(page + 1)} navigate={navigate}>Next page</ReportLink>}
  </nav>;
}

export function Trend({ title, values, summary }: { title: string; values: number[]; summary: string }) {
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const y = (value: number) => 94 - 84 * (value - min) / (max - min);
  const x = (index: number) => 8 + 304 * index / Math.max(1, values.length - 1);
  return <figure className="report-trend">
    <figcaption>{title}. {summary}</figcaption>
    <svg viewBox="0 0 320 106" aria-hidden="true" focusable="false">
      <line x1="8" x2="312" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".4" />
      <polyline points={values.map((value, index) => `${x(index)},${y(value)}`).join(" ")}
        stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
      {values.length === 1 && <circle cx={x(0)} cy={y(values[0]!)} r="3" fill="currentColor" />}
    </svg>
  </figure>;
}

export function ReportRecords({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const kind = params.get("kind") ?? "sales";
  const positionBranch = kind === "stock" && params.has("record") ? params.get("positionBranch") : null;
  const filters = reportFilters(positionBranch || props.branchId, params, "14d");
  for (const key of ["page", "exception", "record", "status"]) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const result = useData<RecordData>("/reports/records/" + encodeURIComponent(kind) + "?" + filters, props.token, props.revision);
  const report = result?.data;
  const back = new URLSearchParams(params);
  if (back.get("dashboardPreset") === "true") {
    back.delete("from");
    back.delete("to");
  }
  for (const key of ["kind", "page", "exception", "record", "status", "positionBranch", "dashboardPreset"]) back.delete(key);
  function page(number: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(number));
    return "/report-records?" + next;
  }
  return <>
    <ReportLink to={"/dashboard?" + back} navigate={props.navigate}>Back to dashboard</ReportLink>
    <RequestMessage error={result?.error} loading={!result} />
    {report && <section className="panel">
      <h2>{kindLabels[kind]}{params.get("exception") === "true" ? " needing attention" : ""}
        {params.has("status") ? " · " + (kindLabels[params.get("status")!] ?? "Open") : ""}</h2>
      <ReportContextLine report={report} />
      <ReportTable title={kindLabels[kind] ?? "Records"} headings={["Reference", "Branch", "Status or item", "Date", "Value"]}
        rows={report.rows.map((row) => {
          const value = typeof row.amount === "number" ? pesos(row.amount) :
            typeof row.units === "number" ? `${row.units} units${typeof row.available === "number" ? ` · ${row.available} available` : ""}` :
            typeof row.age === "number" ? `${row.age} days${typeof row.labAge === "number" ? ` · ${row.labAge} at lab` : ""}` : "";
          const scope = new URLSearchParams({ branch: row.branchId });
          const reference = String(row.reference ?? row.recordId.slice(0, 8));
          const roles = props.session.branches.find((branch) => branch.id === row.branchId)?.roles ?? [];
          const stock = props.session.actor.owner || roles.some((role) => stockRoles.includes(role));
          const procurement = props.session.actor.owner || roles.includes("counter");
          const destination = ["sales", "collections", "balances"].includes(kind) ? "/sales"
            : kind === "jobs" ? "/jobs" : kind === "shifts" ? "/shifts" : stock && kind === "stock" ? "/inventory"
            : procurement && kind === "purchasing" ? "/purchasing"
            : procurement && kind === "transfers" ? "/transfers" : "";
          if (destination) scope.set(({ "/sales": "sale", "/jobs": "job", "/shifts": "shift", "/inventory": "item", "/purchasing": "order", "/transfers": "transfer" })[destination]!, row.recordId);
          return [destination ? <ReportLink to={destination + "?" + scope} navigate={props.navigate}>{reference}</ReportLink> : reference,
            report.branches.find((branch) => branch.id === row.branchId)?.name, String(row.name ?? kindLabels[String(row.kind)] ?? ""),
            row.day, value];
        })} />
      <Pager page={report.page} total={report.totalRows} href={page} navigate={props.navigate} />
    </section>}
  </>;
}
