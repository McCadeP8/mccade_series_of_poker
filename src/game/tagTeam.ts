/**
 * Tag Team (the WSOP's $1,000 Tag Team No-Limit Hold'em): two players share
 * one entry, one stack and one seat. Either may tag the other in at any time
 * they aren't in a hand, so the swap happens between hands. Each teammate must
 * play at least one round of blinds before late registration closes (or the
 * team is disqualified), and the prize is split evenly between them.
 *
 * Teams form the way real ones do: some players look for a partner from their
 * own country, some for the strongest player they can find, some for someone
 * about as good as they are, and some just bring a friend.
 *
 * How a team swaps is its plan, drawn per team from the two players:
 * - shifts: a set stint each (the 2026 winners swapped about every two hours);
 * - ace: the stronger player plays most of it, the other spells them;
 * - specialist: one of them plays the short stack, the other the deep one;
 * - orbits: friends trading off every few orbits.
 * Most teams wait for the big blind to pass so the new player gets a full orbit
 * before paying blinds; fatigue makes them go anyway in the end; and a team with
 * a real gap in skill puts the stronger player in for the bubble and the final
 * table.
 *
 * Pure functions: the tournament (`tournament.ts`) asks between hands.
 */
import { createRng } from "../engine/rng";

/** Who is which on a team: 0 is the entry's own person (who registered), 1 the partner. */
export type Member = 0 | 1;

/** One teammate as the plan sees them. */
export interface TagMember {
  /** 1-99 summary of the skills. */
  readonly overall: number;
  /** How readily they shove short (0-100; higher shoves deeper). */
  readonly shovePoint: number;
  /** How much they tilt (lower is steadier). */
  readonly tilt: number;
}

export type TagPlanKind = "shifts" | "ace" | "specialist" | "orbits" | "manual";

export interface TagPlan {
  readonly kind: TagPlanKind;
  /** How long a stint lasts before the player in the seat wants a break, by member (tournament ms). */
  readonly stintMs: readonly [number, number];
  /** Waits for the big blind to pass before tagging (the new player then gets a full orbit before the blinds). */
  readonly afterBlinds: boolean;
  /** ace: who plays most of it. */
  readonly ace?: Member;
  /** specialist: who plays the short stack, and below how many big blinds. */
  readonly shortMember?: Member;
  readonly shortBb?: number;
  /** Who plays the big moments (the bubble, the final table): the stronger, when the gap is real. */
  readonly closer?: Member;
}

/** A team's seat: who is in it and what each has done so far. */
export interface TeamSeat {
  readonly playing: Member;
  /** Clock when the player in the seat sat in. */
  readonly sinceMs: number;
  /** Time each has played, not counting the stint under way. */
  readonly playedMs: readonly [number, number];
  readonly hands: readonly [number, number];
  readonly bigBlinds: readonly [number, number];
  readonly smallBlinds: readonly [number, number];
  readonly tags: number;
  /** You asked to tag: done at the next deal. */
  readonly request?: boolean;
  /** Why the last tag was made. */
  readonly reason?: TagReason;
}

export type TagReason = "blinds" | "closer" | "short" | "deep" | "ace" | "fatigue" | "request";

/** Words for the feed: "Jie Chen tags in (Andy has played two hours)". */
export const TAG_REASON_TEXT: Record<TagReason, string> = {
  blinds: "to play a round of blinds before registration closes",
  closer: "for the big moments",
  short: "to play the short stack",
  deep: "to play the deep stack",
  ace: "back after a rest",
  fatigue: "for a fresh pair of eyes",
  request: "on request",
};

export const newTeamSeat = (sinceMs: number, playing: Member = 0): TeamSeat => ({
  playing,
  sinceMs,
  playedMs: [0, 0],
  hands: [0, 0],
  bigBlinds: [0, 0],
  smallBlinds: [0, 0],
  tags: 0,
});

/** Played a round of blinds: the big blind and the small blind (or two big blinds, when a small blind was dead). */
export const playedBlinds = (seat: TeamSeat, m: Member) => seat.bigBlinds[m]! >= 1 && (seat.smallBlinds[m]! >= 1 || seat.bigBlinds[m]! >= 2);

const HOUR = 3_600_000;
const MIN = 60_000;

/** A neutral teammate (you, whose skills the game doesn't know). */
export const AVERAGE_MEMBER: TagMember = { overall: 50, shovePoint: 50, tilt: 50 };

/**
 * A team's plan, the same every time for the same team: drawn from the seed
 * and the entry, weighted by the two players (a big gap in skill makes an
 * "ace" team likely; a strong shover makes a short-stack specialist).
 */
export function teamPlan(seed: number, person: number, a: TagMember, b: TagMember): TagPlan {
  const rng = createRng((seed ^ Math.imul(person + 1, 0x2c1b3c6d) ^ 0x7a9e11) >>> 0);
  const gap = a.overall - b.overall;
  const stronger: Member = gap >= 0 ? 0 : 1;
  const closer = Math.abs(gap) >= 8 ? stronger : undefined;
  const afterBlinds = rng() < 0.75;
  const pAce = Math.min(0.55, 0.08 + Math.abs(gap) / 30);
  const shoveGap = a.shovePoint - b.shovePoint;
  const pSpecialist = Math.abs(shoveGap) >= 12 ? 0.2 : 0.06;
  const pOrbits = 0.14;
  const roll = rng();
  const jitter = () => 0.8 + 0.4 * rng();
  if (roll < pAce) {
    // The ace plays three to five hours at a time; the other spells them for half an hour to an hour.
    const aceStint = (3 + 2 * rng()) * HOUR;
    const restStint = (30 + 30 * rng()) * MIN;
    return { kind: "ace", ace: stronger, stintMs: stronger === 0 ? [aceStint, restStint] : [restStint, aceStint], afterBlinds, ...(closer !== undefined ? { closer } : { closer: stronger }) };
  }
  if (roll < pAce + pSpecialist) {
    const shortMember: Member = shoveGap >= 0 ? 0 : 1;
    const stint = (2 + 2 * rng()) * HOUR;
    return { kind: "specialist", shortMember, shortBb: Math.round(14 + 8 * rng()), stintMs: [stint * jitter(), stint * jitter()], afterBlinds, ...(closer !== undefined ? { closer } : {}) };
  }
  if (roll < pAce + pSpecialist + pOrbits) {
    // Friends trading off: every two or three orbits, about 25 to 50 minutes.
    const stint = (25 + 25 * rng()) * MIN;
    return { kind: "orbits", stintMs: [stint * jitter(), stint * jitter()], afterBlinds: true, ...(closer !== undefined ? { closer } : {}) };
  }
  // Shifts: an hour to two and a half each (the 2026 winners: "every two hours").
  const stint = (1 + 1.5 * rng()) * HOUR;
  return { kind: "shifts", stintMs: [stint * jitter(), stint * jitter()], afterBlinds, ...(closer !== undefined ? { closer } : {}) };
}

/** Your team: you tag when you choose; your partner tags you back in after their stint (about an hour and a quarter). */
export function manualPlan(seed: number, partner: TagMember): TagPlan {
  const rng = createRng((seed ^ 0x51a7e) >>> 0);
  const steady = 1 - partner.tilt / 200;
  return { kind: "manual", stintMs: [Infinity, (60 + 30 * rng()) * MIN * steady], afterBlinds: true };
}

/** What a team weighs between hands. */
export interface TagContext {
  readonly clockMs: number;
  /** When today's play started (a stint can't run on from yesterday). */
  readonly dayStartMs: number;
  /** When late registration closes on this team's clock (Infinity once it has). */
  readonly closeMs: number;
  /** The level length, ms. */
  readonly levelMs: number;
  /** The team's stack in big blinds. */
  readonly stackBb: number;
  /** The seat posted the big blind last hand: the next player would get a whole orbit before the blinds. */
  readonly blindsJustPassed: boolean;
  /** On the bubble, or at the final table: the moments a team wants its best player for. */
  readonly bigMoment: boolean;
  /** Time left in today's play. */
  readonly dayLeftMs: number;
}

/** Why the team tags now, or null to stay as it is. */
export function tagNow(plan: TagPlan, seat: TeamSeat, ctx: TagContext): TagReason | null {
  const inSeat = seat.playing;
  const out: Member = inSeat === 0 ? 1 : 0;
  const stint = ctx.clockMs - Math.max(seat.sinceMs, ctx.dayStartMs);
  // The rule: each teammate plays a round of blinds before registration closes.
  if (ctx.clockMs < ctx.closeMs && !playedBlinds(seat, out)) {
    const left = ctx.closeMs - ctx.clockMs;
    const inHasPlayed = playedBlinds(seat, inSeat);
    // With the one in the seat done, the other goes in once the big blind passes, from an hour and a half out; any time in the last half hour.
    if (inHasPlayed && ((left <= 1.5 * Math.max(ctx.levelMs, HOUR) && ctx.blindsJustPassed) || left <= 30 * MIN)) return "blinds";
  }
  // Still owed a round of blinds yourself: stay in until it's done (unless you've asked).
  if (ctx.clockMs < ctx.closeMs && !playedBlinds(seat, inSeat) && !seat.request) return null;
  if (seat.request) return "request";
  // No swaps in the last few minutes of a day: whoever is in bags it.
  if (ctx.dayLeftMs < 10 * MIN) return null;
  if (plan.kind === "manual") {
    // Your partner plays their stint, then hands the seat back to you.
    return inSeat === 1 && stint >= plan.stintMs[1]! && ctx.blindsJustPassed ? "fatigue" : null;
  }
  if (plan.closer !== undefined && ctx.bigMoment) return inSeat === plan.closer ? null : "closer";
  if (plan.kind === "specialist") {
    const short = plan.shortMember!;
    if (ctx.stackBb < plan.shortBb! && inSeat !== short) return "short";
    if (ctx.stackBb > plan.shortBb! * 1.6 && inSeat === short) return "deep";
    return null;
  }
  const want = plan.stintMs[inSeat]!;
  if (stint < want) return null;
  // Due for a break: at the big blind if that's how this team does it, or anyway once it's well overdue.
  if (!plan.afterBlinds || ctx.blindsJustPassed || stint >= want * 1.4) return plan.kind === "ace" && out === plan.ace ? "ace" : "fatigue";
  return null;
}

/** The seat after a tag at `clockMs`: the other teammate in, the stint just ended added to its player's time. */
export function tagged(seat: TeamSeat, clockMs: number, reason: TagReason): TeamSeat {
  const playedMs: [number, number] = [seat.playedMs[0]!, seat.playedMs[1]!];
  playedMs[seat.playing] += Math.max(0, clockMs - seat.sinceMs);
  const { request: _r, ...rest } = seat;
  return { ...rest, playing: seat.playing === 0 ? 1 : 0, sinceMs: clockMs, playedMs, tags: seat.tags + 1, reason };
}

/** The seat after a hand is dealt: hands and blinds go to whoever is in. */
export function dealtTo(seat: TeamSeat, postsSmall: boolean, postsBig: boolean): TeamSeat {
  const m = seat.playing;
  const bump = (xs: readonly [number, number], yes: boolean): readonly [number, number] => (yes ? (m === 0 ? [xs[0] + 1, xs[1]] : [xs[0], xs[1] + 1]) : xs);
  return { ...seat, hands: bump(seat.hands, true), smallBlinds: bump(seat.smallBlinds, postsSmall), bigBlinds: bump(seat.bigBlinds, postsBig) };
}

// ---------------------------------------------------------------- forming teams

/** A player looking for a partner, as pairing sees them. */
export interface Candidate {
  readonly id: number;
  readonly country: string;
  readonly overall: number;
}

/** How a player picks a partner: their own country first, the strongest they can get, someone like them, or a friend (anyone). */
export type PartnerHunt = "country" | "strongest" | "similar" | "friend";

/** How players hunt, weighted as the 2026 field looked: many same-country pairs, some pros with friends. */
export function huntOf(rng: () => number): PartnerHunt {
  const r = rng();
  return r < 0.45 ? "country" : r < 0.62 ? "strongest" : r < 0.82 ? "similar" : "friend";
}

/**
 * Pairs captains with partners from `others`, each captain hunting their own
 * way (`huntOf`). Returns, by captain index, the index into `others` of their
 * partner. Every captain gets a partner when there are enough others.
 */
export function pairUp(captains: readonly Candidate[], others: readonly Candidate[], seed: number): number[] {
  const rng = createRng((seed ^ 0x7ea3) >>> 0);
  const free = new Set(others.map((_, i) => i));
  const byCountry = new Map<string, number[]>();
  others.forEach((o, i) => {
    const list = byCountry.get(o.country) ?? [];
    list.push(i);
    byCountry.set(o.country, list);
  });
  // Strongest first, so "strongest" hunters early in the order don't all pile onto one player.
  const byStrength = others.map((_, i) => i).sort((x, y) => others[y]!.overall - others[x]!.overall);
  const out = new Array<number>(captains.length).fill(-1);
  // Captains hunt in a random order.
  const order = captains.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const closest = (list: readonly number[], to: number) => {
    let best = -1;
    let bestGap = Infinity;
    for (const i of list) {
      if (!free.has(i)) continue;
      const gap = Math.abs(others[i]!.overall - to) + rng() * 6;
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    }
    return best;
  };
  const anyFree = () => {
    // A random free player: a few tries, then the first free one.
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(rng() * others.length);
      if (free.has(i)) return i;
    }
    for (const i of free) return i;
    return -1;
  };
  for (const c of order) {
    const me = captains[c]!;
    let pick = -1;
    const hunt = huntOf(rng);
    if (hunt === "country") {
      const home = byCountry.get(me.country) ?? [];
      // Among their countrymen, someone near their own level.
      pick = closest(home, me.overall);
    }
    if (pick < 0 && hunt === "strongest") {
      // The best player still free who would have them: within reach of their own level, so a 30 doesn't land a 90.
      const reach = me.overall + 15 + rng() * 15;
      pick = byStrength.find((i) => free.has(i) && others[i]!.overall <= reach) ?? -1;
    }
    if (pick < 0 && (hunt === "similar" || hunt === "country" || hunt === "strongest")) pick = closest([...free].slice(0, 400), me.overall);
    if (pick < 0) pick = anyFree();
    if (pick < 0) break;
    free.delete(pick);
    out[c] = pick;
  }
  return out;
}

/** Partner suggestions for you: a few from your country, a few strong players, a few at random; best first in each. */
export function partnerChoices(pool: readonly Candidate[], country: string, seed: number, perGroup = 6): { label: string; ids: number[] }[] {
  const rng = createRng((seed ^ 0x9a27) >>> 0);
  const home = pool.filter((p) => p.country === country).sort((a, b) => b.overall - a.overall);
  // From your country: some of the best, and a couple at random.
  const homePick = [...home.slice(0, Math.ceil(perGroup / 2)), ...shuffle(home.slice(Math.ceil(perGroup / 2)), rng).slice(0, Math.floor(perGroup / 2))];
  // Strong players: anyone not already suggested (so mostly from elsewhere).
  const homeIds = new Set(homePick.map((p) => p.id));
  const strong = shuffle(pool.filter((p) => p.overall >= 70 && !homeIds.has(p.id)), rng).slice(0, perGroup).sort((a, b) => b.overall - a.overall);
  const taken = new Set([...homePick, ...strong].map((p) => p.id));
  const random = shuffle(pool.filter((p) => !taken.has(p.id)), rng).slice(0, perGroup);
  return [
    { label: "From your country", ids: homePick.map((p) => p.id) },
    { label: "Strong players", ids: strong.map((p) => p.id) },
    { label: "Anyone", ids: random.map((p) => p.id) },
  ].filter((g) => g.ids.length > 0);
}

function shuffle<T>(xs: readonly T[], rng: () => number): T[] {
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
