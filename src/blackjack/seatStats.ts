/**
 * What each player at a Blackjack table has done while you've been sitting
 * with them (a Quick Game sitting, or a tournament round): the counts shown
 * on their player card when you click their plate.
 */
import { netOf, type BjRound } from "./blackjack";

export interface SeatStats {
  readonly hands: number;
  readonly won: number;
  readonly lost: number;
  readonly pushed: number;
  readonly blackjacks: number;
  readonly busts: number;
  readonly doubles: number;
  readonly splits: number;
  readonly surrenders: number;
  /** Insurance (or even money) taken. */
  readonly insured: number;
  readonly bet: number;
  readonly biggest: number;
  readonly net: number;
}

export const NO_STATS: SeatStats = { hands: 0, won: 0, lost: 0, pushed: 0, blackjacks: 0, busts: 0, doubles: 0, splits: 0, surrenders: 0, insured: 0, bet: 0, biggest: 0, net: 0 };

/** A seat's stats with a finished round added. */
export function addRound(s: SeatStats, r: BjRound, seat: number): SeatStats {
  const me = r.seats[seat];
  if (!me) return s;
  // The bet put down before the deal (a double or a split adds to it later).
  const first = me.hands[0]!.bet / (me.hands[0]!.doubled ? 2 : 1);
  let { won, lost, pushed, blackjacks, busts, doubles, surrenders } = s;
  for (const h of me.hands) {
    const o = h.outcome;
    if (o === "win" || o === "blackjack" || o === "charlie") won++;
    else if (o === "push") pushed++;
    else lost++;
    if (o === "blackjack") blackjacks++;
    if (o === "bust") busts++;
    if (h.doubled) doubles++;
    if (o === "surrender") surrenders++;
  }
  return {
    hands: s.hands + 1,
    won,
    lost,
    pushed,
    blackjacks,
    busts,
    doubles,
    splits: s.splits + Math.max(0, me.hands.length - 1),
    surrenders,
    insured: s.insured + (me.insurance > 0 ? 1 : 0),
    bet: s.bet + first,
    biggest: Math.max(s.biggest, first),
    net: s.net + netOf(r, seat),
  };
}
