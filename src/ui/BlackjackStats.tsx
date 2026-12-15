/**
 * Blackjack stats: everything about your Blackjack rounds (Quick Game), in
 * bets (one bet a hand): results, how the dealer's up card and your first two
 * cards went, doubles, splits, surrender and insurance, and every decision you
 * made against the book.
 */
import { useMemo, useState } from "react";
import { clearRecords, loadRecords, type BjRecord } from "../blackjack/stats";
import { ENTRY, loadFinishes } from "../blackjack/tournament";
import type { Outcome } from "../blackjack/blackjack";
import { ChartCard, Columns, DOWN, HBars, Lines, SERIES, Stat, UP, pctText, signed } from "./charts";

const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const upName = (u: number) => (u === 11 ? "A" : String(u));
const OUTCOMES: readonly { o: Outcome; label: string }[] = [
  { o: "blackjack", label: "Blackjack" },
  { o: "win", label: "Win" },
  { o: "charlie", label: "5-card Charlie" },
  { o: "push", label: "Push" },
  { o: "lose", label: "Lose" },
  { o: "bust", label: "Bust" },
  { o: "surrender", label: "Surrender" },
];
/** Your first two cards, grouped for the charts. */
const GROUPS: readonly { label: string; test: (f: string) => boolean }[] = [
  { label: "Blackjack", test: (f) => f === "BJ" },
  { label: "Hard 5 to 8", test: (f) => /^H[5-8]$/.test(f) },
  { label: "Hard 9", test: (f) => f === "H9" },
  { label: "Hard 10", test: (f) => f === "H10" },
  { label: "Hard 11", test: (f) => f === "H11" },
  { label: "Hard 12", test: (f) => f === "H12" },
  { label: "Hard 13 to 16", test: (f) => /^H1[3-6]$/.test(f) },
  { label: "Hard 17 to 20", test: (f) => /^H(1[7-9]|20)$/.test(f) },
  { label: "Soft 13 to 16", test: (f) => /^S1[3-6]$/.test(f) },
  { label: "Soft 17 to 18", test: (f) => /^S1[78]$/.test(f) },
  { label: "Soft 19 to 20", test: (f) => /^S(19|20)$/.test(f) },
  { label: "Pair of aces", test: (f) => f === "P11" },
  { label: "Pair of 8s", test: (f) => f === "P8" },
  { label: "Two tens", test: (f) => f === "P10" },
  { label: "Other pairs", test: (f) => /^P[2-79]$/.test(f) },
];
/** The grid's rows: hard totals, soft totals, pairs. */
const GRID_ROWS = [
  ...[8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((t) => ({ label: t === 8 ? "Hard ≤8" : t === 17 ? "Hard 17+" : `Hard ${t}`, test: (f: string) => f[0] === "H" && (t === 8 ? Number(f.slice(1)) <= 8 : t === 17 ? Number(f.slice(1)) >= 17 : Number(f.slice(1)) === t) })),
  ...[13, 14, 15, 16, 17, 18, 19, 20].map((t) => ({ label: `Soft ${t}`, test: (f: string) => f === `S${t}` })),
  ...[11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((p) => ({ label: p === 11 ? "A,A" : p === 10 ? "10,10" : `${p},${p}`, test: (f: string) => f === `P${p}` })),
];
const SPANS = [
  { label: "Last 100", n: 100 },
  { label: "Last 1,000", n: 1000 },
  { label: "All", n: Infinity },
] as const;
const MOVE: Record<string, string> = { hit: "hit", stand: "stand", double: "double", split: "split", surrender: "surrender" };

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const bets = (n: number) => `${signed(n, Number.isInteger(n) ? 0 : 1)} ${Math.abs(n) === 1 ? "bet" : "bets"}`;

export function BlackjackStats({ profileId, name, onClose }: { profileId: string; name: string; onClose: () => void }) {
  const [all, setAll] = useState<BjRecord[]>(() => loadRecords(profileId));
  const [span, setSpan] = useState(2);
  const rounds = useMemo(() => (SPANS[span]!.n === Infinity ? all : all.slice(-SPANS[span]!.n)), [all, span]);
  const s = useMemo(() => summarize(rounds), [rounds]);

  return (
    <div className="bj-stats">
      <div className="bj-stats-head">
        <div>
          <h2>Blackjack stats</h2>
          <div className="viz-note">
            {name} · Quick Game · results in bets (one bet a hand). The book is basic strategy for this game: one deck, dealer stands on 17, double any two and after splits, late surrender.
          </div>
        </div>
        <div className="quick-chips" role="radiogroup" aria-label="Rounds">
          {SPANS.map((x, i) => (
            <button key={x.label} role="radio" aria-checked={span === i} className={span === i ? "on" : ""} onClick={() => setSpan(i)}>
              {x.label}
            </button>
          ))}
        </div>
        <button className="menu-back" onClick={onClose}>
          Close
        </button>
      </div>

      <TournamentFinishes profileId={profileId} />

      {rounds.length === 0 ? (
        <div className="quick-none">No Blackjack rounds yet. Play a few and they'll show up here.</div>
      ) : (
        <>
          <div className="viz-stats bj-stat-row">
            <Stat label="Rounds" value={rounds.length.toLocaleString("en-US")} detail={`${s.hands.toLocaleString("en-US")} hands (splits count each)`} />
            <Stat label="Net" value={bets(s.net)} tone={s.net >= 0 ? "up" : "down"} detail={`${signed((s.net / rounds.length) * 100, 1)} per 100 rounds`} />
            <Stat label="Won · pushed · lost" value={`${pctText(s.won / s.hands)} · ${pctText(s.pushed / s.hands)} · ${pctText(s.lost / s.hands)}`} detail="of hands (blackjacks and Charlies are wins)" />
            <Stat label="Blackjacks" value={pctText(s.bj / rounds.length, 1)} detail={`${s.bj} of ${rounds.length} rounds (one deck: about 4.8%)`} />
            <Stat label="Busts" value={pctText(s.busts / s.hands, 1)} detail={`${s.busts} hands`} />
            <Stat label="Dealer busts" value={pctText(s.dealerBusts / s.dealerPlayed, 1)} detail={`when the dealer drew (${s.dealerPlayed} rounds)`} />
            <Stat label="Book plays" value={s.decisions ? pctText(s.right / s.decisions, 1) : "–"} tone={s.decisions && s.right / s.decisions >= 0.95 ? "up" : s.decisions ? "down" : undefined} detail={`${s.right} of ${s.decisions} decisions · close calls ${s.closeN ? pctText(s.closeRight / s.closeN) : "–"}`} />
            <Stat label="Streaks" value={`${s.bestStreak}W · ${s.worstStreak}L`} detail="longest winning and losing runs of rounds" />
            <Stat label="Doubles" value={`${s.doubles}`} detail={s.doubles ? `won ${pctText(s.doubleWins / s.doubles)} · ${bets(s.doubleNet)}` : "none yet"} />
            <Stat label="Splits" value={`${s.splits}`} detail={s.splits ? `${s.splitHands} hands · ${bets(s.splitNet)}` : "none yet"} />
            <Stat label="Surrenders" value={`${s.surrenders}`} detail={s.surrenders ? bets(-s.surrenders / 2) : "none yet"} />
            <Stat label="Insurance" value={`${s.insTaken} of ${s.insOffered}`} detail={s.insTaken ? `taken · ${bets(s.insNet)}` : "offered, never taken (the book's way)"} />
            <Stat label="5-card Charlies" value={`${s.charlies}`} detail={`${pctText(s.charlies / s.hands, 2)} of hands`} />
            <Stat label="Best round" value={bets(s.best)} detail={`worst ${bets(s.worst)}`} />
          </div>

          <div className="viz-grid2">
            <ChartCard title="Net over time" note="Your running total, in bets, round by round." wide>
              <Lines series={[{ name: "Net", color: UP, values: s.running }]} unit="bets" />
            </ChartCard>

            <ChartCard
              title="How your hands ended"
              note="Every hand (each split hand counts)."
              table={{ head: ["Outcome", "Hands", "Share"], rows: OUTCOMES.map((x) => [x.label, s.outcomes[x.o], pctText(s.outcomes[x.o] / s.hands, 1)]) }}
            >
              <HBars rows={OUTCOMES.map((x, i) => ({ label: x.label, value: s.outcomes[x.o], text: `${s.outcomes[x.o]} · ${pctText(s.outcomes[x.o] / s.hands, 1)}`, color: SERIES[i % SERIES.length] }))} />
            </ChartCard>

            <ChartCard
              title="By the dealer's up card"
              note="Your net per round against each up card (under it: how often the dealer busted)."
              table={{ head: ["Up card", "Rounds", "Net", "Per round", "Dealer bust"], rows: s.byUp.map((u) => [upName(u.up), u.n, u.net, u.n ? u.net / u.n : 0, u.drew ? pctText(u.busts / u.drew) : "–"]) }}
            >
              <Columns
                diverging
                format={(v) => signed(v, 2)}
                cols={s.byUp.map((u) => ({ label: upName(u.up), value: u.n ? u.net / u.n : 0, sub: u.drew ? pctText(u.busts / u.drew) : "–", tip: [`${u.n} rounds`, `${bets(u.net)}`, `dealer busted ${u.busts} of ${u.drew}`] }))}
              />
            </ChartCard>

            <ChartCard
              title="By your first two cards"
              note="Net per round, by what you were dealt."
              table={{ head: ["First two", "Rounds", "Net", "Per round"], rows: s.byGroup.map((g) => [g.label, g.n, g.net, g.n ? g.net / g.n : 0]) }}
            >
              <HBars diverging rows={s.byGroup.filter((g) => g.n > 0).map((g) => ({ label: g.label, value: g.net / g.n, text: signed(g.net / g.n, 2), tip: [`${g.n} rounds`, bets(g.net)] }))} />
            </ChartCard>

            <ChartCard title="Your hand against the up card" note="Net per round for every starting hand against every up card: blue won, red lost, darker is more. The number is how many rounds." wide>
              <div className="bj-grid-wrap">
                <table className="bj-grid">
                  <thead>
                    <tr>
                      <th />
                      {UPS.map((u) => (
                        <th key={u}>{upName(u)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.grid.map((row) => (
                      <tr key={row.label}>
                        <th>{row.label}</th>
                        {row.cells.map((c, i) => {
                          const v = c.n ? c.net / c.n : 0;
                          const a = c.n ? Math.min(1, Math.abs(v) / 1.2) * Math.min(1, 0.35 + c.n / 30) : 0;
                          return (
                            <td key={i} title={c.n ? `${row.label} v ${upName(UPS[i]!)}: ${c.n} rounds, ${bets(c.net)} (${signed(v, 2)} a round)` : "none yet"} style={{ background: c.n ? `color-mix(in srgb, ${v >= 0 ? UP : DOWN} ${Math.round(a * 85)}%, transparent)` : undefined }}>
                              {c.n || ""}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>

            <ChartCard
              title="Where you left the book"
              note="Situations where you didn't play the book, most often first: what you did, what the book says, and how those rounds went."
              table={{ head: ["Situation", "Times", "You", "Book", "Net"], rows: s.leaks.map((l) => [l.k, l.n, l.m, l.b, l.net]) }}
              wide
            >
              {s.leaks.length === 0 ? (
                <div className="quick-none">Every decision by the book. The dealer can't argue with that.</div>
              ) : (
                <table className="viz-table bj-leaks">
                  <thead>
                    <tr>
                      <th>Situation</th>
                      <th className="lb-num">Times</th>
                      <th>You</th>
                      <th>The book</th>
                      <th className="lb-num">Those rounds</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.leaks.slice(0, 15).map((l) => (
                      <tr key={l.k + l.m}>
                        <td>
                          {l.k}
                          {l.close ? <span className="bj-close"> close call</span> : null}
                        </td>
                        <td className="lb-num">{l.n}</td>
                        <td>{MOVE[l.m]}</td>
                        <td>{MOVE[l.b]}</td>
                        <td className={`lb-num ${l.net >= 0 ? "bj-up" : "bj-down"}`}>{bets(l.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </ChartCard>

            <ChartCard
              title="Doubles by total"
              note="Your doubles by the total you doubled on: how often they won and what they made."
              table={{ head: ["Total", "Doubles", "Won", "Net"], rows: s.doubleBy.map((d) => [d.label, d.n, d.won, d.net]) }}
            >
              {s.doubleBy.length === 0 ? <div className="quick-none">No doubles yet.</div> : <HBars diverging rows={s.doubleBy.filter((d) => d.n > 0).map((d) => ({ label: d.label, value: d.net, text: `${bets(d.net)} · ${d.n}`, tip: [`${d.n} doubles`, `won ${d.won}`] }))} />}
            </ChartCard>

            <ChartCard
              title="Splits by pair"
              note="Each pair you split: the hands it made and what they made together."
              table={{ head: ["Pair", "Splits", "Hands", "Net"], rows: s.splitBy.map((d) => [d.label, d.n, d.hands, d.net]) }}
            >
              {s.splitBy.length === 0 ? <div className="quick-none">No splits yet.</div> : <HBars diverging rows={s.splitBy.filter((d) => d.n > 0).map((d) => ({ label: d.label, value: d.net, text: `${bets(d.net)} · ${d.n}`, tip: [`${d.n} splits`, `${d.hands} hands`] }))} />}
            </ChartCard>

            <ChartCard title="The dealer's final hand" note="When the dealer drew to a hand (not when everyone had busted or had blackjack)." table={{ head: ["Dealer", "Rounds"], rows: s.dealerFinal.map((d) => [d.label, d.n]) }}>
              <Columns cols={s.dealerFinal.map((d) => ({ label: d.label, value: d.n, sub: pctText(d.n / Math.max(1, s.dealerPlayed)) }))} />
            </ChartCard>
          </div>

          <ChartCard title="Recent rounds" note="The last 25 rounds, newest first." wide>
            <table className="viz-table">
              <thead>
                <tr>
                  <th>Up</th>
                  <th>Your first two</th>
                  <th>Your hands</th>
                  <th>Dealer</th>
                  <th className="lb-num">Net</th>
                </tr>
              </thead>
              <tbody>
                {rounds
                  .slice(-25)
                  .reverse()
                  .map((r, i) => (
                    <tr key={i}>
                      <td>{upName(r.up)}</td>
                      <td>{firstName(r.first)}</td>
                      <td>{r.hands.map((h) => `${h.tot}${h.d ? " (doubled)" : ""} ${OUTCOMES.find((x) => x.o === h.o)!.label.toLowerCase()}`).join(", ")}</td>
                      <td>{r.dbj ? "Blackjack" : r.dealer > 21 ? `Bust (${r.dealer})` : r.dealer}</td>
                      <td className={`lb-num ${r.net >= 0 ? "bj-up" : "bj-down"}`}>{signed(r.net, Number.isInteger(r.net) ? 0 : 1)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </ChartCard>

          <button
            className="menu-back bj-reset"
            onClick={() => {
              if (!window.confirm(`Delete all of ${name}'s Blackjack stats? This can't be undone.`)) return;
              clearRecords(profileId);
              setAll([]);
            }}
          >
            Reset Blackjack stats
          </button>
        </>
      )}
    </div>
  );
}

/** Your Blackjack Tournaments: how far you got, what you won. */
function TournamentFinishes({ profileId }: { profileId: string }) {
  const list = loadFinishes(profileId);
  if (list.length === 0) return null;
  const cashed = list.filter((f) => f.prize > 0);
  const won = cashed.reduce((n, f) => n + f.prize, 0);
  const net = won - list.length * ENTRY;
  const finish = (f: (typeof list)[number]) => (f.place ? `${f.place}${["st", "nd", "rd"][f.place - 1] ?? "th"} at the final table` : `Out in round ${f.round}`);
  const reached = (r: number) => list.filter((f) => f.round >= r).length;
  return (
    <ChartCard title="Blackjack Tournaments" note="Every Blackjack Tournament you've entered ($100 each)." wide>
      <div className="viz-stats bj-stat-row">
        <Stat label="Entered" value={String(list.length)} detail={`${cashed.length} cashed (${pctText(cashed.length / list.length)})`} />
        <Stat label="Net" value={`${net < 0 ? "−" : "+"}$${Math.abs(net).toLocaleString("en-US")}`} tone={net >= 0 ? "up" : "down"} detail={`$${won.toLocaleString("en-US")} won`} />
        <Stat label="Reached round 2" value={pctText(reached(2) / list.length)} detail={`round 3: ${pctText(reached(3) / list.length)}`} />
        <Stat label="Final tables" value={String(list.filter((f) => f.place).length)} detail={`${list.filter((f) => f.place === 1).length} won`} />
      </div>
      <table className="viz-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Finish</th>
            <th className="lb-num">Prize</th>
            <th>Winner</th>
          </tr>
        </thead>
        <tbody>
          {list
            .slice(-10)
            .reverse()
            .map((f) => (
              <tr key={f.t}>
                <td>{new Date(f.t).toLocaleDateString()}</td>
                <td>{finish(f)}</td>
                <td className="lb-num">{f.prize ? `$${f.prize.toLocaleString("en-US")}` : "–"}</td>
                <td>{f.winner || "not played out"}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

const firstName = (f: string) => (f === "BJ" ? "Blackjack" : f[0] === "P" ? `Pair of ${f === "P11" ? "aces" : f === "P10" ? "tens" : `${f.slice(1)}s`}` : `${f[0] === "S" ? "Soft" : "Hard"} ${f.slice(1)}`);

function summarize(rounds: readonly BjRecord[]) {
  const hands = rounds.flatMap((r) => r.hands);
  const outcomes = Object.fromEntries(OUTCOMES.map((x) => [x.o, hands.filter((h) => h.o === x.o).length])) as Record<Outcome, number>;
  let total = 0;
  const running = rounds.map((r) => (total += r.net));
  // Streaks of rounds won and lost (pushes break neither).
  let bestStreak = 0;
  let worstStreak = 0;
  let w = 0;
  let l = 0;
  for (const r of rounds) {
    if (r.net > 0) {
      w++;
      l = 0;
    } else if (r.net < 0) {
      l++;
      w = 0;
    }
    bestStreak = Math.max(bestStreak, w);
    worstStreak = Math.max(worstStreak, l);
  }
  // The dealer drew when some hand of yours was still live (not bust, surrendered, a blackjack or a Charlie).
  const drew = (r: BjRecord) => !r.dbj && r.hands.some((h) => h.o === "win" || h.o === "push" || h.o === "lose");
  const dealerRounds = rounds.filter(drew);
  const moves = rounds.flatMap((r) => r.moves.map((m) => ({ ...m, net: r.net })));
  const close = moves.filter((m) => m.close);
  const leakMap = new Map<string, { k: string; m: string; b: string; n: number; net: number; close: boolean }>();
  for (const m of moves) {
    if (m.m === m.b) continue;
    const key = `${m.k}|${m.m}`;
    const e = leakMap.get(key) ?? { k: m.k, m: m.m, b: m.b, n: 0, net: 0, close: !!m.close };
    e.n++;
    e.net += m.net;
    leakMap.set(key, e);
  }
  const doubled = hands.filter((h) => h.d);
  const splitRounds = rounds.filter((r) => r.hands.length > 1);
  const doubleLabel = (r: BjRecord, h: BjRecord["hands"][number]) => {
    // The total doubled on: the first two cards' (split hands: not known, so "after a split").
    if (h.s) return "After a split";
    const f = r.first;
    return f[0] === "S" ? `Soft ${f.slice(1)}` : f[0] === "P" ? `Pair (${f === "P11" ? "A" : f.slice(1)}s)` : `Hard ${f.slice(1)}`;
  };
  const doubleMap = new Map<string, { label: string; n: number; won: number; net: number }>();
  for (const r of rounds)
    for (const h of r.hands)
      if (h.d) {
        const label = doubleLabel(r, h);
        const e = doubleMap.get(label) ?? { label, n: 0, won: 0, net: 0 };
        e.n++;
        if (h.n > 0) e.won++;
        e.net += h.n;
        doubleMap.set(label, e);
      }
  const splitMap = new Map<string, { label: string; n: number; hands: number; net: number }>();
  for (const r of splitRounds) {
    const label = firstName(r.first);
    const e = splitMap.get(label) ?? { label, n: 0, hands: 0, net: 0 };
    e.n++;
    e.hands += r.hands.length;
    e.net += sum(r.hands.map((h) => h.n));
    splitMap.set(label, e);
  }
  const finals = ["17", "18", "19", "20", "21", "Bust"];
  return {
    hands: hands.length,
    net: sum(rounds.map((r) => r.net)),
    won: outcomes.blackjack + outcomes.win + outcomes.charlie,
    pushed: outcomes.push,
    lost: outcomes.lose + outcomes.bust + outcomes.surrender,
    outcomes,
    bj: rounds.filter((r) => r.first === "BJ").length,
    busts: outcomes.bust,
    charlies: outcomes.charlie,
    dealerPlayed: dealerRounds.length,
    dealerBusts: dealerRounds.filter((r) => r.dealer > 21).length,
    decisions: moves.length,
    right: moves.filter((m) => m.m === m.b).length,
    closeN: close.length,
    closeRight: close.filter((m) => m.m === m.b).length,
    bestStreak,
    worstStreak,
    doubles: doubled.length,
    doubleWins: doubled.filter((h) => h.n > 0).length,
    doubleNet: sum(doubled.map((h) => h.n)),
    splits: splitRounds.length,
    splitHands: sum(splitRounds.map((r) => r.hands.length)),
    splitNet: sum(splitRounds.map((r) => sum(r.hands.map((h) => h.n)))),
    surrenders: outcomes.surrender,
    insOffered: rounds.filter((r) => r.insOffered).length,
    insTaken: rounds.filter((r) => r.ins !== undefined).length,
    insNet: sum(rounds.map((r) => r.ins ?? 0)),
    best: rounds.length ? Math.max(...rounds.map((r) => r.net)) : 0,
    worst: rounds.length ? Math.min(...rounds.map((r) => r.net)) : 0,
    running,
    byUp: UPS.map((up) => {
      const rs = rounds.filter((r) => r.up === up);
      const d = rs.filter(drew);
      return { up, n: rs.length, net: sum(rs.map((r) => r.net)), drew: d.length, busts: d.filter((r) => r.dealer > 21).length };
    }),
    byGroup: GROUPS.map((g) => {
      const rs = rounds.filter((r) => g.test(r.first));
      return { label: g.label, n: rs.length, net: sum(rs.map((r) => r.net)) };
    }),
    grid: GRID_ROWS.map((row) => ({
      label: row.label,
      cells: UPS.map((up) => {
        const rs = rounds.filter((r) => r.up === up && row.test(r.first));
        return { n: rs.length, net: sum(rs.map((r) => r.net)) };
      }),
    })),
    leaks: [...leakMap.values()].sort((a, b) => b.n - a.n || a.net - b.net),
    doubleBy: [...doubleMap.values()].sort((a, b) => b.n - a.n),
    splitBy: [...splitMap.values()].sort((a, b) => b.n - a.n),
    dealerFinal: finals.map((f) => ({ label: f, n: dealerRounds.filter((r) => (f === "Bust" ? r.dealer > 21 : r.dealer === Number(f))).length })),
  };
}
