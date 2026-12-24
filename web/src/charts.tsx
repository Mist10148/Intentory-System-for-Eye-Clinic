import { useLayoutEffect, useRef, useState } from "react";
import { change, gridFor, pesos, ReportLink, thousands } from "./reporting";
import type { ViewProps } from "./workspace";

// Every chart in the app is drawn here. Amounts arrive in centavos and dates are Manila dates.
// Each branch keeps one color on every screen, by its place in the signed-in person's branch list.
export const branchColor = (branches: { id: string }[], id: string) =>
  `var(--b${Math.max(0, branches.findIndex((branch) => branch.id === id)) % 8 + 1})`;
const tenderSlots = ["cash", "card", "ewallet", "company", "hmo"];
export const tenderColor = (kind: string) => `var(--p${tenderSlots.indexOf(kind) + 1 || 5})`;

export type Moment = { key: string; label: string; short: string };
export type Line = { name: string; values: number[]; labels?: string[]; tone?: "before" | "second" };

// Charts are drawn at their real width, so chart text keeps one size on every screen.
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => { if (box.clientWidth) setWidth(box.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function frame(count: number, values: number[], width: number, height: number, left: number, top: number) {
  const grid = gridFor([0, ...values]);
  const right = width - 8, base = height - 26, low = grid[0]!, high = grid.at(-1)!;
  const x = (index: number) => count < 2 ? (left + right) / 2 : left + 8 + (right - left - 8) * index / (count - 1);
  const y = (value: number) => base - (base - top) * (value - low) / (high - low);
  const nearest = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const place = ((event.clientX - box.left) / box.width * width - left - 8) / (right - left - 8);
    return Math.min(count - 1, Math.max(0, Math.round(place * (count - 1))));
  };
  return { grid, left, right, base, x, y, nearest };
}
// A mouse reads the day under it and lets go on leaving. A tap keeps the day until the next one.
const picking = (plot: ReturnType<typeof frame>, pick: (index?: number) => void) => ({
  onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => { if (event.pointerType === "mouse") pick(plot.nearest(event)); },
  onPointerLeave: (event: React.PointerEvent<SVGSVGElement>) => { if (event.pointerType === "mouse") pick(undefined); },
  onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => pick(plot.nearest(event)),
});
const path = (values: number[], { x, y }: Pick<ReturnType<typeof frame>, "x" | "y">, from = 0) =>
  "M" + values.map((value, index) => `${x(index + from).toFixed(1)} ${y(value).toFixed(1)}`).join("L");

function Axis({ plot, moments, width, height, every }: {
  plot: ReturnType<typeof frame>; moments: Moment[]; width: number; height: number; every: number;
}) {
  return <>
    {plot.grid.map((value) => <g key={value}>
      <line x1={plot.left} x2={width} y1={plot.y(value)} y2={plot.y(value)} className={value === 0 ? "plot-base" : "plot-grid"} />
      <text x={plot.left - 8} y={plot.y(value) + 4} textAnchor="end">{thousands(value)}</text></g>)}
    {moments.map((moment, index) => (moments.length - 1 - index) % every === 0 &&
      <text key={moment.key} x={plot.x(index)} y={height - 6}
        textAnchor={moments.length > 1 && index === moments.length - 1 ? "end" : "middle"}>{moment.short}</text>)}
  </>;
}

// A line over time. The line above the plot always spells out the chosen day, so color and hover are never the only way to read it.
export function LineChart({ moments, lines, title, inspect, unfinished, height = 230 }: {
  moments: Moment[]; lines: Line[]; title: string; inspect: string; unfinished?: string; height?: number;
}) {
  const [picked, setPicked] = useState<number>();
  const [box, width] = useWidth(600);
  const last = moments.length - 1;
  const index = Math.min(picked ?? last, last);
  const moment = moments[index];
  const main = lines[0]!;
  const plot = frame(moments.length, lines.flatMap((line) => line.values), width, height, 46, 12);
  const every = Math.max(1, Math.ceil(moments.length * 66 / (width - 46)));
  if (!moment) return null;
  const today = Boolean(unfinished) && index === last;
  const reading = [moment.label + (today ? ", " + unfinished : ""),
    ...lines.map((line) => `${line.labels?.[index] ? line.name + " " + line.labels[index] : line.name} ${pesos(line.values[index] ?? 0)}`)];
  // The last stretch is dashed while the day is still open.
  const closed = unfinished && last > 0 ? main.values.slice(0, -1) : main.values;
  return <figure className="chart">
    <div className="readout">
      <time dateTime={moment.key}>{moment.label}{today && <small>{unfinished}</small>}</time>
      {lines.map((line) => <span key={line.name}><i className="line-key" data-tone={line.tone} />
        {line.labels?.[index] ? `${line.name}, ${line.labels[index]}` : line.name} <b>{pesos(line.values[index] ?? 0)}</b></span>)}
    </div>
    <div className="plot" ref={box}>
      <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={title}
        {...picking(plot, setPicked)}>
        <Axis plot={plot} moments={moments} width={width} height={height} every={every} />
        <g className="plot-marks">
          {last > 0 && <path className="plot-wash" d={`${path(main.values, plot)}L${plot.x(last)} ${plot.y(0)}L${plot.x(0)} ${plot.y(0)}Z`} />}
          {lines.slice(1).map((line) => line.values.length > 1 && <path key={line.name} className="plot-line" data-tone={line.tone} d={path(line.values, plot)} />)}
          {closed.length > 1 && <path className="plot-line" d={path(closed, plot)} />}
          {unfinished && last > 0 && <path className="plot-line open" d={path(main.values.slice(-2), plot, last - 1)} />}
        </g>
        <line className="plot-lead" x1={plot.x(index)} x2={plot.x(index)} y1={6} y2={plot.base} />
        {[...lines].reverse().map((line) => <circle key={line.name} className="plot-point" data-tone={line.tone}
          cx={plot.x(index)} cy={plot.y(line.values[index] ?? 0)} r="5" />)}
      </svg>
      {last > 0 && <input type="range" className="plot-keys" aria-label={inspect} min={0} max={last} value={index}
        aria-valuetext={reading.join("; ")} onChange={(event) => setPicked(event.currentTarget.valueAsNumber)} />}
    </div>
  </figure>;
}

// One small chart for each branch on a shared scale. The other branches stay behind it in gray.
export function BranchCharts({ branches, moments, whole, title }: {
  branches: { id: string; name: string; color: string; values: number[]; total: number }[];
  moments: Moment[]; whole: string; title: string;
}) {
  const [chosen, setPicked] = useState<number>();
  const [box, width] = useWidth(900);
  const last = moments.length - 1;
  const picked = chosen !== undefined && chosen <= last ? chosen : undefined;
  const columns = width > 860 ? Math.min(4, branches.length) : width > 430 ? Math.min(2, branches.length) : 1;
  const each = (width - 20 * (columns - 1)) / columns;
  const height = columns === 1 ? 128 : 158;
  const values = branches.flatMap((branch) => branch.values);
  const moment = picked === undefined ? undefined : moments[picked];
  const plot = frame(moments.length, values, each, height, 40, 10);
  const every = Math.max(1, Math.ceil(moments.length * 58 / (each - 40)));
  return <figure className="chart branch-charts">
    <p className="readout"><time dateTime={moment?.key}>{moment?.label ?? whole}</time></p>
    <div className="plot" ref={box} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {branches.map((branch) => <div key={branch.id} style={{ "--c": branch.color } as React.CSSProperties}>
        <p className="branch-reading"><span><i className="dot" />{branch.name}</span>
          <b>{pesos(moment ? branch.values[picked!]! : branch.total)}</b></p>
        <svg viewBox={`0 0 ${each} ${height}`} height={height} role="img" aria-label={`${title}, ${branch.name}, ${pesos(branch.total)}`}
          {...picking(plot, setPicked)}>
          <Axis plot={plot} moments={moments} width={each} height={height} every={every} />
          <g className="plot-marks">
            {branches.filter(({ id }) => id !== branch.id).map((other) => <path key={other.id} className="plot-line" data-tone="peer" d={path(other.values, plot)} />)}
            <path className="plot-line" d={path(branch.values, plot)} />
          </g>
          {picked !== undefined && <line className="plot-lead" x1={plot.x(picked)} x2={plot.x(picked)} y1={6} y2={plot.base} />}
          <circle className="plot-point" cx={plot.x(picked ?? last)} cy={plot.y(branch.values[picked ?? last] ?? 0)} r="4.5" />
        </svg>
      </div>)}
      {last > 0 && <input type="range" className="plot-keys" aria-label="Inspect branches by date" min={0} max={last} value={picked ?? last}
        aria-valuetext={`${moment?.label ?? whole}; ${branches.map((branch) => `${branch.name} ${pesos(moment ? branch.values[picked!]! : branch.total)}`).join("; ")}`}
        onChange={(event) => setPicked(event.currentTarget.valueAsNumber)} />}
    </div>
  </figure>;
}

export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const low = Math.min(0, ...values), high = Math.max(1, ...values);
  const x = (index: number) => 3 + 82 * index / (values.length - 1), y = (value: number) => 27 - 23 * (value - low) / (high - low);
  return <svg className="spark" viewBox="0 0 92 30" aria-hidden="true">
    <path className="plot-line" d={path(values, { x, y })} />
    <circle className="plot-point" cx={x(values.length - 1)} cy={y(values.at(-1)!)} r="3.5" />
  </svg>;
}

// Bars start at zero. The number beside a bar carries the value, so the bar itself is hidden from screen readers.
export function Track({ value, max, marker, tone, color }: { value: number; max: number; marker?: number; tone?: string; color?: string }) {
  const place = (amount: number) => Math.min(100, Math.max(0, 100 * amount / Math.max(1, max))) + "%";
  return <span className="track" aria-hidden="true">
    <i data-tone={tone} style={{ width: place(value), background: color }} />
    {marker !== undefined && <u style={{ left: place(marker) }} />}
  </span>;
}

// Short to the left of zero, over to the right.
export function OverUnder({ value, max }: { value: number; max: number }) {
  const size = 50 * Math.min(1, Math.abs(value) / Math.max(1, max));
  return <span className="over-under" aria-hidden="true">{value !== 0 && <i data-tone={value < 0 ? "late" : "low"} style={{ width: size + "%", [value < 0 ? "right" : "left"]: "50%" }} />}</span>;
}

export type Bar = { key: string; name: string; note?: string; value: number; text: string; to?: string };
export function Bars({ rows, navigate, empty }: { rows: Bar[]; navigate?: ViewProps["navigate"]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  const low = Math.min(0, ...rows.map((row) => row.value)), high = Math.max(0, ...rows.map((row) => row.value));
  const range = high - low || 1;
  return <ul className="bars">{rows.map((row) => <li key={row.key}>
    <span>{row.to && navigate ? <ReportLink to={row.to} navigate={navigate}>{row.name}</ReportLink> : row.name}{row.note && <small>{row.note}</small>}</span>
    <span className="track" aria-hidden="true"><i data-tone={row.value < 0 ? "late" : undefined}
      style={{ marginLeft: 100 * (Math.min(0, row.value) - low) / range + "%", width: 100 * Math.abs(row.value) / range + "%" }} /></span>
    <b>{row.text}</b></li>)}</ul>;
}

export type Part = { key: string; name: string; value: number; text: string; color: string };
export function Stack({ parts, share = true, empty }: { parts: Part[]; share?: boolean; empty: string }) {
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  if (!parts.some((part) => part.value)) return <p className="muted">{empty}</p>;
  const percent = (value: number) => value <= 0 ? "" : value / total < .01 ? "<1%" : Math.round(100 * value / total) + "%";
  return <>
    <div className="stack" aria-hidden="true">{shown.map((part) => <i key={part.key} style={{ flex: part.value, background: part.color }} />)}</div>
    <ul className="legend">{parts.map((part) => <li key={part.key}><i style={{ background: part.color }} />{part.name}
      <b>{part.text}</b>{share && <span>{percent(part.value)}</span>}</li>)}</ul>
  </>;
}

export function Delta({ now, before, after = "" }: { now: number; before: number; after?: string }) {
  if (before <= 0) return <span className="muted">No earlier figure</span>;
  const same = Math.round(100 * now / before) === 100;
  const up = now >= before;
  return <span className={"badge " + (same ? "neutral" : up ? "good" : "down")}>
    {!same && <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={up ? "M6 10.5V2M2.5 5.5 6 2l3.5 3.5" : "M6 1.5V10M2.5 6.5 6 10l3.5-3.5"} /></svg>}
    {same ? "No change" : change(now, before)}{after}</span>;
}
