import { useState } from "react";
import { download, useData } from "./api";
import { manilaTime, pesos, ReportContextLine, reportFilters, ReportTable, Trend, type ReportContext } from "./reporting";
import { RequestMessage, type ViewProps } from "./workspace";

type Table = { title: string; headings: string[]; money: number[]; rows: (string | number | null)[][] };
type Analytics = ReportContext & { branchSales: {id:string;day:string;net:number}[]; definitions: string[]; tables: Table[]; snapshotId: string; expiresAt: string };
const choices = [["7d", "7 days"], ["30d", "30 days"], ["12m", "12 months"]];

const colors = ["#25468c","#0c8177","#d57833","#7754be","#b23659"];
function BranchChart({report,series}:{report:Analytics;series:Table}) {
  const [hidden,setHidden] = useState<string[]>([]);
  const sales = new Map(report.branchSales.map(row => [row.id+row.day,row.net]));
  const lines = report.branches.map((branch,index) => ({
    ...branch,color:colors[index%colors.length],values:series.rows.map(row => sales.get(branch.id+row[0]) ?? 0),
  }));
  const active = lines.filter(line => !hidden.includes(line.id));
  const values = active.flatMap(line => line.values);
  const min = Math.min(0,...values), max = Math.max(100,...values);
  const x = (i:number) => 96 + 748*i/Math.max(1, series.rows.length-1);
  const y = (value:number) => 200-178*(value-min)/(max-min);
  return <section className="panel branch-chart">
    <div className="record-header"><h2>Revenue by branch over time</h2>
      <div className="cats">{lines.map(line => <button className="secondary" key={line.id}
        aria-pressed={!hidden.includes(line.id)} disabled={active.length===1 && active[0].id===line.id}
        onClick={() => setHidden(hidden.includes(line.id) ? hidden.filter(id => id !== line.id) : [...hidden,line.id])}>
        <i style={{background:line.color}}/>{line.name}</button>)}</div>
    </div>
    <div className="branch-table"><svg viewBox="0 0 900 240" aria-hidden="true">
      {[0,1,2,3,4].map(i => {
        const value = min+(max-min)*i/4;
        return <g key={i}><line x1="96" x2="844" y1={y(value)} y2={y(value)} stroke="#e3e8f0"/>
          <text x="88" y={y(value)+4} textAnchor="end">{pesos(Math.round(value))}</text></g>;
      })}
      {series.rows.map((row,i) => i%Math.ceil(series.rows.length/7)===0 &&
        <text key={i} x={x(i)} y="228" textAnchor="middle">{row[0]}</text>)}
      {active.map(line => <g key={line.id} stroke={line.color} strokeWidth="3" fill="none">
        <polyline points={line.values.map((n,i) => x(i)+","+y(n)).join(" ")} strokeLinejoin="round"/>
        <circle cx={x(line.values.length-1)} cy={y(line.values.at(-1)!)} r="5" fill="white"/>
      </g>)}
    </svg></div>
    <details><summary>View branch values</summary><ReportTable title="Branch net sales" headings={["Date",...active.map(line => line.name)]}
      rows={series.rows.map((row,i) => [String(row[0]),...active.map(line => pesos(line.values[i]))])}/></details>
  </section>;
}

function Breakdowns({report}:{report:Analytics}) {
  const charts = [
    ["Branch comparison","Branch performance",0,1],
    ["Category performance","Revenue by category",0,2],
    ["Product performance","Top products",1,4],
    ["Payment mix","Payment methods",0,1],
  ] as const;
  return <div className="breakdowns">{charts.map(([source,title,label,column])=>{
    const rows = [...(report.tables.find(table=>table.title===source)?.rows ?? [])]
      .sort((a,b)=>Number(b[column])-Number(a[column])).slice(0,5);
    const max = Math.max(1,...rows.map(row=>Math.abs(Number(row[column]))));
    return <section className="panel" key={source}><h2>{title}</h2>
      {!rows.length && <p className="muted">No activity this period.</p>}
      {rows.map((row,i)=><div className="bar-row" key={i}>
        <span>{row[label]}{source==="Product performance" && " · "+row[0]}</span>
        <b>{pesos(Number(row[column]))}</b>
        <div><i style={{width:100*Math.abs(Number(row[column]))/max+"%",background:Number(row[column])<0?"#af3232":colors[i]}}/></div>
      </div>)}
    </section>;
  })}</div>;
}

export function ReportAnalytics({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const filters = reportFilters(props.branchId, params, "7d");
  const result = useData<Analytics>("/reports/analytics?" + filters, props.token, props.revision);
  const report = result?.data;
  const permitted = props.session.branches.filter((branch) => props.session.actor.owner || branch.roles.includes("manager"));
  const selected = params.getAll("compare");
  const series = report?.tables.find((table) => table.title === "Sales and collections by period");
  const sum = (column: number) => report?.tables.find((t) => t.title === "Branch comparison")?.rows
    .reduce((total, row) => total + Number(row[column] ?? 0), 0) ?? 0;
  function setPeriod(period: string) {
    const next = new URLSearchParams(params);
    next.set("period", period);
    next.delete("from");
    next.delete("to");
    props.navigate("/analytics?" + next);
  }
  async function save(format: "pdf" | "xlsx") {
    if (!report || busy) return;
    setError("");
    setBusy(true);
    try {
      await download(`/reports/exports/${report.snapshotId}/${format}`, props.token,
        `optical-analytics-${report.from}-${report.to}.${format}`);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="report-filters" role="group" aria-label="Reporting period">{choices.map(([period, label]) =>
      <button key={period} type="button" className={filters.get("period") === period ? "" : "secondary"}
        aria-pressed={filters.get("period") === period} onClick={() => setPeriod(period!)}>{label}</button>)}
      {report && <button className="secondary export-report" onClick={()=>document.getElementById("export-pdf")?.focus()}>Export report</button>}
    </div>
    {report && <div className="kpis">
      <div className="panel kpi"><span>Net sales</span><strong>{pesos(sum(1))}</strong></div>
      <div className="panel kpi"><span>Sales</span><strong>{sum(2)}</strong></div>
      <div className="panel kpi"><span>Average sale</span><strong>{sum(2) ? pesos(Math.round(sum(1)/sum(2))) : "—"}</strong></div>
      <div className="panel kpi"><span>Eye exams</span><strong>{sum(5)}</strong></div>
    </div>}
    {report && series && <BranchChart report={report} series={series} />}
    {report && <Breakdowns report={report} />}
    {!props.branchId && <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const options = new FormData(event.currentTarget).getAll("compare").map(String);
      if (!options.length) { setError("Select at least one branch."); return; }
      const next = new URLSearchParams(params);
      next.delete("compare");
      options.forEach((id) => next.append("compare", id));
      props.navigate("/analytics?" + next);
    }}>
      <fieldset className="report-filters"><legend>Branches to compare</legend>
        {permitted.map((branch) => <label key={branch.id} className="check">
          <input type="checkbox" name="compare" value={branch.id} defaultChecked={!selected.length || selected.includes(branch.id)} />
          {branch.name}</label>)}
        <button>Apply branches</button>
      </fieldset>
    </form>}
    <RequestMessage error={error || result?.error} loading={!result} />
    {report && <>
      <ReportContextLine report={report} />
      <div className="report-filters">
        <button id="export-pdf" className="secondary" disabled={busy} onClick={() => void save("pdf")}>Export PDF</button>
        <button className="secondary" disabled={busy} onClick={() => void save("xlsx")}>Export Excel</button>
        <button className="secondary" onClick={() => props.refresh("Analytics refreshed.")}>Refresh</button>
      </div>
      <p>Export available until {manilaTime(report.expiresAt)} Manila time.</p>
      <details className="panel"><summary>Metric definitions</summary><ul>{report.definitions.map((definition) =>
        <li key={definition}>{definition}</li>)}</ul></details>
      {series && <div className="report-panels">
        <section className="panel"><h2>Net sales trend</h2><Trend title="Net sales by posting period"
          summary={`${pesos(series.rows.reduce((sum, row) => sum + Number(row[1]), 0))} over this period`}
          values={series.rows.map((row) => Number(row[1]))} /></section>
        <section className="panel"><h2>Collections trend</h2><Trend title="Net collections by payment period"
          summary={`${pesos(series.rows.reduce((sum, row) => sum + Number(row[2]), 0))} over this period`}
          values={series.rows.map((row) => Number(row[2]))} /></section>
      </div>}
      <div className="report-panels">{report.tables.map((table) => <section key={table.title} className="panel">
        <ReportTable title={table.title} headings={table.headings} rows={table.rows.map((row) => row.map((value, column) =>
          value === null ? "—" : typeof value === "number" && table.money.includes(column) ? pesos(value) : value))} />
      </section>)}</div>
    </>}
  </>;
}
