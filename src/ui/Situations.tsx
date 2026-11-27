/**
 * Analytics built from your hand records: filter down to a situation (table
 * size, position, starting hand, stack depth) and see how you did, and an
 * event's review (stack against the average, players left, ICM value over the
 * event, and its highlights).
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { classAt, GRID_RANKS, type HandGrid } from "../career/analytics";
import {
  anyFilter,
  bestHand,
  biggestLoss,
  biggestWin,
  filterRows,
  gridOf,
  netBb,
  positionsFor,
  stackBb,
  won,
  worstBeat,
  type HandRow,
  type RowFilter,
} from "../career/handRows";

const count = (n: number) => n.toLocaleString("en-US");
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "–");
const bbText = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 })} BB`;
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const chipsText = (n: number) => Math.round(n).toLocaleString("en-US");

/** Named groups of starting hands, for the hand filter. */
const ALL_CLASSES = GRID_RANKS.flatMap((_, r) => GRID_RANKS.map((__, c) => classAt(r, c)));
const BROADWAY = new Set(["A", "K", "Q", "J", "T"]);
const HAND_GROUPS: { id: string; label: string; classes: string[] }[] = [
  { id: "pairs", label: "Pairs", classes: ALL_CLASSES.filter((c) => c.length === 2) },
  { id: "suited", label: "Suited", classes: ALL_CLASSES.filter((c) => c.endsWith("s")) },
  { id: "offsuit", label: "Offsuit", classes: ALL_CLASSES.filter((c) => c.endsWith("o")) },
  { id: "broadway", label: "Two broadway cards", classes: ALL_CLASSES.filter((c) => BROADWAY.has(c[0]!) && BROADWAY.has(c[1]!)) },
  { id: "aces", label: "Any ace", classes: ALL_CLASSES.filter((c) => c[0] === "A") },
  { id: "connectors", label: "Suited connectors", classes: ALL_CLASSES.filter((c) => c.endsWith("s") && "AKQJT98765432".indexOf(c[1]!) - "AKQJT98765432".indexOf(c[0]!) === 1) },
  { id: "premium", label: "Premium (QQ+, AK)", classes: ["AA", "KK", "QQ", "AKs", "AKo"] },
];

/** Reads "AKs, QQ, t9o" into classes the grid knows. */
function parseClasses(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.length === 2 ? t.toUpperCase() : t.slice(0, 2).toUpperCase() + t.slice(2).toLowerCase()))
    .filter((t) => ALL_CLASSES.includes(t));
}

/** A two-thumb slider for a range of big blinds. */
function RangeSlider({ min, max, from, to, onChange }: { min: number; max: number; from: number; to: number; onChange: (from: number, to: number) => void }) {
  const left = ((from - min) / Math.max(1, max - min)) * 100;
  const right = ((to - min) / Math.max(1, max - min)) * 100;
  return (
    <div className="range2">
      <div className="range2-track">
        <div className="range2-fill" style={{ left: `${left}%`, width: `${right - left}%` }} />
      </div>
      <input type="range" min={min} max={max} value={from} aria-label="Fewest big blinds" onChange={(e) => onChange(Math.min(Number(e.target.value), to), to)} />
      <input type="range" min={min} max={max} value={to} aria-label="Most big blinds" onChange={(e) => onChange(from, Math.max(Number(e.target.value), from))} />
    </div>
  );
}

function Filters({ rows, filter, setFilter, handText, setHandText }: { rows: readonly HandRow[]; filter: RowFilter; setFilter: (f: RowFilter) => void; handText: string; setHandText: (t: string) => void }) {
  const sizes = [...new Set(rows.map((r) => r.players))].sort((a, b) => a - b);
  const positions = filter.players ? positionsFor(filter.players) : [...new Set(["UTG", "UTG+1", "UTG+2", "UTG+3", "UTG+4", "HJ", "CO", "BTN", "SB", "BB", "BTN/SB"])];
  const maxBb = Math.max(10, Math.ceil(Math.max(...rows.map(stackBb), 0) / 10) * 10);
  const topBb = Number.isFinite(filter.maxBb) ? Math.min(filter.maxBb, maxBb) : maxBb;
  const group = HAND_GROUPS.find((g) => g.classes.length === filter.classes.length && g.classes.every((c) => filter.classes.includes(c)));
  return (
    <div className="sit-filters">
      <label>
        <span>Players at the table</span>
        <select
          value={filter.players ?? ""}
          onChange={(e) => {
            const players = e.target.value === "" ? null : Number(e.target.value);
            // A position that doesn't exist at the new table size is dropped.
            const position = players && filter.position && !positionsFor(players).includes(filter.position) ? null : filter.position;
            setFilter({ ...filter, players, position });
          }}
        >
          <option value="">Any</option>
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <option key={n} value={n} disabled={!sizes.includes(n)}>
              {n === 2 ? "2 (heads-up)" : n} {sizes.includes(n) ? `· ${count(rows.filter((r) => r.players === n).length)} hands` : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Position</span>
        <select value={filter.position ?? ""} onChange={(e) => setFilter({ ...filter, position: e.target.value || null })}>
          <option value="">Any</option>
          {positions.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Starting hands</span>
        <select
          value={group?.id ?? (filter.classes.length ? "custom" : "")}
          onChange={(e) => {
            const g = HAND_GROUPS.find((x) => x.id === e.target.value);
            setHandText("");
            setFilter({ ...filter, classes: g ? g.classes : [] });
          }}
        >
          <option value="">Any</option>
          {HAND_GROUPS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
          {filter.classes.length > 0 && !group && <option value="custom">{filter.classes.length <= 4 ? filter.classes.join(", ") : `${filter.classes.length} hands`}</option>}
        </select>
      </label>
      <label>
        <span>Or type hands</span>
        <input
          value={handText}
          placeholder="AKs, QQ, T9o"
          onChange={(e) => {
            setHandText(e.target.value);
            setFilter({ ...filter, classes: parseClasses(e.target.value) });
          }}
        />
      </label>
      <label className="sit-bb">
        <span>
          Stack: {filter.minBb} to {topBb >= maxBb ? `${maxBb}+` : topBb} big blinds
        </span>
        <RangeSlider min={0} max={maxBb} from={filter.minBb} to={topBb} onChange={(from, to) => setFilter({ ...filter, minBb: from, maxBb: to >= maxBb ? Infinity : to })} />
      </label>
      <label className="sit-check">
        <input type="checkbox" checked={filter.playedOnly} onChange={(e) => setFilter({ ...filter, playedOnly: e.target.checked })} />
        <span>Only hands I played</span>
      </label>
      <button className="menu-back" onClick={() => (setHandText(""), setFilter(anyFilter()))}>
        Clear filters
      </button>
    </div>
  );
}

function Tile({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "up" | "down" }) {
  return (
    <div className="career-tile">
      <span className={tone === "up" ? "finish-up" : tone === "down" ? "finish-down" : undefined}>{value}</span>
      <small>{label}</small>
      {detail && <em className="career-detail">{detail}</em>}
    </div>
  );
}

/** How you did in the hands that match. */
function Summary({ rows }: { rows: readonly HandRow[] }) {
  const n = rows.length;
  const played = rows.filter((r) => r.played).length;
  const raised = rows.filter((r) => r.raised).length;
  const wins = rows.filter(won).length;
  const sds = rows.filter((r) => r.showdown);
  const sdWon = sds.filter(won).length;
  const net = rows.reduce((s, r) => s + netBb(r), 0);
  return (
    <div className="career-tiles">
      <Tile label="Hands" value={count(n)} />
      <Tile label="Played" value={pct(played, n)} detail={`${count(played)} of ${count(n)}`} />
      <Tile label="Raised preflop" value={pct(raised, n)} detail={`${count(raised)} of ${count(n)}`} />
      <Tile label="Won" value={pct(wins, n)} detail={`${count(wins)} of ${count(n)}`} />
      <Tile label="Showdowns won" value={pct(sdWon, sds.length)} detail={`${count(sdWon)} of ${count(sds.length)}`} />
      <Tile label="Result" value={bbText(net)} tone={net >= 0 ? "up" : "down"} detail="each hand in its own big blinds" />
      <Tile label="BB per 100 hands" value={n ? ((net / n) * 100).toFixed(1) : "–"} tone={net >= 0 ? "up" : "down"} />
    </div>
  );
}

/** Situations: filters, then the summary and the starting-hand grid for what matches. */
export function Situations({ rows, renderGrid }: { rows: readonly HandRow[]; renderGrid: (grid: HandGrid, onFilterHand: (cls: string) => void) => ReactNode }) {
  const [filter, setFilter] = useState<RowFilter>(anyFilter());
  const [handText, setHandText] = useState("");
  const matching = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const grid = useMemo(() => gridOf(matching), [matching]);
  return (
    <>
      <Filters rows={rows} filter={filter} setFilter={setFilter} handText={handText} setHandText={setHandText} />
      <p className="career-note">
        {count(matching.length)} of {count(rows.length)} hands match.
      </p>
      <Summary rows={matching} />
      {renderGrid(grid, (cls) => {
        setHandText(cls);
        setFilter({ ...filter, classes: [cls] });
      })}
    </>
  );
}

// ---------------------------------------------------------------- event review

interface Series {
  readonly name: string;
  readonly className: string;
  readonly values: readonly (number | null)[];
}

/** A line chart over the hands of an event, with a crosshair and tooltip. One y-axis only. */
function LineChart({ labels, series, format, ariaLabel }: { labels: readonly string[]; series: readonly Series[]; format: (v: number) => string; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const w = 720;
  const h = 210;
  const pad = { l: 70, r: 14, t: 12, b: 24 };
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const top = Math.max(1, ...all);
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const max = Math.ceil(top / step) * step;
  const n = labels.length;
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (w - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
  const path = (values: readonly (number | null)[]) => {
    let d = "";
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const onMove = (e: React.MouseEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || n === 0) return;
    const px = ((e.clientX - box.left) / box.width) * w;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (w - pad.l - pad.r)) * (n - 1)))));
  };
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const every = Math.max(1, Math.ceil(n / 8));
  return (
    <div className="line-chart">
      {series.length > 1 && (
        <div className="line-legend">
          {series.map((s) => (
            <span key={s.name}>
              <i className={`line-key ${s.className}`} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <svg ref={ref} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="career-grid" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="career-axis">
              {format(v)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={i} x={x(i)} y={h - 6} textAnchor="middle" className="career-axis">
              {l}
            </text>
          ) : null,
        )}
        {series.map((s) => (
          <path key={s.name} d={path(s.values)} className={`chart-line ${s.className}`} />
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={h - pad.b} className="chart-cross" />
            {series.map((s) =>
              s.values[hover] !== null && s.values[hover] !== undefined ? <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r={4} className={`chart-dot ${s.className}`} /> : null,
            )}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: `${(x(hover) / w) * 100}%` }}>
          <b>Hand {labels[hover]}</b>
          {series.map((s) => (
            <span key={s.name}>
              {s.name}: {s.values[hover] === null || s.values[hover] === undefined ? "–" : format(s.values[hover]!)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Highlight({ title, row, children }: { title: string; row: HandRow | null; children?: ReactNode }) {
  return (
    <div className="highlight">
      <div className="highlight-title">{title}</div>
      {row ? (
        <>
          <div className="highlight-main">{children}</div>
          <div className="highlight-sub">
            Hand {row.label} · {row.cards} · {row.position}, {row.players}-handed · Level {row.level}
          </div>
        </>
      ) : (
        <div className="highlight-sub">None yet</div>
      )}
    </div>
  );
}

/** One event, hand by hand: your stack against the average, the field shrinking, your ICM value, and the hands that mattered. */
export function EventReview({ rows }: { rows: readonly HandRow[] }) {
  const labels = rows.map((r) => r.label);
  const best = bestHand(rows);
  const beat = worstBeat(rows);
  const win = biggestWin(rows);
  const loss = biggestLoss(rows);
  const peak = rows.reduce<HandRow | null>((b, r) => (!b || r.endStack > b.endStack ? r : b), null);
  const hasIcm = rows.some((r) => r.icm !== null);
  const entries = new Set(rows.map((r) => r.entry)).size;
  return (
    <div className="review">
      <div className="highlights">
        <Highlight title="Best hand" row={best}>
          {best?.made} {best && <small>{won(best) ? "won" : "lost"} {bbText(netBb(best))}</small>}
        </Highlight>
        <Highlight title="Worst beat" row={beat}>
          {beat && (
            <>
              {beat.made}, beaten by {beat.beatBy} <small>{bbText(netBb(beat))}</small>
            </>
          )}
        </Highlight>
        <Highlight title="Biggest pot won" row={win}>
          {win && (
            <>
              {bbText(netBb(win))} <small>{chipsText(win.pot)} chip pot{win.made ? `, ${win.made}` : ", no showdown"}</small>
            </>
          )}
        </Highlight>
        <Highlight title="Biggest pot lost" row={loss}>
          {loss && (
            <>
              {bbText(netBb(loss))} <small>{chipsText(loss.pot)} chip pot{loss.made ? `, ${loss.made}` : ""}</small>
            </>
          )}
        </Highlight>
        <Highlight title="Biggest stack" row={peak}>
          {peak && (
            <>
              {chipsText(peak.endStack)} chips <small>{(peak.endStack / Math.max(1, peak.averageStack)).toFixed(1)}× the average</small>
            </>
          )}
        </Highlight>
      </div>

      <h4 className="review-h">Your stack and the average stack{entries > 1 ? " (a gap where an entry busted and the next began)" : ""}</h4>
      <LineChart
        ariaLabel="Your stack and the average stack, hand by hand"
        labels={labels}
        format={chipsText}
        series={[
          { name: "Your stack", className: "s-you", values: rows.map((r) => r.endStack) },
          { name: "Average stack", className: "s-avg", values: rows.map((r) => r.averageStack) },
        ]}
      />
      <h4 className="review-h">Your stack in big blinds</h4>
      <LineChart ariaLabel="Your stack in big blinds" labels={labels} format={(v) => `${Math.round(v)} BB`} series={[{ name: "Big blinds", className: "s-you", values: rows.map((r) => r.endStack / r.bigBlind) }]} />
      <h4 className="review-h">Players left</h4>
      <LineChart ariaLabel="Players left in the event" labels={labels} format={count} series={[{ name: "Players left", className: "s-field", values: rows.map((r) => r.playersLeft) }]} />
      {hasIcm && (
        <>
          <h4 className="review-h">Your ICM value</h4>
          <p className="career-note">
            What your stack was worth in prize money by ICM (the Independent Chip Model: your chance of each finishing place, from everyone's stacks, times that place's prize). While registration was open it uses the projected prizes.
          </p>
          <LineChart ariaLabel="Your ICM value in dollars" labels={labels} format={money} series={[{ name: "ICM value", className: "s-icm", values: rows.map((r) => r.icm) }]} />
        </>
      )}
    </div>
  );
}
