import { stockRoles, useData } from "./api";
import { shortDate } from "./clinical-patients";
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
export const manilaTime = (value: string) => {
  const date = new Date(value);
  return `${date.toLocaleDateString("en-GB", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric" })}, ${
    date.toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}`;
};
export const kindLabels: Record<string, string> = {
  sales: "Sales", collections: "Collections", balances: "Balances", jobs: "Jobs",
  stock: "Stock", purchasing: "Purchase orders", transfers: "Transfers", shifts: "Closed shifts",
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
    {". "}{shortDate(report.from)} to {shortDate(report.to)}. Read {manilaTime(report.asOf)}, Manila time.</p>;
}

// On phones a folding table shows each row as a small list with its own labels.
export function ReportTable({ title, headings, rows, fold = false, empty = "Nothing matches. Try another date or filter." }: {
  title: string; headings: string[]; rows: React.ReactNode[][]; fold?: boolean; empty?: string;
}) {
  return <div className={fold ? "report-table folds" : "report-table"} role="region" aria-label={title} tabIndex={0}>
    <table><caption>{title}</caption><thead><tr>{headings.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
        column === 0 ? <th key={column} scope="row">{cell}</th> : <td key={column} data-label={headings[column]}>{fold ? <div>{cell}</div> : cell}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p className="empty">{empty}</p>}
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

export function ReportRecords({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const kind = params.get("kind") ?? "sales";
  const filters = reportFilters(params.get("positionBranch") || props.branchId, params, "14d");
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
  for (const key of ["kind", "page", "exception", "record", "status", "dashboardPreset", "positionBranch"]) back.delete(key);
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
        {params.has("status") ? ": " + (kindLabels[params.get("status")!] ?? "Open") : ""}</h2>
      <ReportContextLine report={report} />
      <ReportTable title={kindLabels[kind] ?? "Records"} headings={["Reference", "Branch", "Status or item", "Date", "Value"]}
        rows={report.rows.map((row) => {
          const value = typeof row.amount === "number" ? pesos(row.amount) :
            typeof row.units === "number" ? `${row.units} units${typeof row.available === "number" ? `, ${row.available} available` : ""}` :
            typeof row.age === "number" ? `${row.age} days${typeof row.labAge === "number" ? `, ${row.labAge} at lab` : ""}` : "";
          const scope = new URLSearchParams({ branch: row.branchId });
          const reference = String(row.reference ?? row.recordId.slice(0, 8));
          const roles = props.session.branches.find((branch) => branch.id === row.branchId)?.roles ?? [];
          const stock = props.session.actor.owner || roles.some((role) => stockRoles.includes(role));
          const procurement = props.session.actor.owner || roles.includes("counter");
          const destination = ["sales", "collections", "balances"].includes(kind) ? "/sales"
            : kind === "jobs" ? "/jobs" : kind === "shifts" ? "/shifts" : stock && kind === "stock" ? "/inventory"
            : procurement && kind === "purchasing" ? "/purchasing" : procurement && kind === "transfers" ? "/transfers" : "";
          if (destination) scope.set(({ "/sales": "sale", "/jobs": "job", "/shifts": "shift", "/inventory": "item", "/purchasing": "order", "/transfers": "transfer" })[destination]!, row.recordId);
          return [destination ? <ReportLink to={destination + "?" + scope} navigate={props.navigate}>{reference}</ReportLink> : reference,
            report.branches.find((branch) => branch.id === row.branchId)?.name, String(row.name ?? kindLabels[String(row.kind)] ?? ""),
            typeof row.day === "string" ? shortDate(row.day) : "", value];
        })} />
      <Pager page={report.page} total={report.totalRows} href={page} navigate={props.navigate} />
    </section>}
  </>;
}
