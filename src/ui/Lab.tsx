/**
 * The Lab: the deep analytics (`career/deepStats.ts`) drawn out, for the hands
 * in view, game by game. It follows the game picker above it: one game gets
 * everything (its streets, its decisions, its showdowns, and its own lab: Stud's
 * door cards and live cards, the draw games' draws, hi-lo's scoops); "All games"
 * gets the results, the comparisons between games, and your rivals.
 */
import { useEffect, useMemo, useState } from "react";
import {
  actionsByStreet,
  ACTION_KINDS,
  pastFirstStreet,
  streetName,
  streetsFor,
  allInEv,
  bringIns,
  decisions,
  depthOf,
  DEPTHS,
  doorCards,
  drawRoundsOf,
  evTotal,
  familyOf,
  firstDrawResults,
  hasCardsToCome,
  liveCards,
  lowsMade,
  madeHands,
  madeScheme,
  POSITIONS,
  priceDiscipline,
  rateBy,
  resultBins,
  rivals,
  runningTotal,
  splitGame,
  splitOutcomes,
  SPLITS,
  spreadOf,
  stageOf,
  STAGES,
  streetFlow,
  tableSizeOf,
  TABLE_SIZES,
  unitOf,
  type GroupRate,
} from "../career/deepStats";
import { baseGame, netBb, statGame, type HandRow, type StatGame } from "../career/handRows";
import { STAT_GAME_NAMES } from "../career/studStarts";
import { isHiLo, type GameKind } from "../engine/games";
import { isSplitDraw } from "../engine/draw";
import { leaksAndStrengths, markerReport, MARKER_GROUPS, BANDS, type MarkerResult, type RatingOf } from "../career/markers";
import { BENCH_COLORS, Benchmarks, ChartCard, Legend, Columns, Trend, DOWN, Funnel, HBars, Intervals, Lines, NEUTRAL, pctText, RAMP, Ridges, Scatter, SERIES, Shares, signed, Stat, UP } from "./charts";

type Tab = "results" | "markers" | "streets" | "decisions" | "showdowns" | "special" | "rivals";
const count = (n: number) => n.toLocaleString("en-US");
const per = (net: number, hands: number) => (hands ? net / hands : 0);

/** Each all-in's expected result, worked out a few hands at a time (kept, so it's done once per hand). */
const evCache = new WeakMap<HandRow, number | null>();
function useAllInEv(rows: readonly HandRow[], on: boolean) {
  const list = useMemo(() => rows.filter(hasCardsToCome), [rows]);
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (!on) return;
    let i = 0;
    let live = true;
    const step = () => {
      if (!live) return;
      const until = performance.now() + 24;
      while (i < list.length && performance.now() < until) {
        const r = list[i++]!;
        if (!evCache.has(r)) evCache.set(r, allInEv(r));
      }
      setDone(i);
      if (i < list.length) window.setTimeout(step, 0);
    };
    step();
    return () => {
      live = false;
    };
  }, [list, on]);
  const ev = useMemo(() => {
    const m = new Map<HandRow, number>();
    for (const r of list) {
      const v = evCache.get(r);
      if (v !== undefined && v !== null) m.set(r, v);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, done]);
  return { ev, done: Math.min(done, list.length), total: list.length };
}

/** Groups with too few hands to say anything are left off the chart (they stay in its table). */
const MIN_GROUP = 30;
const intervals = (groups: readonly GroupRate[]) => groups.filter((g) => g.spread.n >= MIN_GROUP).map((g) => ({ label: g.key, mean: g.spread.per100, ci: g.spread.ci100, n: g.spread.n }));
const intervalTable = (groups: readonly GroupRate[], unit: string) => ({
  head: ["Group", "Hands", `${unit} / 100`, "95% low", "95% high", `SD / 100`],
  rows: groups.map((g) => [g.key, g.spread.n, Number(g.spread.per100.toFixed(2)), Number((g.spread.per100 - g.spread.ci100).toFixed(2)), Number((g.spread.per100 + g.spread.ci100).toFixed(2)), Number(g.spread.sd100.toFixed(1))]),
});

export function Lab({ rows, game, games, ratingOf }: { rows: readonly HandRow[] | null; game: StatGame | null; games: readonly [StatGame, number][]; ratingOf?: RatingOf }) {
  const [tab, setTab] = useState<Tab>("results");
  const inView = useMemo(() => (rows && game ? rows.filter((r) => statGame(r) === game) : (rows ?? [])), [rows, game]);
  if (!rows) return <p className="career-note">Loading…</p>;
  if (!inView.some((r) => r.log)) return <p className="career-note">The Lab works from hand-by-hand records, kept from now on as you play. Play a few hands and it fills in.</p>;
  const g = game ? baseGame(game) : games.length === 1 ? baseGame(games[0]![0]) : null;
  const special = g ? specialName(g) : null;
  const tabs: { id: Tab; label: string; needsGame?: boolean }[] = [
    { id: "results", label: "Results & variance" },
    { id: "markers", label: "Good-player markers", needsGame: true },
    { id: "streets", label: "Streets", needsGame: true },
    { id: "decisions", label: "Decisions", needsGame: true },
    { id: "showdowns", label: "Showdowns", needsGame: true },
    ...(special ? [{ id: "special" as const, label: special, needsGame: true }] : []),
    { id: "rivals", label: "Rivals" },
  ];
  const current = tabs.some((t) => t.id === tab) ? tab : "results";
  const needsGame = tabs.find((t) => t.id === current)?.needsGame && !g;
  return (
    <div className="lab">
      <div className="lab-tabs" role="tablist" aria-label="Lab">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={current === t.id} className={current === t.id ? "on" : ""} onClick={() => setTab(t.id)} title={t.needsGame && !g ? "Pick a game above" : undefined}>
            {t.label}
          </button>
        ))}
      </div>
      {needsGame ? (
        <p className="career-note">Each game's streets, decisions and showdowns are its own: pick a game above ({games.map(([x]) => STAT_GAME_NAMES[x]).join(", ")}).</p>
      ) : current === "results" ? (
        <Results rows={inView} game={g} allGames={!game && games.length > 1} />
      ) : current === "markers" ? (
        <Markers rows={inView} game={g!} ratingOf={ratingOf} />
      ) : current === "streets" ? (
        <Streets rows={inView} game={g!} />
      ) : current === "decisions" ? (
        <Decisions rows={inView} game={g!} />
      ) : current === "showdowns" ? (
        <Showdowns rows={inView} game={g!} />
      ) : current === "special" ? (
        <Special rows={inView} game={g!} />
      ) : (
        <Rivals rows={inView} game={g} />
      )}
    </div>
  );
}

/** A game's own lab: Stud's, the draw games', or hi-lo's. */
function specialName(game: GameKind): string | null {
  const fam = familyOf(game);
  if (fam === "stud") return "Stud lab";
  if (fam === "draw") return "Draw lab";
  if (isHiLo(game)) return "Hi-lo lab";
  return null;
}

// ---------------------------------------------------------------- results

function Results({ rows, game, allGames }: { rows: readonly HandRow[]; game: GameKind | null; allGames: boolean }) {
  const unit = unitOf(game);
  const s = useMemo(() => spreadOf(rows.map(netBb)), [rows]);
  const total = useMemo(() => runningTotal(rows), [rows]);
  const { ev, done, total: allIns } = useAllInEv(rows, true);
  const evLine = useMemo(() => evTotal(rows, ev), [rows, ev]);
  const luck = (total.at(-1) ?? 0) - (evLine.at(-1) ?? 0);
  // The spread of results, all hands or only those you were still in after the first betting round.
  const [pastFirst, setPastFirst] = useState(false);
  const binRows = useMemo(() => (pastFirst ? rows.filter(pastFirstStreet) : rows), [rows, pastFirst]);
  const binSpread = useMemo(() => (pastFirst ? spreadOf(binRows.map(netBb)) : s), [binRows, pastFirst, s]);
  const bins = useMemo(() => resultBins(binRows), [binRows]);
  const secondStreet = game ? streetName(game, streetsFor(game)[1]!) : "Flop";
  const pastLabel = !game ? "Past the first round" : familyOf(game) === "draw" ? "Saw a draw" : `Saw the ${secondStreet.toLowerCase()}`;
  const byDepth = useMemo(() => rateBy(rows, depthOf, DEPTHS), [rows]);
  const bySize = useMemo(() => rateBy(rows, tableSizeOf, TABLE_SIZES), [rows]);
  const byPos = useMemo(() => (game && familyOf(game) === "stud" ? [] : rateBy(rows, (r) => r.position || null, POSITIONS)), [rows, game]);
  const byStage = useMemo(() => rateBy(rows, stageOf, STAGES), [rows]);
  const byGame = useMemo(() => (allGames ? rateBy(rows, (r) => STAT_GAME_NAMES[statGame(r)], []) : []), [rows, allGames]);
  const sure = s.per100 - s.ci100 > 0 ? "up" : s.per100 + s.ci100 < 0 ? "down" : undefined;
  return (
    <>
      <div className="viz-stats">
        <Stat label="Hands" value={count(s.n)} detail={`${count(rows.filter((r) => r.showdown).length)} showdowns`} />
        <Stat label={`Win rate, ${unit} / 100`} value={signed(s.per100)} detail={`95%: ${signed(s.per100 - s.ci100)} to ${signed(s.per100 + s.ci100)}`} tone={sure} title="Your average result per hundred hands, and the range it's 95% likely to be in" />
        <Stat label={`Spread, ${unit} / 100`} value={s.sd100.toFixed(0)} detail={`${s.sd.toFixed(1)} a hand`} title="The standard deviation of your results over a hundred hands: how far luck swings you" />
        <Stat
          label="Hands to prove it"
          value={s.handsToProve === null ? "–" : s.handsToProve > 1e6 ? "1M+" : count(s.handsToProve)}
          detail={s.handsToProve === null ? "Not winning yet" : s.handsToProve <= s.n ? "Done: it's not luck" : `${count(Math.max(0, s.handsToProve - s.n))} to go`}
          title="How many hands it takes, at this win rate and spread, for the 95% interval to clear zero"
        />
        <Stat label="Skew" value={s.skew.toFixed(2)} detail={s.skew > 0.3 ? "A tail of big wins" : s.skew < -0.3 ? "A tail of big losses" : "Balanced"} title="Above 0: rare big wins pull the average up. Below 0: rare big losses pull it down" />
        <Stat label="Excess kurtosis" value={s.kurtosis.toFixed(1)} detail={s.kurtosis > 1 ? "Fat tails" : "Near normal"} title="How much more often extreme results come than a normal curve would say (0 = normal)" />
        <Stat
          label="All-in luck"
          value={allIns ? signed(luck) : "–"}
          detail={allIns ? `${unit} over ${count(allIns)} all-ins${done < allIns ? ` (${Math.round((100 * done) / allIns)}% run)` : ""}` : "No all-ins with cards to come"}
          tone={allIns ? (luck >= 0 ? "up" : "down") : undefined}
          title="What you won in all-ins with cards still to come, less what you'd expect from your share of the pot (run out 80 times from the cards left)"
        />
      </div>

      <ChartCard
        wide
        title={`Your results, ${unit}`}
        note={
          allIns ? (
            <>
              The running total, hand by hand, and the same with the luck taken out of all-ins: each all-in with cards to come counts what your share of the pot was worth, not how the cards fell. Above the blue line: you ran bad.
            </>
          ) : (
            "The running total, hand by hand."
          )
        }
        table={{ head: ["Hand", `Result, ${unit}`, ...(allIns ? [`All-in adjusted, ${unit}`] : [])], rows: sampleRows(total.length, 60).map((i) => [i + 1, Number(total[i]!.toFixed(1)), ...(allIns ? [Number(evLine[i]!.toFixed(1))] : [])]) }}
      >
        <Lines unit={unit} series={allIns ? [{ name: "Result", color: SERIES[0], values: total }, { name: "All-in adjusted", color: SERIES[1], values: evLine }] : [{ name: "Result", color: SERIES[0], values: total }]} />
      </ChartCard>

      <div className="viz-grid2">
        <ChartCard
          title={`Each hand's result, ${unit}`}
          controls={
            <button className="viz-toggle" onClick={() => setPastFirst(!pastFirst)} aria-pressed={pastFirst} title="Leave out hands that ended before the second betting round: your folds there and pots won or lost before it">
              {pastLabel} only
            </button>
          }
          note={
            pastFirst
              ? `Only the ${count(binSpread.n)} hands you were still in after the first betting round (all-ins run out included): ${pctText(binSpread.n / Math.max(1, s.n), 0)} of them. Median ${signed(binSpread.median, 2)}.`
              : `Most hands cost little or nothing; the tails are where the results are made. Median ${signed(s.median, 2)}.`
          }
          table={{ head: ["Result", "Hands", "Share"], rows: bins.map((b) => [b.label, b.count, pctText(b.count / Math.max(1, binSpread.n), 1)]) }}
        >
          <Columns
            cols={bins.map((b) => ({ label: shortBin(b.label), value: b.count, color: b.to <= -0.5 ? DOWN : b.from >= 0.5 ? UP : NEUTRAL, tip: [`${b.label} ${unit}`, `${count(b.count)} hands (${pctText(b.count / Math.max(1, binSpread.n), 1)})`] }))}
            format={(v) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(Math.round(v)))}
          />
        </ChartCard>
        <ChartCard title={`Win rate by stack depth, ${unit} / 100`} note={`Your stack in ${unit === "SB" ? "small bets" : "big blinds"} as the hand began. The whisker is the 95% interval: a solid dot clears zero.`} table={intervalTable(byDepth, unit)}>
          <Intervals rows={intervals(byDepth)} unit={unit} />
        </ChartCard>
        {bySize.filter((x) => x.spread.n >= MIN_GROUP).length > 1 && (
          <ChartCard title={`Win rate by players dealt in, ${unit} / 100`} table={intervalTable(bySize, unit)}>
            <Intervals rows={intervals(bySize)} unit={unit} />
          </ChartCard>
        )}
        {byPos.filter((x) => x.spread.n >= MIN_GROUP).length > 1 && (
          <ChartCard title={`Win rate by position, ${unit} / 100`} table={intervalTable(byPos, unit)}>
            <Intervals rows={intervals(byPos)} unit={unit} />
          </ChartCard>
        )}
        {byStage.filter((x) => x.spread.n >= MIN_GROUP).length > 1 && (
          <ChartCard title={`Win rate by stage of the tournament, ${unit} / 100`} note="Near the bubble: within 30% of the money. Final table: nine or fewer left." table={intervalTable(byStage, unit)}>
            <Intervals rows={intervals(byStage)} unit={unit} />
          </ChartCard>
        )}
        {byGame.filter((x) => x.spread.n >= MIN_GROUP).length > 1 && (
          <ChartCard title="Win rate by game, per 100 hands" note="Each game in its own unit: big blinds, or Stud's small bets." table={intervalTable(byGame, "BB")}>
            <Intervals rows={intervals(byGame)} unit="per game's unit" />
          </ChartCard>
        )}
      </div>
    </>
  );
}

const shortBin = (label: string) => label.replace(" or worse", "").replace(" or more", "+").replace("About even", "±0.5").replace(" to ", "…");
/** About `n` indexes spread evenly over a list of `len`, always including the last. */
function sampleRows(len: number, n: number): number[] {
  if (len <= n) return Array.from({ length: len }, (_, i) => i);
  const out = Array.from({ length: n }, (_, i) => Math.floor((i * (len - 1)) / (n - 1)));
  return [...new Set(out)];
}

// ---------------------------------------------------------------- streets

function Streets({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const unit = unitOf(game);
  const flow = useMemo(() => streetFlow(rows, game), [rows, game]);
  const mix = useMemo(() => actionsByStreet(rows, game), [rows, game]);
  return (
    <>
      <ChartCard
        wide
        title="How far your hands go"
        note="Every hand dealt, then each street you were still in for (all-ins run out count as seeing the rest), the showdown, and the showdowns you won. On the right: the share of the step before that went on."
        table={{ head: ["Step", "Hands", "Of dealt", "Of step before"], rows: flow.stages.map((s, i) => [s.label, s.reached, pctText(s.reached / Math.max(1, flow.stages[0]!.reached), 1), i ? pctText(s.reached / Math.max(1, flow.stages[i - 1]!.reached), 1) : "–"]) }}
      >
        <Funnel steps={flow.stages.map((s) => ({ label: s.label, value: s.reached }))} />
      </ChartCard>
      <div className="viz-grid2">
        <ChartCard
          title={`Where the chips go, ${unit}`}
          note="Every hand by where it ended for you, and what those hands won or lost all together. Folding early is cheap; the big swings are at showdown."
          table={{ head: ["Ended", "Hands", `Total, ${unit}`, `Per hand, ${unit}`], rows: flow.exits.map((e) => [e.label, e.hands, Number(e.net.toFixed(1)), Number(per(e.net, e.hands).toFixed(2))]) }}
        >
          <HBars diverging rows={flow.exits.map((e) => ({ label: e.label, value: e.net, text: signed(e.net, 0), tip: [`${count(e.hands)} hands`, `${signed(e.net)} ${unit} in all`, `${signed(per(e.net, e.hands), 2)} ${unit} a hand`] }))} />
        </ChartCard>
        <ChartCard
          title="What you did, street by street"
          note="Your actions on each street, as shares (forced bets and draws left out)."
          table={{ head: ["Street", ...ACTION_KINDS.map(cap)], rows: mix.map((s) => [s.label, ...ACTION_KINDS.map((k) => s.counts[k])]) }}
        >
          <Shares rows={mix.map((s) => ({ label: s.label, values: ACTION_KINDS.map((k) => s.counts[k]) }))} parts={ACTION_KINDS.map(cap)} colors={SERIES.slice(0, 5)} />
        </ChartCard>
      </div>
    </>
  );
}
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- decisions

function Decisions({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const mix = useMemo(() => actionsByStreet(rows, game), [rows, game]);
  const points = useMemo(() => decisions(rows, game), [rows, game]);
  const disc = useMemo(() => priceDiscipline(rows), [rows]);
  const xMax = Math.min(1, Math.max(0.25, ...points.map((p) => p.price)) + 0.02);
  const unit = unitOf(game);
  return (
    <>
      <div className="viz-stats">
        <Stat label="Decisions facing a bet" value={count(points.length)} />
        <Stat label="Carried on when well ahead of the price" value={disc.strong ? pctText(disc.strongCarried / disc.strong) : "–"} detail={`${count(disc.strong)} times your strength beat the price by 0.2 or more`} tone={disc.strong ? (disc.strongCarried / disc.strong >= 0.85 ? "up" : "down") : undefined} />
        <Stat label="Let go when well behind it" value={disc.weak ? pctText(disc.weakFolded / disc.weak) : "–"} detail={`${count(disc.weak)} times it was 0.1 or more short`} tone={disc.weak ? (disc.weakFolded / disc.weak >= 0.6 ? "up" : "down") : undefined} />
      </div>
      <ChartCard
        wide
        title="How strong you were behind each action"
        note="Each street, each action: how your hand strength (0 the weakest, 1 the nuts, from your own cards and what's showing then) was spread when you took it, each curve to its own height, the tick its average. Bets on weak hands are bluffs; checks on strong ones, traps."
        table={{ head: ["Street", "Action", "Times", "Average strength"], rows: mix.flatMap((s) => ACTION_KINDS.filter((k) => s.counts[k]).map((k) => [s.label, cap(k), s.counts[k], Number((s.strength[k]!.reduce((t, b, j) => t + b * ((j + 0.5) / 20), 0) / s.counts[k]).toFixed(3))])) }}
      >
        <div className="viz-small-multiples">
          {mix.map((s) => (
            <div key={s.street} className="viz-sm">
              <div className="viz-sm-title">{s.label}</div>
              <Ridges rows={ACTION_KINDS.map((k) => ({ label: cap(k), bins: s.strength[k]!, n: s.counts[k] }))} colors={SERIES.slice(0, 5)} xLabel="Strength" />
            </div>
          ))}
        </div>
      </ChartCard>
      {points.length > 0 && (
        <ChartCard
          wide
          title="Facing a bet: the price against your hand"
          note={`Every time you faced a bet (up to 1,200, spread over your hands): across, the price (what calling would put in, as a share of the pot after the call); up, your hand strength then. Above the dashed line you were stronger than the price. Strength isn't quite your chance of winning, so treat the line as a guide.`}
          table={{ head: ["Hand", "Street", "Price", "Strength", "Did", `Hand result, ${unit}`], rows: points.slice(0, 300).map((p) => [p.label, p.street, pctText(p.price, 1), Number(p.strength.toFixed(3)), p.carriedOn ? "Called or raised" : "Folded", Number(p.net.toFixed(1))]) }}
        >
          <Scatter
            points={points.map((p) => ({ x: p.price, y: p.strength, g: p.carriedOn ? 0 : 1 }))}
            groups={["Called or raised", "Folded"]}
            colors={[SERIES[0], SERIES[1]]}
            xLabel="Price: the share of the pot you'd put in to call"
            yLabel="Your hand strength"
            xMax={xMax}
            describe={(i) => {
              const p = points[i]!;
              return [`Hand ${p.label}, ${p.street}`, `Price ${pctText(p.price, 1)}, strength ${p.strength.toFixed(2)}`, p.carriedOn ? "Called or raised" : "Folded", `The hand: ${signed(p.net)} ${unit}`];
            }}
          />
        </ChartCard>
      )}
    </>
  );
}

// ---------------------------------------------------------------- showdowns

function Showdowns({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const made = useMemo(() => madeHands(rows, game), [rows, game]);
  const scheme = madeScheme(game);
  const total = made.reduce((t, g) => t + g.hands, 0);
  const lows = useMemo(() => (isHiLo(game) ? lowsMade(rows) : null), [rows, game]);
  const unit = unitOf(game);
  if (!total) return <p className="career-note">No showdowns yet in this game.</p>;
  return (
    <>
      <div className="viz-stats">
        <Stat label="Showdowns" value={count(total)} />
        <Stat label="Won" value={pctText(made.reduce((t, g) => t + g.won, 0) / total)} detail="Won chips at the showdown" />
        {lows && lows.showdowns > 0 && <Stat label="Made a low" value={pctText(lows.lows / lows.showdowns)} detail={`In ${count(lows.showdowns)} showdowns`} />}
      </div>
      <div className="viz-grid2">
        <ChartCard title={scheme.title} note="How often you showed each, best at the top." table={{ head: ["Hand", "Showdowns", "Share", "Won", `Net, ${unit}`], rows: made.map((g) => [g.label, g.hands, pctText(g.hands / total, 1), pctText(g.won / g.hands, 1), Number(g.net.toFixed(1))]) }}>
          <HBars rows={made.map((g, i) => ({ label: g.label, value: g.hands, text: pctText(g.hands / total, g.hands / total < 0.1 ? 1 : 0), color: RAMP[Math.min(RAMP.length - 1, 1 + Math.round((i / Math.max(1, made.length - 1)) * 4))], tip: [`${count(g.hands)} showdowns`, `Won ${pctText(g.won / g.hands)} of them`] }))} />
        </ChartCard>
        <ChartCard title="How often each one won" note="The share of those showdowns you won chips in.">
          <HBars max={1} rows={made.map((g) => ({ label: g.label, value: g.won / g.hands, text: pctText(g.won / g.hands), color: g.won / g.hands >= 0.5 ? UP : DOWN, tip: [`${count(g.won)} of ${count(g.hands)}`, `${signed(g.net)} ${unit} in all`] }))} />
        </ChartCard>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- a game's own lab

function Special({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const fam = familyOf(game);
  return (
    <>
      {fam === "stud" && <StudLab rows={rows} game={game} />}
      {fam === "draw" && <DrawLab rows={rows} game={game} />}
      {(splitGame(game) || isSplitDraw(game)) && <HiLoLab rows={rows} game={game} />}
    </>
  );
}

function StudLab({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const doors = useMemo(() => doorCards(rows), [rows]);
  const live = useMemo(() => liveCards(rows), [rows]);
  const b = useMemo(() => bringIns(rows), [rows]);
  const low = game === "razz" || game === "razz27";
  return (
    <>
      <div className="viz-stats">
        <Stat label="Bring-ins" value={count(b.hands)} detail={`${pctText(b.hands / Math.max(1, b.hands + b.otherHands))} of hands`} />
        <Stat label="Completed instead" value={b.hands ? pctText(b.completedFirst / b.hands) : "–"} detail="Raised to a full bet rather than post the bring-in" />
        <Stat
          label="After posting it"
          value={b.posted ? pctText((b.called + b.reraised) / Math.max(1, b.posted - b.unopposed)) : "–"}
          detail={`Defended when completed: called ${count(b.called)}, raised ${count(b.reraised)}, folded ${count(b.folded)}; ${count(b.unopposed)} nobody completed`}
        />
        <Stat label="Bring-in hands, SB a hand" value={signed(per(b.net, b.hands), 2)} detail={`Others: ${signed(per(b.otherNet, b.otherHands), 2)}`} tone={b.net >= 0 ? "up" : "down"} />
      </div>
      <ChartCard
        wide
        title="Your door card"
        note={`Your first up card, ${low ? "low (good in Razz) to high" : "2 to ace"}: what those hands won a hand (SB), with how often you played them underneath.`}
        table={{ head: ["Door card", "Hands", "Played", "Won", "SB a hand"], rows: doors.map((d) => [d.label, d.hands, pctText(d.played / d.hands, 1), pctText(d.won / d.hands, 1), Number(per(d.net, d.hands).toFixed(2))]) }}
      >
        <Columns
          diverging
          cols={(low ? [...doors].sort((a, c) => order(a.label) - order(c.label)) : doors).map((d) => ({ label: d.label, value: per(d.net, d.hands), sub: pctText(d.played / d.hands), tip: [`${count(d.hands)} hands`, `Played ${pctText(d.played / d.hands)}`, `Won ${pctText(d.won / d.hands)}`, `${signed(per(d.net, d.hands), 2)} SB a hand`] }))}
          format={(v) => signed(v, Math.abs(v) < 1 ? 2 : 1)}
        />
      </ChartCard>
      <ChartCard
        title="How live your cards were"
        note="Of the other players' door cards, how many matched a rank in your first three (each a card you can't catch). Bars: SB a hand when you played."
        table={{ head: ["Your ranks showing", "Hands", "Played", "SB a hand"], rows: live.map((d) => [d.label, d.hands, pctText(d.played / d.hands, 1), Number(per(d.net, d.hands).toFixed(2))]) }}
      >
        <HBars diverging rows={live.map((d) => ({ label: `${d.label} · played ${pctText(d.played / d.hands)}`, value: per(d.net, d.hands), text: signed(per(d.net, d.hands), 2), tip: [`${count(d.hands)} hands`, `Played ${pctText(d.played / d.hands)}`, `Won ${pctText(d.won / d.hands)}`] }))} />
      </ChartCard>
    </>
  );
}
/** Razz's order: ace low. */
const order = (label: string) => (label === "A" ? 1 : label === "K" ? 13 : label === "Q" ? 12 : label === "J" ? 11 : Number(label));

function DrawLab({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const rounds = useMemo(() => drawRoundsOf(rows, game), [rows, game]);
  const first = useMemo(() => firstDrawResults(rows), [rows]);
  const parts = ["Pat", "1", "2", "3", "4", "5"];
  const avg = (xs: readonly number[]) => {
    const n = xs.reduce((a, b) => a + b, 0);
    return n ? xs.reduce((t, c, i) => t + c * i, 0) / n : 0;
  };
  const unit = unitOf(game);
  return (
    <>
      <div className="viz-stats">
        {rounds.map((r) => (
          <Stat key={r.label} label={`${r.label}: cards you drew`} value={avg(r.you).toFixed(2)} detail={`The table: ${avg(r.field).toFixed(2)}`} />
        ))}
      </div>
      <ChartCard
        wide
        title="Cards drawn, you against the table"
        note="At each draw, how many cards were taken: stood pat (darkest) to five. Each draw shows you, then everyone else."
        table={{ head: ["Draw", "Who", ...parts], rows: rounds.flatMap((r) => [[r.label, "You", ...r.you], [r.label, "The table", ...r.field]]) }}
      >
        <Shares
          rows={rounds.flatMap((r) => [{ label: `${r.label}: you`, values: r.you }, { label: `${r.label}: table`, values: r.field }])}
          parts={parts.map((p) => (p === "Pat" ? "Stood pat" : `Drew ${p}`))}
          colors={[RAMP[5], RAMP[4], RAMP[3], RAMP[2], RAMP[1], RAMP[0]]}
        />
      </ChartCard>
      {first.length > 0 && (
        <ChartCard title={`By your first draw, ${unit} a hand`} note="What hands won when you stood pat or drew one, two, three or more at the first draw." table={{ head: ["First draw", "Hands", "Won", `${unit} a hand`], rows: first.map((d) => [d.label, d.hands, pctText(d.won / d.hands, 1), Number(per(d.net, d.hands).toFixed(2))]) }}>
          <HBars diverging rows={first.map((d) => ({ label: `${d.label} · ${count(d.hands)}`, value: per(d.net, d.hands), text: signed(per(d.net, d.hands), 2), tip: [`${count(d.hands)} hands`, `Won ${pctText(d.won / d.hands)}`] }))} />
        </ChartCard>
      )}
    </>
  );
}

function HiLoLab({ rows, game }: { rows: readonly HandRow[]; game: GameKind }) {
  const t = useMemo(() => splitOutcomes(rows), [rows]);
  const n = SPLITS.reduce((a, k) => a + t[k], 0);
  const high = isSplitDraw(game) ? "Badugi" : "High";
  const names = SPLITS.map((k) => (k === "High only" ? `${high} only` : k));
  const colors = [RAMP[4], RAMP[2], RAMP[1], NEUTRAL, DOWN];
  if (!n) return <p className="career-note">No showdowns yet.</p>;
  return (
    <>
      <div className="viz-stats">
        <Stat label="Scooped" value={pctText(t.Scooped / n)} detail="The whole pot, both halves" tone="up" />
        <Stat label="Half or shared" value={pctText((t["High only"] + t["Low only"] + t.Shared) / n)} />
        <Stat label="Lost both" value={pctText(t.Lost / n)} tone="down" />
      </div>
      <ChartCard title="How your showdowns split" note={`The main pot of each showdown: both halves, the ${high.toLowerCase()} half, the low half, a half shared (or quartered), or nothing.`} table={{ head: ["Outcome", "Showdowns", "Share"], rows: SPLITS.map((k, i) => [names[i]!, t[k], pctText(t[k] / n, 1)]) }}>
        <Shares rows={[{ label: "Showdowns", values: SPLITS.map((k) => t[k]) }]} parts={names} colors={colors} />
      </ChartCard>
    </>
  );
}

// ---------------------------------------------------------------- rivals

function Rivals({ rows, game }: { rows: readonly HandRow[]; game: GameKind | null }) {
  const list = useMemo(() => rivals(rows, 15), [rows]);
  const unit = unitOf(game);
  if (!list.length) return <p className="career-note">No pots with anyone yet.</p>;
  return (
    <ChartCard
      wide
      title="Your rivals"
      note={`The players you were in the most pots with (both putting chips in by choice): how many, the showdowns between you, and your result in those pots (${unit}).`}
      table={{ head: ["Player", "Dealt together", "Pots together", "Showdowns", "You won", `Your result, ${unit}`], rows: list.map((r) => [r.name, r.together, r.bothIn, r.showdowns, r.showdowns ? pctText(r.showdownsWon / r.showdowns) : "–", Number(r.net.toFixed(1))]) }}
    >
      <div className="viz-rivals">
        <HBars diverging rows={list.map((r) => ({ label: r.name, value: r.net, text: signed(r.net, 0), tip: [`${count(r.together)} hands dealt together`, `${count(r.bothIn)} pots together`, r.showdowns ? `Showdowns: won ${count(r.showdownsWon)} of ${count(r.showdowns)}` : "No showdowns", `${signed(r.net)} ${unit} in those pots`] }))} />
      </div>
    </ChartCard>
  );
}

// ---------------------------------------------------------------- good-player markers

const pctFmt = (v: number) => `${(v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0)}%`;
const fmtOf = (r: MarkerResult) => (r.def.average ? (v: number) => v.toFixed(2) : pctFmt);

/** One sentence on where you sit for a marker. */
function verdict(r: MarkerResult): string {
  const f = fmtOf(r);
  const you = r.you ? f(r.you.value) : "–";
  const s = r.strong ? f(r.strong.value) : "–";
  const w = r.weak ? f(r.weak.value) : "–";
  return `${r.def.what}. You: ${you}; strong players ${s}, weak players ${w}.`;
}
function placeText(r: MarkerResult): string {
  if (r.position === null) return r.separates ? "" : "Strong and weak players don't clearly differ here (yet).";
  const p = r.position;
  const strongMore = r.strong!.value > r.weak!.value;
  const way = strongMore ? "more" : "less";
  const other = strongMore ? "less" : "more";
  if (p >= 1) return `Strong players do this ${way} often than weak ones, and you do it ${other} often than even the weak players.`;
  if (p >= 0.5) return `Strong players do this ${way} often than weak ones; you're ${Math.round(p * 100)}% of the way from them to the weak players.`;
  if (p <= -0.75) return `Strong players do this ${way} often than weak ones, and you go past them: ${way} often than even the strong players. Worth a look, it can cost too.`;
  if (p < 0.35 && p > -0.35) return "You play this like the strong players.";
  return `Strong players do this ${way} often than weak ones; you're closer to the strong players.`;
}

function Markers({ rows, game, ratingOf }: { rows: readonly HandRow[]; game: GameKind; ratingOf?: RatingOf }) {
  const report = useMemo(() => markerReport(rows, game, ratingOf ?? (() => undefined)), [rows, game, ratingOf]);
  const coach = useMemo(() => leaksAndStrengths(report), [report]);
  const [picked, setPicked] = useState<string | null>(null);
  const pick = picked && report.results.some((r) => r.def.id === picked) ? picked : (coach.leaks[0] ?? coach.overshoots[0] ?? report.results.find((r) => r.separates) ?? report.results[0])?.def.id ?? null;
  const pickedResult = report.results.find((r) => r.def.id === pick);
  if (!ratingOf) return <p className="career-note">Loading the players…</p>;
  if (report.rated < 10) return <p className="career-note">The markers compare you with the opponents you've met, by their skill: there aren't enough rated opponents in this game yet ({report.rated}). Play on and they fill in.</p>;
  const flagOf = (r: MarkerResult) => (coach.leaks.includes(r) ? ("leak" as const) : coach.overshoots.includes(r) ? ("over" as const) : coach.strengths.includes(r) && r.separates ? ("strength" as const) : undefined);
  const tipCard = (r: MarkerResult, kind: "leak" | "over" | "strength") => (
    <div key={r.def.id} className={`lab-tip ${kind}`}>
      <div className="lab-tip-kind">{kind === "leak" ? "Where to improve" : kind === "over" ? "Worth a look" : "A strength"}</div>
      <div className="lab-tip-title">{r.def.label}</div>
      <p>{verdict(r)}</p>
      <p>{placeText(r)}</p>
      <button onClick={() => setPicked(r.def.id)}>See it by skill ↓</button>
    </div>
  );
  return (
    <>
      <p className="career-note">
        The same habits measured for everyone at your tables in this game: {count(report.opponents)} opponents over {count(report.opponentHands)} hands, rated by their Overall. <b>Strong players</b> are the top fifth of those you've met
        {report.strongCut !== null ? ` (Overall ${report.strongCut} and up, ${count(report.strongPlayers)} players)` : ""}; <b>weak players</b> the bottom two fifths
        {report.weakCut !== null ? ` (${report.weakCut} and under, ${count(report.weakPlayers)})` : ""}. A marker only counts toward advice where strong and weak players clearly differ (95% intervals apart) and you clearly differ from the strong players.
      </p>
      {coach.leaks.length + coach.overshoots.length + coach.strengths.length > 0 ? (
        <div className="lab-coach">
          {coach.leaks.slice(0, 4).map((r) => tipCard(r, "leak"))}
          {coach.overshoots.slice(0, 2).map((r) => tipCard(r, "over"))}
          {coach.strengths.filter((r) => r.separates).slice(0, Math.max(1, 4 - coach.leaks.length)).map((r) => tipCard(r, "strength"))}
        </div>
      ) : (
        <p className="career-note">Nothing stands out yet either way: more hands will sharpen it.</p>
      )}
      <ChartCard
        wide
        title="You against strong and weak players"
        note="Each marker on its own scale from 0. The blue dot is you, with your 95% interval; the band is where the middle half of strong players sit on their own. ▲ where to improve, ◆ further than strong players go, ✓ a strength. Pick a row to see it by skill."
        table={{
          head: ["Marker", "You", "Your chances", "Strong", "Weak", "Strong middle half", "Where you sit (0 strong, 1 weak)"],
          rows: report.results.map((r) => {
            const f = fmtOf(r);
            return [r.def.label, r.you ? f(r.you.value) : "–", r.you?.n ?? 0, r.strong ? f(r.strong.value) : "–", r.weak ? f(r.weak.value) : "–", r.strongRange ? `${f(r.strongRange[0])} to ${f(r.strongRange[1])}` : "–", r.position === null ? "–" : r.position.toFixed(2)];
          }),
        }}
      >
        <Legend items={[{ name: "You (95% interval)", color: BENCH_COLORS.you }, { name: "Strong players (band: their middle half)", color: BENCH_COLORS.strong }, { name: "Weak players", color: BENCH_COLORS.weak }]} />
        {MARKER_GROUPS.map((group) => {
          const list = report.results.filter((r) => r.def.group === group);
          if (!list.length) return null;
          return (
            <div key={group} className="lab-bench-group">
              <div className="viz-sm-title">{group}</div>
              <Benchmarks
                picked={pick ?? undefined}
                onPick={setPicked}
                rows={list.map((r) => {
                  const f = fmtOf(r);
                  return {
                    id: r.def.id,
                    label: r.def.label,
                    you: r.you,
                    strong: r.strong?.value ?? null,
                    weak: r.weak?.value ?? null,
                    band: r.strongRange,
                    format: f,
                    flag: flagOf(r),
                    tip: [
                      r.def.what,
                      r.you ? `You: ${f(r.you.value)} (95%: ${f(r.you.low)} to ${f(r.you.high)}), ${count(r.you.n)} chances` : "You: no chances yet",
                      r.strong ? `Strong players: ${f(r.strong.value)}, ${count(r.strong.n)} chances` : "Strong players: –",
                      r.weak ? `Weak players: ${f(r.weak.value)}, ${count(r.weak.n)} chances` : "Weak players: –",
                      placeText(r),
                    ].filter(Boolean),
                  };
                })}
              />
            </div>
          );
        })}
      </ChartCard>
      {pickedResult && (
        <ChartCard
          wide
          title={`${pickedResult.def.label}, by skill`}
          note={`${pickedResult.def.what}: for opponents grouped by their Overall, with 95% intervals, and your own rate across. A line that slopes says skill shows here.`}
          table={{ head: ["Overall", "Rate", "95% low", "95% high", "Chances"], rows: BANDS.map((b, i) => { const r = pickedResult.bands[i]; const f = fmtOf(pickedResult); return [b.label, r ? f(r.value) : "–", r ? f(r.low) : "–", r ? f(r.high) : "–", r?.n ?? 0]; }) }}
        >
          <Trend bands={BANDS.map((b, i) => ({ label: b.label, rate: pickedResult.bands[i] ?? null }))} you={pickedResult.you?.value ?? null} format={fmtOf(pickedResult)} />
        </ChartCard>
      )}
    </>
  );
}
