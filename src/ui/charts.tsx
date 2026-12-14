/**
 * The Lab's charts: plain SVG, drawn to one set of rules. Thin marks with
 * rounded ends, a 2px gap between touching marks, recessive hairline grids,
 * one y-axis, labels in text colours (never the series colour), a tooltip on
 * every mark, and a table view of every chart's numbers.
 *
 * Colours (dark surface, checked for colour-blind separation and contrast):
 * categories take the series slots in a fixed order; amounts that go up and
 * down take blue (up) and red (down) about a grey middle; ordered steps take
 * one blue ramp, light to dark.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] as const;
export const UP = "#338ced";
export const DOWN = "#eb6263";
export const NEUTRAL = "#4a5672";
/** One blue ramp, light to dark, for ordered steps (each clears 2:1 on the panel). */
export const RAMP = ["#b6d5f8", "#84b9f3", "#519ced", "#2370cd", "#1757ac", "#0f4a96"] as const;

/**
 * The width a chart has on screen, so it draws at its real size (text stays
 * readable on a phone or in a half-width card) instead of a fixed drawing scaled down.
 */
function useBoxWidth(fallback = 720): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setW((old) => (Math.abs(old - next) > 1 ? next : old));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Rounded steps for an axis: about `count` ticks covering lo..hi. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const from = Math.floor(lo / step) * step;
  const to = Math.ceil(hi / step) * step;
  const out: number[] = [];
  for (let v = from; v <= to + step / 2; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

export const compact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(a / 1e3)}K` : a >= 1000 ? Math.round(a).toLocaleString("en-US") : a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1).replace(/\.0$/, "") : a.toFixed(2).replace(/\.?0+$/, "");
  return `${v < 0 ? "−" : ""}${s}`;
};
export const signed = (v: number, digits = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;
export const pctText = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;

/** A rectangle with rounded data-end corners and a square end at the baseline (horizontal bars grow from `x0`). */
function hBarPath(x0: number, x1: number, y: number, h: number, r = 4): string {
  const right = x1 >= x0;
  const len = Math.abs(x1 - x0);
  const rr = Math.min(r, len, h / 2);
  if (len < 0.5) return "";
  if (right) return `M${x0},${y}H${x1 - rr}Q${x1},${y} ${x1},${y + rr}V${y + h - rr}Q${x1},${y + h} ${x1 - rr},${y + h}H${x0}Z`;
  return `M${x0},${y}H${x1 + rr}Q${x1},${y} ${x1},${y + rr}V${y + h - rr}Q${x1},${y + h} ${x1 + rr},${y + h}H${x0}Z`;
}
/** A column from the baseline `y0` up (or down) to `y1`, rounded at the data end. */
function vBarPath(x: number, w: number, y0: number, y1: number, r = 4): string {
  const up = y1 <= y0;
  const len = Math.abs(y1 - y0);
  const rr = Math.min(r, len, w / 2);
  if (len < 0.5) return "";
  if (up) return `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 + rr}V${y0}Z`;
  return `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 - rr}V${y0}Z`;
}

/** A tooltip over a chart, placed at a point given as a share of the chart's width and height. */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const left = Math.min(82, Math.max(18, x * 100));
  return (
    <div className="viz-tip" style={{ left: `${left}%`, top: `${Math.max(0, y * 100)}%` }}>
      {children}
    </div>
  );
}

/** A chart in a card: title, a line on how to read it, the chart, and its numbers as a table on request. */
export function ChartCard({
  title,
  note,
  table,
  wide,
  controls,
  children,
}: {
  title: string;
  /** Controls beside the title (a filter of the chart's own). */
  controls?: ReactNode;
  note?: ReactNode;
  /** The chart's numbers: a header row, then the rows. */
  table?: { head: readonly string[]; rows: readonly (readonly (string | number)[])[] };
  wide?: boolean;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={`viz-card${wide ? " viz-wide" : ""}`}>
      <figcaption>
        <div className="viz-title">{title}</div>
        {controls}
        {table && (
          <button className="viz-toggle" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>
            {asTable ? "Chart" : "Table"}
          </button>
        )}
      </figcaption>
      {note && <div className="viz-note">{note}</div>}
      {asTable && table ? (
        <div className="viz-table-wrap">
          <table className="viz-table">
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={i} className={i ? "lb-num" : ""}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((c, i) => (
                    <td key={i} className={i ? "lb-num" : ""}>
                      {typeof c === "number" ? c.toLocaleString("en-US", { maximumFractionDigits: 2 }) : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </figure>
  );
}

/** A legend: a swatch beside each name (text stays in text colours). */
export function Legend({ items }: { items: readonly { name: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="viz-legend">
      {items.map((it) => (
        <span key={it.name}>
          <i style={it.dashed ? { borderTop: `2px dashed ${it.color}`, background: "none", height: 0 } : { background: it.color }} />
          {it.name}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- lines

export interface LineSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly number[];
}
/** Lines over hands (the x-axis is the hand number), with a zero line, crosshair and tooltip. Long series are thinned to about 600 points. */
export function Lines({ series, unit, height = 240 }: { series: readonly LineSeries[]; unit: string; height?: number }) {
  const [box, W] = useBoxWidth();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(0, ...series.map((s) => s.values.length));
  const every = Math.max(1, Math.ceil(n / 600));
  const idx = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < n; i += every) out.push(i);
    if (n && out[out.length - 1] !== n - 1) out.push(n - 1);
    return out;
  }, [n, every]);
  const all = series.flatMap((s) => idx.map((i) => s.values[i] ?? 0));
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const pad = { l: 56, r: 64, t: 12, b: 26 };
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (height - pad.t - pad.b);
  const xTicks = niceTicks(1, Math.max(2, n), 6).filter((t) => t >= 1 && t <= n);
  // End labels, nudged apart so two lines ending close together stay readable.
  const ends = series.map((s, k) => ({ k, y: y(s.values[n - 1] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k]!.y - ends[k - 1]!.y < 14) ends[k]!.y = ends[k - 1]!.y + 14;
  const endY = (k: number) => ends.find((e) => e.k === k)!.y;
  const onMove = (e: React.MouseEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || n === 0) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1)))));
  };
  return (
    <div className="viz-plot" ref={box}>
      {series.length > 1 && <Legend items={series} />}
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={series.map((s) => s.name).join(" and ")} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? "viz-zero" : "viz-grid"} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
              {compact(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t - 1)} y={height - 6} textAnchor="middle" className="viz-axis">
            {compact(t)}
          </text>
        ))}
        {series.map((s, k) => (
          <g key={s.name}>
            <path d={idx.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(s.values[i] ?? 0).toFixed(1)}`).join("")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {n > 0 && (
              <>
                <circle cx={x(n - 1)} cy={y(s.values[n - 1] ?? 0)} r={4} fill={s.color} className="viz-ring" />
                <text x={x(n - 1) + 8} y={endY(k) + 4} className="viz-label">
                  {signed(s.values[n - 1] ?? 0, 0)}
                </text>
              </>
            )}
          </g>
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} className="viz-cross" />
            {series.map((s) => (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4.5} fill={s.color} className="viz-ring" />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tip x={x(hover) / W} y={0.05}>
          <b>Hand {(hover + 1).toLocaleString("en-US")}</b>
          {series.map((s) => (
            <span key={s.name}>
              <i className="viz-swatch" style={{ background: s.color }} />
              {s.name}: {signed(s.values[hover] ?? 0)} {unit}
            </span>
          ))}
        </Tip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- horizontal bars

export interface BarRow {
  readonly label: string;
  readonly value: number;
  /** The number at the bar's end (defaults to the value). */
  readonly text?: string;
  /** Tooltip lines. */
  readonly tip?: readonly string[];
  /** A colour of its own (else by sign, or the one series colour). */
  readonly color?: string;
}
/**
 * Bars from a baseline: values that go both ways (results) grow from a zero
 * line, blue for up and red for down; counts grow from the left in one colour.
 */
export function HBars({ rows, color = UP, diverging, max }: { rows: readonly BarRow[]; color?: string; diverging?: boolean; max?: number }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  const band = 30;
  const h = rows.length * band + 8;
  // The label column fits the longest label (up to 45% of the width; longer ones are shortened).
  const longest = Math.max(4, ...rows.map((r) => r.label.length));
  const wanted = Math.round(longest * 6.6 + 16);
  const labelW = Math.min(Math.round(W * 0.45), wanted);
  const maxChars = wanted <= labelW ? Infinity : Math.floor((labelW - 16) / 6.6);
  const fit = (t: string) => (t.length > maxChars ? `${t.slice(0, Math.max(1, maxChars - 1))}…` : t);
  const textW = 62;
  const lo = diverging ? Math.min(0, ...rows.map((r) => r.value)) : 0;
  const hi = max ?? Math.max(diverging ? 0 : 1e-9, ...rows.map((r) => r.value));
  const span = hi - lo || 1;
  // Room for the numbers at both ends: past a bar going right, and before one going left.
  const left = labelW + (lo < 0 ? textW : 0);
  const x = (v: number) => left + ((v - lo) / span) * (W - left - textW);
  const zero = x(0);
  return (
    <div className="viz-plot" ref={box}>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={rows.map((r) => `${r.label} ${r.text ?? r.value}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {diverging && lo < 0 && <line x1={zero} x2={zero} y1={0} y2={h} className="viz-zero" />}
        {rows.map((r, i) => {
          const y = 4 + i * band;
          const barH = Math.min(18, band - 8);
          const fill = r.color ?? (diverging ? (r.value >= 0 ? UP : DOWN) : color);
          const end = x(r.value);
          const textX = r.value >= 0 ? Math.max(end, zero) + 6 : Math.min(end, zero) - 6;
          return (
            <g key={r.label} onMouseEnter={() => setHover(i)} className={hover === i ? "viz-hot" : ""}>
              <rect x={0} y={y - 2} width={W} height={band} fill="transparent" />
              <text x={labelW - 10} y={y + barH / 2 + 4} textAnchor="end" className="viz-label">
                {fit(r.label)}
              </text>
              <path d={hBarPath(zero, end, y + (band - 8 - barH) / 2, barH)} fill={fill} />
              <text x={textX} y={y + barH / 2 + 4} textAnchor={r.value >= 0 ? "start" : "end"} className="viz-value">
                {r.text ?? compact(r.value)}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && rows[hover]?.tip && (
        <Tip x={0.55} y={(4 + hover * band + band) / h}>
          <b>{rows[hover]!.label}</b>
          {rows[hover]!.tip!.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </Tip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- funnel

/** How far hands get: a bar for each step as a share of the first, with the step-on rate between them. */
export function Funnel({ steps }: { steps: readonly { label: string; value: number }[] }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  const band = 34;
  const h = steps.length * band + 6;
  const first = steps[0]?.value || 1;
  const labelW = Math.min(170, Math.round(W * 0.3));
  const right = Math.min(150, Math.round(W * 0.3));
  const span = W - labelW - right;
  return (
    <div className="viz-plot" ref={box}>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={steps.map((s) => `${s.label} ${s.value}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {steps.map((s, i) => {
          const y = 4 + i * band;
          const w = Math.max(1, (s.value / first) * span);
          const x0 = labelW + (span - w) / 2;
          const prev = i > 0 ? steps[i - 1]!.value : null;
          return (
            <g key={s.label} onMouseEnter={() => setHover(i)}>
              <rect x={0} y={y - 2} width={W} height={band} fill="transparent" />
              <text x={labelW - 10} y={y + 17} textAnchor="end" className="viz-label">
                {s.label}
              </text>
              <rect x={x0} y={y + 2} width={w} height={22} rx={4} fill={RAMP[Math.min(RAMP.length - 1, 1 + Math.floor((i / Math.max(1, steps.length - 1)) * (RAMP.length - 2)))]} />
              <text x={W - right + 10} y={y + 17} className="viz-value">
                {s.value.toLocaleString("en-US")} · {pctText(s.value / first, s.value / first < 0.1 ? 1 : 0)}
              </text>
              {prev !== null && prev > 0 && (
                <text x={W - 6} y={y + 17} textAnchor="end" className="viz-axis">
                  {pctText(s.value / prev)} on
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={0.5} y={(4 + hover * band + band) / h}>
          <b>{steps[hover]!.label}</b>
          <span>{steps[hover]!.value.toLocaleString("en-US")} hands, {pctText(steps[hover]!.value / first, 1)} of those dealt</span>
          {hover > 0 && steps[hover - 1]!.value > 0 && <span>{pctText(steps[hover]!.value / steps[hover - 1]!.value, 1)} of the step before</span>}
        </Tip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- columns

export interface Column {
  readonly label: string;
  readonly value: number;
  readonly tip?: readonly string[];
  readonly color?: string;
  /** A second line under the label (a count, a rate). */
  readonly sub?: string;
}
/** Columns from a baseline (diverging: from a zero line, blue up and red down). */
export function Columns({ cols, color = UP, diverging, height = 220, format = compact }: { cols: readonly Column[]; color?: string; diverging?: boolean; height?: number; format?: (v: number) => string }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  const subs = cols.some((c) => c.sub);
  const pad = { l: 48, r: 10, t: 18, b: subs ? 40 : 26 };
  const vals = cols.map((c) => c.value);
  const ticks = niceTicks(diverging ? Math.min(0, ...vals) : 0, Math.max(diverging ? 0 : 1e-9, ...vals), 4);
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (height - pad.t - pad.b);
  const slot = (W - pad.l - pad.r) / Math.max(1, cols.length);
  const bw = Math.min(24 * 1.6, slot - 2);
  const widest = Math.max(1, ...cols.map((c) => c.label.length));
  const labelEvery = Math.max(1, Math.ceil((widest * 6.5 + 8) / slot));
  return (
    <div className="viz-plot" ref={box}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={cols.map((c) => `${c.label} ${format(c.value)}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? "viz-zero" : "viz-grid"} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
              {format(t)}
            </text>
          </g>
        ))}
        {cols.map((c, i) => {
          const cx = pad.l + slot * i + slot / 2;
          const fill = c.color ?? (diverging ? (c.value >= 0 ? UP : DOWN) : color);
          return (
            <g key={c.label} onMouseEnter={() => setHover(i)}>
              <rect x={cx - slot / 2} y={pad.t} width={slot} height={height - pad.t} fill="transparent" />
              <path d={vBarPath(cx - bw / 2, bw, y(0), y(c.value))} fill={fill} opacity={hover === null || hover === i ? 1 : 0.55} />
              {(i % labelEvery === 0 || hover === i) && (
                <text x={cx} y={height - pad.b + 15} textAnchor="middle" className="viz-axis">
                  {c.label}
                </text>
              )}
              {c.sub && (
                <text x={cx} y={height - pad.b + 29} textAnchor="middle" className="viz-axis viz-sub">
                  {c.sub}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={(pad.l + slot * hover + slot / 2) / W} y={0.02}>
          <b>{cols[hover]!.label}</b>
          {(cols[hover]!.tip ?? [format(cols[hover]!.value)]).map((t) => (
            <span key={t}>{t}</span>
          ))}
        </Tip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- intervals

export interface Interval {
  readonly label: string;
  readonly mean: number;
  /** Half-width of the 95% interval. */
  readonly ci: number;
  readonly n: number;
}
/** Win rates with their 95% intervals, against a zero line: a dot for the rate, a whisker for the interval. */
export function Intervals({ rows, unit }: { rows: readonly Interval[]; unit: string }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  const band = 32;
  const h = rows.length * band + 30;
  const labelW = Math.min(150, Math.round(W * 0.3));
  const right = Math.min(120, Math.round(W * 0.24));
  // Keep a single giant interval (a handful of hands) from flattening the rest: clip whiskers to a sane span.
  const means = rows.map((r) => r.mean);
  const reach = Math.max(1, ...rows.map((r) => Math.abs(r.mean) + Math.min(r.ci, Math.max(50, Math.abs(r.mean) * 3))));
  const lows = rows.map((r) => r.mean - Math.min(r.ci, reach));
  const highs = rows.map((r) => r.mean + Math.min(r.ci, reach));
  const ticks = niceTicks(Math.min(0, ...lows, ...means), Math.max(0, ...highs, ...means), Math.max(2, Math.floor((W - labelW - right) / 70)));
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const x = (v: number) => labelW + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - labelW - right);
  return (
    <div className="viz-plot" ref={box}>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={rows.map((r) => `${r.label} ${signed(r.mean)} ± ${r.ci.toFixed(1)}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={h - 22} className={t === 0 ? "viz-zero" : "viz-grid"} />
            <text x={x(t)} y={h - 6} textAnchor="middle" className="viz-axis">
              {compact(t)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = 6 + i * band + 10;
          const c = r.mean >= 0 ? UP : DOWN;
          const sure = r.mean - r.ci > 0 || r.mean + r.ci < 0;
          return (
            <g key={r.label} onMouseEnter={() => setHover(i)}>
              <rect x={0} y={y - 14} width={W} height={band} fill="transparent" />
              <text x={labelW - 12} y={y + 4} textAnchor="end" className="viz-label">
                {r.label}
              </text>
              <line x1={x(r.mean - r.ci)} x2={x(r.mean + r.ci)} y1={y} y2={y} stroke={c} strokeWidth={2} strokeLinecap="round" opacity={0.75} />
              <line x1={x(r.mean - r.ci)} x2={x(r.mean - r.ci)} y1={y - 5} y2={y + 5} stroke={c} strokeWidth={2} strokeLinecap="round" opacity={0.75} />
              <line x1={x(r.mean + r.ci)} x2={x(r.mean + r.ci)} y1={y - 5} y2={y + 5} stroke={c} strokeWidth={2} strokeLinecap="round" opacity={0.75} />
              <circle cx={x(r.mean)} cy={y} r={sure ? 5.5 : 4.5} fill={sure ? c : "#131c33"} stroke={c} strokeWidth={2} />
              <text x={W - right + 12} y={y + 4} className="viz-value">
                {signed(r.mean)} <tspan className="viz-axis">· {r.n.toLocaleString("en-US")}</tspan>
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={x(rows[hover]!.mean) / W} y={(6 + hover * band + 26) / h}>
          <b>{rows[hover]!.label}</b>
          <span>
            {signed(rows[hover]!.mean)} {unit} per 100 hands
          </span>
          <span>
            95% interval {signed(rows[hover]!.mean - rows[hover]!.ci)} to {signed(rows[hover]!.mean + rows[hover]!.ci)}
          </span>
          <span>{rows[hover]!.n.toLocaleString("en-US")} hands</span>
          <span>{rows[hover]!.mean - rows[hover]!.ci > 0 ? "Clearly winning" : rows[hover]!.mean + rows[hover]!.ci < 0 ? "Clearly losing" : "Can't tell from luck yet"}</span>
        </Tip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- stacked shares

export interface StackRow {
  readonly label: string;
  /** Counts in each part, in the order of `parts`. */
  readonly values: readonly number[];
}
/** Each row split 100% into its parts, a 2px gap between them; the legend names the parts. */
export function Shares({ rows, parts, colors }: { rows: readonly StackRow[]; parts: readonly string[]; colors: readonly string[] }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<{ row: number; part: number } | null>(null);
  const band = 34;
  const h = rows.length * band + 6;
  const labelW = Math.min(150, Math.round(W * 0.3));
  const right = 16;
  const span = W - labelW - right;
  return (
    <div className="viz-plot" ref={box}>
      <Legend items={parts.map((p, i) => ({ name: p, color: colors[i]! }))} />
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={rows.map((r) => `${r.label}: ${r.values.map((v, i) => `${parts[i]} ${v}`).join(", ")}`).join("; ")} onMouseLeave={() => setHover(null)}>
        {rows.map((r, ri) => {
          const total = r.values.reduce((a, b) => a + b, 0) || 1;
          const y = 4 + ri * band;
          let at = labelW;
          const live = r.values.map((v, i) => ({ v, i })).filter((p) => p.v > 0);
          return (
            <g key={r.label}>
              <text x={labelW - 10} y={y + 17} textAnchor="end" className="viz-label">
                {r.label}
              </text>
              {live.map(({ v, i }, k) => {
                const w = (v / total) * span;
                const gap = k < live.length - 1 ? 2 : 0;
                const x0 = at;
                at += w;
                const first = k === 0;
                const last = k === live.length - 1;
                const rr = Math.min(4, (w - gap) / 2);
                const ww = Math.max(0.5, w - gap);
                const d = `M${x0 + (first ? rr : 0)},${y + 4}H${x0 + ww - (last ? rr : 0)}${last ? `Q${x0 + ww},${y + 4} ${x0 + ww},${y + 4 + rr}V${y + 26 - rr}Q${x0 + ww},${y + 26} ${x0 + ww - rr},${y + 26}` : `V${y + 26}`}H${x0 + (first ? rr : 0)}${first ? `Q${x0},${y + 26} ${x0},${y + 26 - rr}V${y + 4 + rr}Q${x0},${y + 4} ${x0 + rr},${y + 4}` : `V${y + 4}`}Z`;
                const share = v / total;
                const text = pctText(share);
                const fits = ww > text.length * 7 + 10;
                return (
                  <g key={i} onMouseEnter={() => setHover({ row: ri, part: i })} opacity={hover && (hover.row !== ri || hover.part !== i) ? 0.6 : 1}>
                    <path d={d} fill={colors[i]} />
                    {fits && (
                      <text x={x0 + ww / 2} y={y + 19} textAnchor="middle" className={`viz-inside${luminance(colors[i]!) > 0.4 ? " dark" : ""}`}>
                        {text}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      {hover && (
        <Tip x={0.55} y={(4 + hover.row * band + band) / h}>
          <b>
            {rows[hover.row]!.label}: {parts[hover.part]}
          </b>
          <span>
            {rows[hover.row]!.values[hover.part]!.toLocaleString("en-US")} of {rows[hover.row]!.values.reduce((a, b) => a + b, 0).toLocaleString("en-US")} (
            {pctText(rows[hover.row]!.values[hover.part]! / (rows[hover.row]!.values.reduce((a, b) => a + b, 0) || 1), 1)})
          </span>
        </Tip>
      )}
    </div>
  );
}
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

// ---------------------------------------------------------------- distributions

/**
 * Ridges: for each row (an action), how its values (hand strength, 0 to 1) are
 * spread, as a filled curve scaled to its own peak, so shapes compare even
 * when the counts don't.
 */
export function Ridges({ rows, colors, xLabel }: { rows: readonly { label: string; bins: readonly number[]; n: number }[]; colors: readonly string[]; xLabel: string }) {
  const [box, w] = useBoxWidth(340);
  const [hover, setHover] = useState<number | null>(null);
  const band = 30;
  const labelW = 64;
  const h = rows.length * band + 30;
  const span = w - labelW - 46;
  // Zoom to where the values are (to the next quarter), so a game whose strengths sit low isn't squeezed into a corner.
  const k0 = rows[0]?.bins.length ?? 20;
  const last = Math.max(0, ...rows.map((r) => r.bins.reduce((m, b, j) => (b ? j : m), 0)));
  const xMax = Math.min(1, Math.ceil(((last + 1) / k0) * 4) / 4);
  const ticks = [0, 0.25, 0.5, 0.75, 1].filter((t) => t <= xMax + 1e-9);
  const xs = (v: number) => labelW + (v / xMax) * span;
  return (
    <div className="viz-plot viz-ridges" ref={box}>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={rows.map((r) => `${r.label} ${r.n}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={xs(t)} x2={xs(t)} y1={4} y2={h - 22} className="viz-grid" />
            <text x={xs(t)} y={h - 8} textAnchor="middle" className="viz-axis">
              {t}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const base = 4 + (i + 1) * band - 2;
          const peak = Math.max(1, ...r.bins);
          const k = r.bins.length;
          // A gently smoothed curve through each bin's middle.
          const pts = r.bins.map((b, j) => {
            const sm = ((r.bins[j - 1] ?? b) + 2 * b + (r.bins[j + 1] ?? b)) / 4;
            return [xs((j + 0.5) / k), base - (sm / peak) * (band + 6)] as const;
          }).filter(([x]) => x <= labelW + span + 0.5);
          const line = pts.map(([x, y], j) => `${j ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
          const area = `${line}L${pts[pts.length - 1]![0].toFixed(1)},${base}L${pts[0]![0].toFixed(1)},${base}Z`;
          const mean = r.n ? r.bins.reduce((t, b, j) => t + b * ((j + 0.5) / k), 0) / r.n : 0;
          return (
            <g key={r.label} onMouseEnter={() => setHover(i)} opacity={r.n ? 1 : 0.35}>
              <rect x={0} y={base - band} width={w} height={band} fill="transparent" />
              <text x={labelW - 8} y={base - 3} textAnchor="end" className="viz-label">
                {r.label}
              </text>
              {r.n > 0 && (
                <>
                  <path d={area} fill={colors[i]} opacity={0.18} />
                  <path d={line} fill="none" stroke={colors[i]} strokeWidth={2} strokeLinejoin="round" />
                  <line x1={xs(mean)} x2={xs(mean)} y1={base - 8} y2={base} stroke={colors[i]} strokeWidth={2} />
                </>
              )}
              <line x1={labelW} x2={labelW + span} y1={base} y2={base} className="viz-grid" />
              <text x={w - 4} y={base - 3} textAnchor="end" className="viz-axis">
                {r.n.toLocaleString("en-US")}
              </text>
            </g>
          );
        })}
        <text x={labelW + span / 2} y={h + 0} textAnchor="middle" className="viz-axis" opacity={0}>
          {xLabel}
        </text>
      </svg>
      {hover !== null && rows[hover]!.n > 0 && (
        <Tip x={0.5} y={(4 + (hover + 1) * band) / h}>
          <b>{rows[hover]!.label}</b>
          <span>{rows[hover]!.n.toLocaleString("en-US")} times</span>
          <span>
            Average {xLabel.toLowerCase()} {(rows[hover]!.bins.reduce((t, b, j) => t + b * ((j + 0.5) / rows[hover]!.bins.length), 0) / rows[hover]!.n).toFixed(2)}
          </span>
        </Tip>
      )}
    </div>
  );
}

/** A scatter of points in two groups on 0..1 axes, with the break-even line where the y value equals the x value. */
export function Scatter({
  points,
  groups,
  colors,
  xLabel,
  yLabel,
  xMax = 1,
  describe,
}: {
  points: readonly { x: number; y: number; g: number }[];
  groups: readonly string[];
  colors: readonly string[];
  xLabel: string;
  yLabel: string;
  xMax?: number;
  describe: (i: number) => readonly string[];
}) {
  const [box, W] = useBoxWidth();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const h = 330;
  const pad = { l: 50, r: 16, t: 10, b: 40 };
  const x = (v: number) => pad.l + (Math.min(v, xMax) / xMax) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v) * (h - pad.t - pad.b);
  const onMove = (e: React.MouseEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    const py = ((e.clientY - box.top) / box.height) * h;
    let best = -1;
    let bestD = 14 * 14;
    points.forEach((p, i) => {
      const d = (x(p.x) - px) ** 2 + (y(p.y) - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best >= 0 ? best : null);
  };
  const xt = niceTicks(0, xMax, 5).filter((t) => t <= xMax + 1e-9);
  return (
    <div className="viz-plot" ref={box}>
      <Legend items={[...groups.map((g, i) => ({ name: g, color: colors[i]! })), { name: "Break-even: strength = price", color: "#93a3c2", dashed: true }]} />
      <svg ref={ref} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={`${points.length} decisions`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={`y${t}`}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="viz-grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
              {t}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line x1={x(t)} x2={x(t)} y1={pad.t} y2={h - pad.b} className="viz-grid" />
            <text x={x(t)} y={h - pad.b + 16} textAnchor="middle" className="viz-axis">
              {pctText(t)}
            </text>
          </g>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={h - 4} textAnchor="middle" className="viz-axis">
          {xLabel}
        </text>
        <text x={12} y={(pad.t + h - pad.b) / 2} textAnchor="middle" className="viz-axis" transform={`rotate(-90 12 ${(pad.t + h - pad.b) / 2})`}>
          {yLabel}
        </text>
        <line x1={x(0)} y1={y(0)} x2={x(xMax)} y2={y(xMax)} className="viz-ref" />
        {points.map((p, i) => (
          <circle key={i} cx={x(p.x)} cy={y(p.y)} r={3.2} fill={colors[p.g]} opacity={hover === null ? 0.72 : hover === i ? 1 : 0.35} />
        ))}
        {hover !== null && <circle cx={x(points[hover]!.x)} cy={y(points[hover]!.y)} r={6} fill={colors[points[hover]!.g]} className="viz-ring" />}
      </svg>
      {hover !== null && (
        <Tip x={x(points[hover]!.x) / W} y={Math.max(0, y(points[hover]!.y) / h - 0.3)}>
          {describe(hover).map((t, i) => (i === 0 ? <b key={i}>{t}</b> : <span key={i}>{t}</span>))}
        </Tip>
      )}
    </div>
  );
}

/** A headline number: label, value, and a line under it. */
export function Stat({ label, value, detail, tone, title }: { label: string; value: string; detail?: string; tone?: "up" | "down"; title?: string }) {
  return (
    <div className={`viz-stat${tone ? ` ${tone}` : ""}`} title={title}>
      <div className="viz-stat-label">{label}</div>
      <div className="viz-stat-value">{value}</div>
      {detail && <div className="viz-stat-detail">{detail}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- benchmarks

export interface BenchRow {
  readonly id: string;
  readonly label: string;
  readonly you: { value: number; low: number; high: number; n: number } | null;
  readonly strong: number | null;
  readonly weak: number | null;
  /** The middle half of strong players' own rates. */
  readonly band: readonly [number, number] | null;
  readonly format: (v: number) => string;
  readonly tip: readonly string[];
  /** A mark beside the label: a leak, a strength. */
  readonly flag?: "leak" | "strength" | "over";
}
export const BENCH_COLORS = { you: SERIES[0], strong: SERIES[1], weak: SERIES[2] } as const;

/**
 * One row a marker, each on its own scale (from 0): the weak players' rate,
 * the strong players' (with the band their middle half play in), and yours
 * with its 95% interval. A row can be picked (for its trend).
 */
export function Benchmarks({ rows, picked, onPick }: { rows: readonly BenchRow[]; picked?: string; onPick?: (id: string) => void }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  // Narrow (a phone): label and numbers on a line, the scale full width under them.
  const compactRows = W < 480;
  const band = compactRows ? 52 : 38;
  const h = rows.length * band + 6;
  const labelW = compactRows ? 0 : Math.min(210, Math.round(W * 0.38));
  const right = compactRows ? 0 : Math.min(150, Math.round(W * 0.26));
  const x0 = compactRows ? 10 : labelW;
  const span = compactRows ? W - 20 : W - labelW - right - 10;
  return (
    <div className="viz-plot" ref={box}>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={rows.map((r) => `${r.label}: you ${r.you ? r.format(r.you.value) : "none"}, strong ${r.strong === null ? "none" : r.format(r.strong)}, weak ${r.weak === null ? "none" : r.format(r.weak)}`).join("; ")} onMouseLeave={() => setHover(null)}>
        {rows.map((r, i) => {
          const y = 4 + i * band;
          const mid = compactRows ? y + 32 : y + band / 2;
          const textY = compactRows ? y + 15 : mid + 4;
          const vals = [r.you?.high ?? 0, r.strong ?? 0, r.weak ?? 0, r.band?.[1] ?? 0];
          const top = niceTicks(0, Math.max(1e-6, ...vals) * 1.08, 2);
          const max = top[top.length - 1]!;
          const x = (v: number) => x0 + (Math.max(0, Math.min(max, v)) / max) * span;
          const on = picked === r.id;
          const maxChars = compactRows ? 40 : Math.floor((labelW - 26) / 6.6);
          const label = r.label.length > maxChars ? `${r.label.slice(0, maxChars - 1)}…` : r.label;
          return (
            <g key={r.id} onMouseEnter={() => setHover(i)} onClick={() => onPick?.(r.id)} style={onPick ? { cursor: "pointer" } : undefined}>
              <rect x={0} y={y} width={W} height={band - 2} rx={8} fill={on ? "rgba(51,140,237,0.12)" : hover === i ? "rgba(255,255,255,0.035)" : "transparent"} />
              {r.flag && (
                <text x={compactRows ? 10 : 8} y={compactRows ? textY : mid + 4} className={`viz-flag ${r.flag}`}>
                  {r.flag === "leak" ? "▲" : r.flag === "over" ? "◆" : "✓"}
                </text>
              )}
              <text x={compactRows ? (r.flag ? 26 : 10) : labelW - 10} y={textY} textAnchor={compactRows ? "start" : "end"} className="viz-label">
                {label}
              </text>
              <line x1={x0} x2={x0 + span} y1={mid} y2={mid} className="viz-track" />
              <text x={x0} y={mid + 15} className="viz-axis viz-sub">
                0
              </text>
              <text x={x0 + span} y={mid + 15} textAnchor="end" className="viz-axis viz-sub">
                {r.format(max)}
              </text>
              {r.band && <rect x={x(r.band[0])} y={mid - 6} width={Math.max(2, x(r.band[1]) - x(r.band[0]))} height={12} rx={4} fill={BENCH_COLORS.strong} opacity={0.22} />}
              {r.weak !== null && <rect x={x(r.weak) - 2} y={mid - 8} width={4} height={16} rx={2} fill={BENCH_COLORS.weak} />}
              {r.strong !== null && <rect x={x(r.strong) - 2} y={mid - 8} width={4} height={16} rx={2} fill={BENCH_COLORS.strong} />}
              {r.you && (
                <g>
                  <line x1={x(r.you.low)} x2={x(r.you.high)} y1={mid} y2={mid} stroke={BENCH_COLORS.you} strokeWidth={2} strokeLinecap="round" />
                  <circle cx={x(r.you.value)} cy={mid} r={5.5} fill={BENCH_COLORS.you} className="viz-ring" />
                </g>
              )}
              <text x={compactRows ? W - 10 : W - right + 4} y={textY} textAnchor={compactRows ? "end" : "start"} className="viz-value">
                {r.you ? r.format(r.you.value) : "–"}
                {!compactRows && <tspan className="viz-axis"> · {r.strong === null ? "–" : r.format(r.strong)} · {r.weak === null ? "–" : r.format(r.weak)}</tspan>}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={0.55} y={(4 + hover * band + band) / h}>
          <b>{rows[hover]!.label}</b>
          {rows[hover]!.tip.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </Tip>
      )}
    </div>
  );
}

/** A marker by skill band: the rate in each band (dot and 95% interval), joined, with your rate across as a dashed line. */
export function Trend({ bands, you, format, color = BENCH_COLORS.strong }: { bands: readonly { label: string; rate: { value: number; low: number; high: number; n: number } | null }[]; you: number | null; format: (v: number) => string; color?: string }) {
  const [box, W] = useBoxWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 230;
  const pad = { l: 52, r: 44, t: 14, b: 30 };
  const vals = bands.flatMap((b) => (b.rate ? [b.rate.low, b.rate.high] : []));
  const ticks = niceTicks(0, Math.max(1e-6, ...vals, you ?? 0), 4);
  const hi = ticks[ticks.length - 1]!;
  const y = (v: number) => pad.t + (1 - v / hi) * (height - pad.t - pad.b);
  const slot = (W - pad.l - pad.r) / bands.length;
  const cx = (i: number) => pad.l + slot * i + slot / 2;
  const pts = bands.map((b, i) => (b.rate ? ([cx(i), y(b.rate.value)] as const) : null));
  const path = pts.reduce((d, p, i) => (p ? `${d}${d && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}` : d), "");
  return (
    <div className="viz-plot" ref={box}>
      <Legend items={[{ name: "Opponents, by skill", color }, ...(you !== null ? [{ name: "You", color: BENCH_COLORS.you, dashed: true }] : [])]} />
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={bands.map((b) => `${b.label}: ${b.rate ? format(b.rate.value) : "too few"}`).join(", ")} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? "viz-zero" : "viz-grid"} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
              {format(t)}
            </text>
          </g>
        ))}
        {you !== null && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(you)} y2={y(you)} stroke={BENCH_COLORS.you} strokeWidth={2} strokeDasharray="6 4" />
            <text x={W - pad.r + 6} y={y(you) + 4} className="viz-label">
              You
            </text>
          </g>
        )}
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {bands.map((b, i) => (
          <g key={b.label} onMouseEnter={() => setHover(i)}>
            <rect x={cx(i) - slot / 2} y={pad.t} width={slot} height={height - pad.t} fill="transparent" />
            {b.rate && (
              <>
                <line x1={cx(i)} x2={cx(i)} y1={y(b.rate.low)} y2={y(b.rate.high)} stroke={color} strokeWidth={2} strokeLinecap="round" opacity={0.6} />
                <circle cx={cx(i)} cy={y(b.rate.value)} r={hover === i ? 6 : 5} fill={color} className="viz-ring" />
              </>
            )}
            <text x={cx(i)} y={height - 10} textAnchor="middle" className="viz-axis">
              {b.label}
            </text>
          </g>
        ))}
      </svg>
      {hover !== null && (
        <Tip x={cx(hover) / W} y={0.02}>
          <b>Skill {bands[hover]!.label}</b>
          {bands[hover]!.rate ? (
            <>
              <span>{format(bands[hover]!.rate!.value)}</span>
              <span>
                95%: {format(bands[hover]!.rate!.low)} to {format(bands[hover]!.rate!.high)}
              </span>
              <span>{bands[hover]!.rate!.n.toLocaleString("en-US")} chances</span>
            </>
          ) : (
            <span>Too few chances to say</span>
          )}
        </Tip>
      )}
    </div>
  );
}
