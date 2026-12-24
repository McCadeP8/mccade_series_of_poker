import { Menu } from "./Menu";
import { careerOf, DEFAULT_PROFILE, fullName, plateStyle, profileById, updateCareer, type Profile } from "./profiles";
import { recordHand, type HandGrid } from "../career/analytics";
import { gridOf, handRow, rowGame, type HandRow } from "../career/handRows";
import { loadEventHands, saveEventHands } from "../career/handStore";
import { loadSessions, saveSession, sessionHandsKey } from "../career/userSessions";
import { careerNotesKey, notesFor, noteOn, saveNote } from "./notes";
import type { WorldStart } from "./Series";
import { bankrollIn, loadWorld, saveWorld, settle, worldEvents, type World } from "../series/store";
import { highlightsFrom, mergeHighlights, type Highlights } from "../series/review";
import { currentWorld, drawForTable, flushWorld, kick, openWorld, patchWorld, setHeroClock, startCatcher } from "../series/catcher";
import { isStandIn, standIn, tableHorizon } from "../series/draw";
import { seriesTimeAt, seriesTimeOf, timesOf } from "../series/world";
import { createPortal } from "react-dom";
import { cantAfford, FIRST_SERIES_YEAR, finishEvent, payEntry, pendingEvent, pendingOf, resultKey, seriesDate, type CalendarEvent, type ReEntryChoice } from "../career/career";
import type { EventDef } from "../events/library";
import eventsCsv from "../../data/events/events.csv?raw";
import structuresCsv from "../../data/events/structures.csv?raw";
import headsUpCsv from "../../data/events/heads_up.csv?raw";
import localEventsCsv from "../../data/events/local_events.csv?raw";
import localStructuresCsv from "../../data/events/local_structures.csv?raw";
import { gridHoleCards, sortDrawCards, sortHoleCards, sortStudCards } from "./sortCards";
import { bestHighFive, describeLow, isDrawGame } from "../engine/games";
import { discards } from "../engine/hand";
import { acesHigh, describeDraw, DRAW_NAMES, drawRounds, drawStreetName, isSplitDraw, type DrawGame } from "../engine/draw";
import { isStud, isStudLow, isUpCard } from "../engine/stud";
import { eventOptions as libraryEventOptions, isLocalEvent, isTagTeam, parseCsv, PLAYABLE_GAMES, readLibrary } from "../events/library";
import { estimatedCashLevel } from "../events/cashing";
import { quickGameOptions, type QuickGameDef, type QuickGameSetup } from "../events/quickGames";
import { recordAffinities, shrunkBb100, withChoicePrefs, type GameRecord } from "../game/dealersChoice";
import { Rules } from "./Rules";
import { ChampionScreen } from "./ChampionScreen";
import { Confetti, CountUp } from "./celebrate";
import { ruleIdFor } from "./rulesText";
import { blindsFor, fieldGames, kindOf, mixGameName, mixShortName, normalizeRotation, rotationNext, rotationPosition, rotationView } from "../game/mixed";
import { drawTeams, memberOf } from "../players/teams";
import { PartnerPicker } from "./PartnerPicker";
import { playedBlinds, TAG_REASON_TEXT } from "../game/tagTeam";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { loadPlayerPool } from "../players/pool";
import { drawField, fieldToughness, type Quality } from "../players/field";
import { readOption, readQuality, saveOption, saveQuality, type OptionName } from "./options";
import { OptionsPanel } from "./OptionsPanel";
import type { Player } from "../players/createPlayer";
import { isExpertIn, playSkills, SPECIALTY_NAMES, specialtyOf } from "../players/expertise";
import type { GameKind } from "../engine/games";
import { countryCode } from "../players/names";
import { CardView, RANK_LABEL, SUIT_SYMBOL } from "./CardView";
import { Blackjack, type BlackjackSetup } from "./Blackjack";
import { BlackjackTournament } from "./BlackjackTournament";
import { PlayerCard, STATS } from "./PlayerCard";
import { FinishScreen } from "./FinishScreen";
import { Structure, tiers } from "./Structure";
import { Bracket } from "./Bracket";
import { setSoundOn, sound, unlockOnGesture } from "./sound";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { bankAfter, formatBank, TIME_BANK_MS, TURN_DELAY_MS, turnClock } from "../game/clock";
import { HandViewer } from "./HandViewer";
import { Leaderboard, type LeaderBase, type LeaderDetail } from "./Leaderboard";

/** The leaderboard's ICM column is worked out from every stack: only for fields this small. */
const ICM_LEADERBOARD_UP_TO = 60;
import { summarize } from "../bots/skillStats";
import { StatTracker } from "../bots/skillStats";
import { legalActions, passiveAction, potTotal, type Action, type ActionRecord, type LegalActions } from "../engine/betting";
import { buildPots } from "../engine/pots";
import type { Card } from "../engine/cards";
import { combineLogs, describeShown, positionNames, variantOf } from "../engine/handLog";
import { icmEquities } from "../engine/icm";
import { bestFive, describeHand, type HandRank } from "../engine/handRank";
import { createRng, randomSeed } from "../engine/rng";
import { chipsFor, chipsForStack, chipsInBb, money } from "./chips";
import { structureDays } from "../series/structureDays";
import { buttonSpot, pointOnTable, seatAngle, tableGeometry, tableInsets } from "./tableGeometry";
import {
  currentLevel,
  handsLeftAtLevel,
  levelTimeLeft,
  handOverhead,
  isSessionOver,
  nextLevel,
  placeOf,
  prizeFor,
  seatsWithChips,
  tableSeatToAct,
  type Session,
  levelStartMs,
  levelNumberAt,
  type BlindLevel,
} from "../game/session";
import { flightClock, flightLateReg, flightLevels, dayEndsPlan,
  actAt,
  activeTables,
  canDeal,
  dealAt,
  BIG_EVENT,
  EIGHTEEN_PLAYER,
  LATE_REG_EVENT,
  totalEntries,
  type TournamentOptions,
  icmStacks,
  newTournament,
  clockText,
  playerToAct,
  playersLeft as playersLeftIn,
  tableOf,
  tableView,
  latestEntry,
  hasDays,
  parseDays,
  splitFlights,
  laneLevels,
  laneLateReg,
  laneName,
  canReEnter,
  entriesOf,
  reEnter,
  heroEntersLate,
  tournamentClock,
  pendingEntryMs,
  tourInfo,
  isTournamentOver,
  type TourEvent,
  type Tournament,
  bracketStages,
  roundName,
  matchAt,
  matchLabel,
  seatedPerson,
  requestTag,
  handGameAt,
  nextChooser,
  autoCall,
  rotationIndex,
} from "../game/tournament";
import { trackFromLog } from "../bots/skillStats";
import { rushed, type FieldInit, type Progress } from "../game/offscreen";
import { tourRunner } from "../game/tourRunner";
import { clearSave, readSave, writeSave } from "../game/save";
import type { BotStats } from "../bots/skillStats";
import type { HandLog } from "../engine/handLog";
import { usePhone } from "./phone";

/** You, as a person: every entry of yours has this `person` (your first entry is player 0). */
const HERO_PERSON = 0;
/** You: chosen on the menu (`chooseHero`); McCade by default. */
let HERO_PLAYER: Profile = DEFAULT_PROFILE;
let HERO_PROFILE = { name: fullName(DEFAULT_PROFILE), country: DEFAULT_PROFILE.country };

/** Your colours, for your player card. */
let HERO_COLORS = { main: DEFAULT_PROFILE.primary, accent: DEFAULT_PROFILE.secondary };

/** Tag Team: the partner you chose (person `entries`, see `drawTeams`); null until you pick one. */
let HERO_PARTNER: Player | null = null;
/** Tag Team: your share of the buy-in and of any prize (split evenly with your partner). */
const heroShare = (e: Pick<EventDef, "game"> | null) => (e && isTagTeam(e) ? 0.5 : 1);

/**
 * Display options, remembered between visits:
 * See Skill - click an opponent to see their skills (on for now, for testing).
 * See Stats - click any player, you included, to see their stats in this tournament.
 * Chip Mode - chips on the table with no amount labels; off shows amounts instead of chips.
 * BB Mode - every amount in big blinds (to one decimal), and bets are entered in big blinds.
 * 4-Color - a four-colour deck: spades black, hearts red, diamonds blue, clubs green.
 * Sort Cards - your hole cards higher first, and from the turn the one that plays first, the idle one lower (`sortCards.ts`).
 */
/** Sort Cards: how long a card takes to land when dealt (the deal-in animation), before your two are sorted. */
const DEAL_LAND_MS = 450;
/** Sort Cards: from the turn, the cards move once the new board card has landed. */
const SORT_AFTER_BOARD_MS = 800;
/** Bots act on screen this fast (ms, from-to); their full think time is still charged to the clocks. */
const BOT_SHOWN_MS = [250, 750] as const;
/** Bet size buttons, as shares of the pot (a third is a true third). */
const POT_PRESETS: [string, number][] = [["25%", 0.25], ["33%", 1 / 3], ["50%", 0.5], ["75%", 0.75], ["100%", 1]];
/** All-in runout pacing, in milliseconds. */
const RUNOUT = { allInPause: 5000, betweenFlopCards: 1000, beforeTurn: 5000, beforeRiver: 8000, afterRiver: 1500 };
/** Stud's all-in runout: each street dealt round the players in turn, the wait growing to seventh street. */
const STUD_RUNOUT = { allInPause: 4000, beforeStreet: [0, 0, 0, 0, 3500, 4500, 6000, 8000], afterSeventh: 1500 };
/** Stud: cards each player holds once a street is dealt. */
const STUD_CARDS: Partial<Record<string, number>> = { third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
const BOARD_CARDS = { preflop: 0, flop: 3, turn: 4, river: 5, third: 0, fourth: 0, fifth: 0, sixth: 0, seventh: 0 } as const;
/** Dealing: the gap between cards going out, in ms. */
const DEAL_STEP = 150;
/** Board cards: the burn goes first, then each card this long after the last. */
const BURN_LEAD = 350;
const BOARD_STEP = 260;
/** How long the pot takes to be pushed to the winner. */
const AWARD_DELAY = 350;

/** How long a finished hand stays on screen before the next is dealt. */
const NEXT_HAND_DELAY = 2500;

/**
 * How amounts read. BB Mode: big blinds to one decimal ("12.5 BB"). Otherwise
 * Chip Mode shows chip counts ("1,500") and the default shows money ("$1,500").
 * Set by the game on each render.
 */
let chipMode = false;
let bbMode = false;
let currentBb = 10;
const inBb = (amount: number, bb = currentBb) => `${Number((amount / bb).toFixed(1)).toLocaleString("en-US")} BB`;
const chips = (amount: number) => (bbMode ? inBb(amount) : plain(amount));
/**
 * Amounts that BB Mode leaves alone: blinds and antes (a level in big blinds is always "0.5 / 1"),
 * the structure sheet, and standings or summaries spanning many levels (one level's big blind would mislead).
 */
const plain = (amount: number) => (chipMode ? amount.toLocaleString("en-US") : money(amount));

const CHIP_NAMES: Record<string, string> = { darkgreen: "dark green" };

/**
 * An amount drawn as chips: one chip per colour, with the number on it saying
 * how many of that chip there are. A red chip marked 10 is ten $5 chips.
 */
function ChipStack({ amount, asStack }: { amount: number; asStack?: boolean }) {
  // Chip Mode off: no chips anywhere, just the dollar amount.
  if (!chipMode) return amount > 0 ? <span className={`amount-tag${asStack ? " amount-stack" : ""}`}>{chips(amount)}</span> : null;
  // In BB Mode each chip counts big blinds: 100 BB is four green (25 BB) chips.
  const piles = bbMode ? chipsInBb(amount / currentBb, asStack) : asStack ? chipsForStack(amount) : chipsFor(amount);
  if (piles.length === 0) return null;
  const spoken = piles.map((pile) => `${pile.count} ${CHIP_NAMES[pile.color] ?? pile.color}`).join(", ");
  return (
    <span className="chip-stack" role="img" aria-label={`Chips: ${spoken}`}>
      {piles.map((pile) => (
        <span
          key={pile.color}
          className={`chip chip-${pile.color}${pile.count > 99 ? " chip-many" : ""}`}
          data-value={bbMode ? `${Number((pile.count * pile.value).toFixed(1))} BB` : chips(pile.count * pile.value)}
        >
          {pile.count}
        </span>
      ))}
    </span>
  );
}

interface LogLine {
  key: string;
  text: string;
  kind?: "hand" | "street" | "win";
  /** How long the turn took, e.g. "4.2s". */
  took?: string;
  /** On a hand heading: which hand, to open it in the viewer. */
  hand?: number;
}

const cardText = (card: Card) => `${RANK_LABEL[card.rank] ?? card.rank}${SUIT_SYMBOL[card.suit]}`;

/** The log lines for the session's current hand, headed "Hand N". */
function handLogLines(session: Session, withResult = true): LogLine[] {
  const hand = session.hand;
  if (!hand) return [];
  const n = session.handNumber;
  // "Hand 1.14 · 0:42:10–0:43:55": table 1's 14th hand, dealt and ended on the tournament clock.
  const times = session.handStartMs !== undefined ? ` · ${clockText(session.handStartMs)}${session.result ? `–${clockText(session.clockMs)}` : ""}` : "";
  const lines: LogLine[] = [{ key: `h${n}`, text: `Hand ${session.handLabel ?? n}${times}`, kind: "hand", hand: n }];
  const positions = positionNames(hand.betting.players.length, hand.betting.button, hand.config.game === "shortDeck");
  const nameOf = (seat: number) => session.players[session.seats[seat]!]!.name;
  // Stud has no blinds or fixed positions: who acts first goes by the cards.
  const who = (seat: number) => (isStud(hand.config.game) ? nameOf(seat) : `${positions[seat]} ${nameOf(seat)}`);
  let street = "";
  const drawGame = isDrawGame(hand.config.game);
  // Draw games have no flop: each betting round after the first follows a draw.
  const streetName = (s: string) =>
    drawGame ? drawStreetName(drawRounds(hand.config.game as DrawGame), s) : s[0]!.toUpperCase() + s.slice(1);
  hand.betting.log.forEach((record, index) => {
    if (record.street !== street) {
      street = record.street;
      lines.push({ key: `${n}s${index}`, text: streetName(street), kind: "street" });
    }
    const took = session.turnMs[index];
    lines.push({ key: `${n}a${index}`, text: `${who(record.seat)}: ${actionText(record, hand.config.game)}`, took: took ? `${(took / 1000).toFixed(1)}s` : undefined });
  });
  const result = withResult ? session.result : null;
  if (result) {
    // The board as it ran out, when the hand got that far.
    if (hand.board2) {
      lines.push({ key: `${n}b`, text: `Board 1: ${hand.board.map(cardText).join(" ")}` });
      lines.push({ key: `${n}b2`, text: `Board 2: ${hand.board2.map(cardText).join(" ")}` });
    } else if (hand.board.length > 0) lines.push({ key: `${n}b`, text: `Board: ${hand.board.map(cardText).join(" ")}` });
    lines.push({ key: `${n}r`, text: "Result", kind: "street" });
    // Two boards: each board's hands, then each pot's halves.
    if (hand.board2 && result.ranks2) {
      if (hand.betting.status === "showdown") {
        ([hand.board, hand.board2] as const).forEach((board, b) => {
          const ranks = b === 0 ? result.ranks : result.ranks2!;
          const winning = new Set(result.pots.flatMap((pot) => (b === 0 ? pot.winners : (pot.winners2 ?? []))));
          hand.betting.players
            .map((p, seat) => ({ seat, rank: ranks[seat] }))
            .filter((x) => !hand.betting.players[x.seat]!.folded && x.rank)
            .sort((x, y) => Number(winning.has(y.seat)) - Number(winning.has(x.seat)) || y.rank!.score - x.rank!.score)
            .forEach(({ seat, rank }) => {
              const five = bestHighFive(hand.config.game ?? "holdem", hand.holeCards[seat]!, board).map(cardText).join(" ");
              const text = `Board ${b + 1}: ${who(seat)} ${winning.has(seat) ? "won with" : "showed"} ${five} (${describeHand(rank!)})`;
              lines.push({ key: `${n}sd${b}-${seat}`, text, kind: winning.has(seat) ? "win" : undefined });
            });
        });
      }
      result.pots.forEach((pot, index) => {
        const label = index === 0 ? "Main pot" : `Side pot ${index}`;
        const second = Math.floor(pot.amount / 2);
        const w1 = pot.winners.map(nameOf).join(" and ");
        const w2 = (pot.winners2 ?? pot.winners).map(nameOf).join(" and ");
        const text = w1 === w2 ? `${label} ${chips(pot.amount)}: ${w1} ${pot.winners.length > 1 ? "split both boards" : "scooped both boards"}` : `${label} ${chips(pot.amount)}: board 1 ${chips(pot.amount - second)} to ${w1}, board 2 ${chips(second)} to ${w2}`;
        lines.push({ key: `${n}p${index}`, text });
      });
      result.refunds.forEach((amount, seat) => {
        if (amount > 0) lines.push({ key: `${n}u${seat}`, text: `${chips(amount)} uncalled returned to ${nameOf(seat)}` });
      });
      return lines;
    }
    // At a showdown, lay the hands out: each player's best five cards, winners first.
    if (hand.betting.status === "showdown" && (hand.board.length === 5 || isStud(hand.config.game) || drawGame)) {
      // Razz, 2-7 Razz and the low draw games are lows: the lowest score wins (Five Card Draw is a high hand).
      const game = hand.config.game ?? "holdem";
      const razz = isStudLow(game) || (drawGame && game !== "draw5");
      const winning = new Set(result.pots.flatMap((pot) => [...pot.winners, ...(pot.lowWinners ?? [])]));
      const shown = hand.betting.players
        .map((p, seat) => ({ seat, rank: drawGame && game !== "draw5" ? result.lows?.[seat] : result.ranks[seat] }))
        .filter((x) => !hand.betting.players[x.seat]!.folded && x.rank)
        .sort((x, y) => Number(winning.has(y.seat)) - Number(winning.has(x.seat)) || (razz ? result.lows![x.seat]!.score - result.lows![y.seat]!.score : y.rank!.score - x.rank!.score));
      shown.forEach(({ seat, rank }, i) => {
        const low = result.lows?.[seat];
        // Draw hands read top card first ("Q 7 6 3 2"), aces low except in 2-7, Badeucy and Five Card Draw.
        const lowRank = (c: Card) => (c.rank === 14 && !acesHigh(game as DrawGame) ? 1 : c.rank);
        const five = (drawGame ? [...hand.holeCards[seat]!].sort((a, b) => lowRank(b) - lowRank(a)) : razz ? low!.cards : bestHighFive(game, hand.holeCards[seat]!, hand.board)).map(cardText).join(" ");
        const what = describeShown(game, result.ranks[seat], low, result.badugis?.[seat]) ?? "";
        const verb = winning.has(seat) ? "won with" : i > 0 && winning.size > 0 ? "over" : "showed";
        const text = winning.has(seat) ? `${who(seat)} won with ${five} (${what})` : `${verb} ${who(seat)} ${five} (${what})`;
        lines.push({ key: `${n}sd${seat}`, text, kind: winning.has(seat) ? "win" : undefined });
      });
    }
    result.pots.forEach((pot, index) => {
      const names = pot.winners.map(nameOf).join(" and ");
      const label = index === 0 ? "Main pot" : `Side pot ${index}`;
      const verb = pot.winners.length > 1 ? "split by" : "won by";
      if (pot.lowWinners) {
        // Hi-lo: half to the high hand, half to the low (the odd chip goes high).
        const low = Math.floor(pot.amount / 2);
        lines.push({ key: `${n}p${index}`, text: `${label} ${chips(pot.amount)}: ${isSplitDraw(hand.config.game) ? "badugi" : "high"} ${chips(pot.amount - low)} ${verb} ${names}, low ${chips(low)} ${pot.lowWinners.length > 1 ? "split by" : "won by"} ${pot.lowWinners.map(nameOf).join(" and ")}` });
        return;
      }
      lines.push({ key: `${n}p${index}`, text: `${label} ${chips(pot.amount)} ${verb} ${names}` });
    });
    result.refunds.forEach((amount, seat) => {
      if (amount > 0) lines.push({ key: `${n}u${seat}`, text: `${chips(amount)} uncalled returned to ${nameOf(seat)}` });
    });
  }
  return lines;
}

/** The size of an element, kept up to date as the window changes. */
function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

const at = (point: { x: number; y: number }) => ({ left: point.x, top: point.y });

/** Prize money in buy-in units: 1 -> "1 unit", 5.5 -> "5.5 units". */
/** Money: dollars for an event from the library (it has a real buy-in), units for the test events. */
/** Whole dollars, "$1,500" (bounties are paid in cash, whatever the chip display). */
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const units = (amount: number) =>
  LIBRARY_EVENT ? `$${Math.round(amount).toLocaleString("en-US")}` : `${Number(amount.toFixed(2))} ${amount === 1 ? "unit" : "units"}`;

/** Each player's time bank at the start: 10 minutes, or `?bank=<seconds>` in the address (for testing). */
function startingBank(): number {
  const seconds = Number(new URLSearchParams(window.location.search).get("bank"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : TIME_BANK_MS;
}

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th". */
function ordinal(place: number): string {
  const suffix = place % 100 >= 11 && place % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}

/**
 * The event: 8 players start, more register through the first two levels (see
 * `LATE_REG_EVENT`). ?field=10 to 18 in the address instead plays a fixed field
 * with no late registration (for testing the final table quickly).
 */
const FIXED_FIELD = (() => {
  const n = Number(new URLSearchParams(window.location.search).get("field"));
  return Number.isInteger(n) && n >= 10 && n <= 18 ? n : null;
})();
/** ?event=1000 plays the big event: 200 at the start, about 1,000 by the end of late registration. */
const BIG = new URLSearchParams(window.location.search).get("event") === "1000";
/** The event library (`data/events`): McCade's event and structure sheets. */
const LIBRARY = readLibrary(eventsCsv, structuresCsv, headsUpCsv);
/** Quick Tournament's local events (`data/events/local_*.csv`, numbered from 1001): played for fun, never on the series schedule. */
const LOCAL = readLibrary(localEventsCsv, localStructuresCsv);
/** Every event you can sit down in: the series', then the local ones. */
const ALL_EVENTS: readonly EventDef[] = [...LIBRARY.events, ...LOCAL.events];
/** "Event #12 · name" for a series event; a local event is just its name. */
const eventTitle = (e: EventDef) => (isLocalEvent(e) ? e.name : `Event #${e.number} · ${e.name}`);
/** Every event in the sheet for the schedule: the library's details where it has them, "coming soon" otherwise. */
const CALENDAR: CalendarEvent[] = parseCsv(eventsCsv)
  .map((row) => Number(row.event))
  .filter((n) => Number.isInteger(n) && n > 0)
  .map((n) => {
    const e = LIBRARY.events.find((x) => x.number === n);
    return e
      ? { number: n, name: e.name, buyIn: e.buyIn, dayStart: e.dayStart, playable: PLAYABLE_GAMES.has(e.game) && e.levels.length > 0 }
      : { number: n, name: "", buyIn: 0, dayStart: "", playable: false };
  });
/** ?event=2 plays event #2 from the library (any number but 1000, which is the big test event). */
let LIBRARY_EVENT = (() => {
  const n = Number(new URLSearchParams(window.location.search).get("event"));
  return n === 1000 ? null : (ALL_EVENTS.find((e) => e.number === n) ?? null);
})();

/** Who you play as and which event: set by the menu before the table opens. */
/** When you register, on the tournament clock (0: at the start). */
let HERO_ENTRY_MS = 0;

/** Career mode: whose bankroll pays (a saved profile, chosen on the menu); null for test links. */
let CAREER_ID: string | null = null;

/** Your bankroll now, or null outside career mode. */
const careerBankroll = () => (CAREER_ID ? (profileById(CAREER_ID)?.career?.bankroll ?? null) : null);

/** The event as the career records it: number, name, buy-in in dollars, series date. */
const careerEvent = (e: EventDef, profile: Profile) => {
  const c = careerOf(profile);
  return { number: e.number, name: e.name, buyIn: e.buyIn, date: seriesDate(e.dayStart, c.season) || c.today };
};

/** Pays an entry (first or re-entry) from your bankroll. Returns why not, or null once paid. */
function payForEntry(): string | null {
  if (!CAREER_ID || !LIBRARY_EVENT) return null;
  const profile = profileById(CAREER_ID);
  if (!profile) return null;
  const why = cantAfford(careerOf(profile), LIBRARY_EVENT.buyIn * heroShare(LIBRARY_EVENT));
  if (why) return why;
  const event = { ...careerEvent(LIBRARY_EVENT, profile), buyIn: LIBRARY_EVENT.buyIn * heroShare(LIBRARY_EVENT) };
  HERO_PLAYER = updateCareer(CAREER_ID, (c) => payEntry(c, event)) ?? HERO_PLAYER;
  return null;
}

/** Quick Tournament: any event, played for fun; your bankroll and career are left alone. */
let QUICK = false;
/** Quick Game: one endless table (no tournament, no save); null otherwise. */
let QUICK_GAME: { readonly game: QuickGameDef; readonly setup: QuickGameSetup } | null = null;

/** Sits you at a Quick Game: the game and your choices for it. */
function chooseQuickGame(profile: Profile, game: QuickGameDef, setup: QuickGameSetup): void {
  chooseHero(profile, null, 0, true);
  LIBRARY_EVENT = null;
  QUICK_GAME = { game, setup };
}

function chooseHero(profile: Profile, event: EventDef | null, entryMs = 0, quick = false): void {
  QUICK = quick;
  QUICK_GAME = null;
  CAREER_ID = !quick && !SKIP_MENU && profileById(profile.id) && profile.id !== DEFAULT_PROFILE.id ? profile.id : null;
  HERO_ENTRY_MS = entryMs;
  HERO_PLAYER = profile;
  HERO_PARTNER = null;
  HERO_PROFILE = { name: fullName(profile), country: profile.country };
  HERO_COLORS = { main: profile.primary, accent: profile.secondary };
  if (event) LIBRARY_EVENT = event;
}

/**
 * A saved event (build step 18): everything needed to sit back down exactly
 * where you were. Written at the end of every hand you play.
 */
export interface SavedGame {
  readonly version: 1;
  readonly savedAt: number;
  readonly profile: Profile;
  /** The library event, or null for the built-in test events. */
  readonly eventNumber: number | null;
  readonly eventName: string;
  readonly entryMs: number;
  readonly quality: Quality;
  /** Quick Tournament: played outside your career (no buy-in, no result). */
  readonly quick?: boolean;
  readonly seed: number;
  /** Opponents by pool id (the pool is the same file every visit). */
  readonly opponentIds: readonly number[];
  readonly tour: Tournament;
  readonly banks: readonly number[];
  readonly seen: Map<string | number, BotStats>;
  readonly whole: Map<string | number, BotStats>;
  /** Your stats by entry (absent in older saves). */
  readonly entries?: Map<string | number, BotStats>;
  readonly counted: Set<number>;
  readonly liveCounted: Set<number>;
  readonly met: Set<number>;
  readonly feed: readonly { hand: number; lines: LogLine[] }[];
  readonly declinedReEntry: boolean;
  /** Your starting hands so far (absent in saves from before analytics). */
  readonly grid?: HandGrid;
  readonly rows?: readonly HandRow[];
  readonly reEntryChoices?: readonly ReEntryChoice[];
  /** The other tables' hands worth remembering while you played (for the event's review). */
  readonly highlights?: Highlights;
}

/** The saved event, if there is one this build can resume. */
export async function loadSavedGame(): Promise<SavedGame | null> {
  const saved = await readSave<SavedGame>();
  if (!saved || saved.version !== 1 || !saved.tour) return null;
  if (saved.eventNumber !== null && !ALL_EVENTS.some((e) => e.number === saved.eventNumber)) return null;
  return saved;
}

/**
 * Test options in the address (?event=, ?field=, ?autopilot ...) skip the menu
 * and go straight to a table, so test links keep working.
 */
export const SKIP_MENU = (() => {
  const params = new URLSearchParams(window.location.search);
  return ["event", "field", "autopilot", "seed", "days", "flights", "max", "table", "quality", "bank", "sounds"].some((k) => params.has(k));
})();
if (LOCAL.problems.length > 0) console.warn(`Local events: ${LOCAL.problems.join("\n")}`);
if (LIBRARY.problems.length > 0) console.warn(`Event library: ${LIBRARY.problems.length} problems\n${LIBRARY.problems.join("\n")}`);
/** ?days=2,2 sets how many levels each day plays (testing; Day 1 must last until late registration closes). */
/** The event table colours, each one colour throughout. Every final table is the championship gold instead. */
const TABLE_COLORS = ["blue", "green", "red", "purple", "yellow", "white", "black"] as const;
/** ?table=green (any of TABLE_COLORS) sets the table colour; otherwise each event has its own, from its seed. */
const TABLE_COLOR = (() => {
  const c = new URLSearchParams(window.location.search).get("table");
  return (TABLE_COLORS as readonly string[]).includes(c ?? "") ? c! : null;
})();
const colorFor = (t: Tournament) => t.options.tableColor ?? TABLE_COLOR ?? TABLE_COLORS[(t.options.seed >>> 0) % TABLE_COLORS.length]!;

/** ?max=6 sets the table max (2 to 10 seats a table; default 9): six-max, eight-handed high rollers, heads-up events. */
const TABLE_MAX = (() => {
  const n = Number(new URLSearchParams(window.location.search).get("max"));
  return Number.isInteger(n) && n >= 2 && n <= 10 ? n : null;
})();
/** ?flights=3 plays Day 1 as three starting flights (1A, 1B, 1C); &flight=B puts you in 1B (default A). */
const FLIGHTS = (() => {
  const params = new URLSearchParams(window.location.search);
  const count = Number(params.get("flights"));
  if (!Number.isInteger(count) || count < 2 || count > 8) return null;
  const letter = (params.get("flight") ?? "A").toUpperCase();
  const yours = Math.min(count - 1, Math.max(0, letter.charCodeAt(0) - 65));
  return { count, yours };
})();
/**
 * ?days=2,2 sets the days as in the event sheet: "2,2" is two 2-level days then
 * play to a winner; "2,F5,Winner" ends Day 2 at 5 players left; "3|F9" is
 * whichever comes first. A list without "Winner" gets one added. Day 1 must
 * last until late registration closes.
 */
const DAYS = (() => {
  const raw = new URLSearchParams(window.location.search).get("days");
  if (!raw) return null;
  try {
    return parseDays(/w(inner)?\s*$/i.test(raw) ? raw : `${raw},Winner`);
  } catch {
    return null;
  }
})();
const eventOptions = (seed: number): Omit<TournamentOptions, "names"> => {
  if (QUICK_GAME) return { ...quickGameOptions(QUICK_GAME.game, QUICK_GAME.setup), seed, heroId: HERO_PERSON };
  const base: Omit<TournamentOptions, "names"> = LIBRARY_EVENT
    ? { ...libraryEventOptions(LIBRARY_EVENT), seed, heroId: HERO_PERSON }
    : FIXED_FIELD
      ? { ...EIGHTEEN_PLAYER, playerCount: FIXED_FIELD, seed, heroId: HERO_PERSON }
      : { ...(BIG ? BIG_EVENT : LATE_REG_EVENT), seed, heroId: HERO_PERSON };
  const sized = TABLE_MAX ? { ...base, seatsPerTable: TABLE_MAX } : base;
  const withDays = DAYS ? { ...sized, days: DAYS, dayLevels: undefined } : sized;
  // Flights need days: two by default if the address gives none.
  const withEntry = HERO_ENTRY_MS > 0 ? { ...withDays, heroEntryMs: HERO_ENTRY_MS } : withDays;
  return FLIGHTS ? { ...withEntry, ...(hasDays(withEntry) ? {} : { dayLevels: [10, 10] }), flights: FLIGHTS.count, heroFlight: FLIGHTS.yours } : withEntry;
};
/** Everyone who will play this event, late entrants included: the number of pool players to draw. */
const fieldSize = (seed: number) => totalEntries(eventOptions(seed));

/**
 * Opponent quality: ?quality=very-soft, soft, standard (the default), tough or
 * very-tough shifts the event's own field character (step 12b).
 */
let QUALITY: Quality = readQuality();

/** Opponents for a game: drawn from the saved pool, weighted by the field's toughness; the same ones for the same seed. */
function pickOpponents(pool: readonly Player[], seed: number, count: number): Player[] {
  const event = eventOptions(seed);
  // Tag Team: every entry is two players, paired the way real teams form; yours is the partner you chose.
  if (event.tagTeam && HERO_PARTNER)
    return drawTeams(pool, count + 1, seed, fieldToughness(event.fieldToughness ?? 0, QUALITY), event.buyInDollars ?? 1500, fieldGames(event), { country: HERO_PROFILE.country, partner: HERO_PARTNER });
  // Players also weigh whether they can afford the buy-in, so pricier events draw players for whom it's spending money.
  return drawField(pool, count, seed, fieldToughness(event.fieldToughness ?? 0, QUALITY), event.buyInDollars ?? 1500, fieldGames(event));
}

const nameOf = (p: Player) => `${p.firstName} ${p.lastName}`;

/** The field for the background worker: everyone with the skills they bring to this game. */
const fieldOf = (opponents: readonly Player[], game?: GameKind): FieldInit => ({
  heroId: HERO_PERSON,
  // A stand-in (a person the live series hasn't drawn yet) has no one to play for them: their seat waits.
  field: [null, ...opponents.map((p) => (isStandIn(p) ? null : { skills: playSkills(p, game), tempoId: p.id }))],
});

/** A new tournament: you and the opponents (player ids 1 and up), seated at random over two tables. */
function startTournament(seed: number, opponents: readonly Player[]): Tournament {
  const options = eventOptions(seed);
  // Bots re-enter by their Rebuy skill (you choose on screen).
  const reEntry = options.reEntry ? { ...options.reEntry, skills: [null, ...opponents.map((p) => p.skills)] } : undefined;
  const tagTeam = options.tagTeam ? { tagTeam: { offset: totalEntries(options), members: [null, ...opponents.map(memberOf)] } } : {};
  return newTournament(withChoicePrefs({ ...options, reEntry, ...tagTeam, names: [HERO_PROFILE.name, ...opponents.map(nameOf)] }, [null, ...opponents]));
}

/** A seed from the page address (?seed=123) replays the same game. */
function initialSeed(): number {
  const fromUrl = Number(new URLSearchParams(window.location.search).get("seed"));
  return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : randomSeed();
}

/** The hand a player went out on: kept by the tournament (big fields keep only a few hands per table), else found in the history. */
function outHandOf(session: Session, player: number): HandLog | undefined {
  return session.outHands?.[player] ?? session.history.find((h) => h.players.some((p) => p.tableSeat === player && p.finalStack === 0 && p.startingStack > 0));
}

/** Downloads every finished hand of the game as one JSON file holding the three log tables. */
function saveHandLog(session: Session): void {
  const tables = combineLogs(session.history);
  const file = new Blob([JSON.stringify(tables, null, 1)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `poker-hands-${session.options.seed}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}


function actionText(record: ActionRecord, game?: GameKind): string {
  const allIn = record.allIn ? ", all-in" : "";
  switch (record.type) {
    case "fold":
      return "Fold";
    case "check":
      return "Check";
    case "call":
      return `Call ${chips(record.amount)}${allIn}`;
    case "bet":
      // Stud's third street: the first bet completes the bring-in to the small bet.
      return `${record.street === "third" ? "Complete to" : "Bet"} ${chips(record.to)}${allIn}`;
    case "raise":
      return `Raise to ${chips(record.to)}${allIn}`;
    case "bringIn":
      return `Bring-in ${chips(record.amount)}${allIn}`;
    case "draw":
      // Swap Hold'em's swaps and Pineapple's (and Watermelon's) discards are draws too.
      if (game === "swap") return record.drew === 2 ? "Swaps both cards" : `Swaps the ${record.discard === 1 ? "left" : "right"} card`;
      if (discards(game)) return "Throws a card away";
      return record.drew ? `Draws ${record.drew}` : "Stands pat";
  }
}


function ActionBar({ legal, pot, currentBet, bigBlind, allInTo, limit, complete, onAction }: {
  legal: LegalActions;
  /** Fixed-limit betting: a raise is one size (Stud's open pair: a small or a big bet). */
  limit?: boolean;
  /** Stud's third street, still at the bring-in: a raise completes to the small bet. */
  complete?: boolean;
  /** Your all-in total for the street (in Limit the one raise size is usually less). */
  allInTo: number;
  pot: number;
  /** The highest bet on this street, which a raise goes on top of. */
  currentBet: number;
  bigBlind: number;
  onAction: (action: Action) => void;
}) {
  const [amount, setAmount] = useState(legal.minRaiseTo);
  // In BB Mode bets go in steps of a tenth of a big blind (2.1 BB, not 2.11 BB).
  const step = bbMode ? Math.max(1, Math.round(bigBlind / 10)) : 1;
  const clamp = (value: number) => {
    if (value >= legal.maxRaiseTo) return legal.maxRaiseTo;
    const stepped = Math.round(value / step) * step;
    return Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, stepped));
  };

  // A pot-sized raise: match the bet, then raise by the size of the pot that makes.
  const potRaise = (fraction: number) => clamp(currentBet + fraction * (pot + legal.callAmount));
  const valid = Number.isInteger(amount) && amount >= legal.minRaiseTo && amount <= legal.maxRaiseTo;
  const verb = complete ? "Complete to" : legal.canCheck ? "Bet" : "Raise to";
  // Stud High's open pair: the first bet on fourth street is a small or a big bet, two buttons.
  const twoSizes = limit && legal.canRaise && legal.minRaiseTo < legal.maxRaiseTo && legal.maxRaiseTo < allInTo;
  // Enter in the amount box bets or raises that amount, as if the button were clicked.
  const submitOnEnter = (event: { key: string; preventDefault: () => void }) => {
    if (event.key !== "Enter" || !legal.canRaise) return;
    event.preventDefault();
    onAction({ type: "raise", to: clamp(amount) });
  };

  return (
    <div className="action-bar">
      <div className="action-buttons">
        {/* The Stud bring-in can't fold: bring it in or complete. */}
        {!legal.mustBringIn && <button className="btn btn-fold" onClick={() => onAction({ type: "fold" })}>Fold</button>}
        {legal.canCheck ? (
          <button className="btn btn-call" onClick={() => onAction({ type: "check" })}>Check</button>
        ) : (
          <button className="btn btn-call" onClick={() => onAction({ type: "call" })}>
            {legal.mustBringIn ? "Bring in" : "Call"} {chips(legal.callAmount)}
          </button>
        )}
        {twoSizes ? (
          <>
            <button className="btn btn-raise" onClick={() => onAction({ type: "raise", to: legal.minRaiseTo })}>{verb} {chips(legal.minRaiseTo)}</button>
            <button className="btn btn-raise" onClick={() => onAction({ type: "raise", to: legal.maxRaiseTo })}>{verb} {chips(legal.maxRaiseTo)}</button>
          </>
        ) : legal.canRaise && (
          <button className="btn btn-raise" disabled={!valid} onClick={() => onAction({ type: "raise", to: amount })}>
            {amount >= allInTo ? `All-in ${chips(amount)}` : `${verb} ${chips(amount)}`}
          </button>
        )}
      </div>
      {legal.canRaise && legal.minRaiseTo < legal.maxRaiseTo && !twoSizes && (
        <div className="sizing">
          <div className="presets">
            <button onClick={() => setAmount(legal.minRaiseTo)}>Min</button>
            {POT_PRESETS.map(([label, fraction]) => (
              <button key={label} onClick={() => setAmount(potRaise(fraction))}>{label}</button>
            ))}
            <button onClick={() => setAmount(legal.maxRaiseTo)}>{legal.maxRaiseTo >= allInTo ? "All-in" : "Max"}</button>
          </div>
          <input
            type="range"
            aria-label="Bet size"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={bbMode ? step : Math.max(1, Math.floor(bigBlind / 2))}
            value={amount}
            onChange={(event) => setAmount(clamp(Number(event.target.value)))}
          />
          {!chipMode && !bbMode && <span className="dollar" aria-hidden="true">$</span>}
          {bbMode ? (
            <input
              type="number"
              aria-label="Bet amount in big blinds"
              min={Number((legal.minRaiseTo / bigBlind).toFixed(1))}
              max={Number((legal.maxRaiseTo / bigBlind).toFixed(1))}
              step={0.1}
              value={Number((amount / bigBlind).toFixed(1))}
              onChange={(event) => setAmount(Math.round(Math.round(Number(event.target.value) * 10) * (bigBlind / 10)))}
              onBlur={() => setAmount(clamp(amount))}
              onKeyDown={submitOnEnter}
            />
          ) : (
            <input
              type="number"
              aria-label="Bet amount"
              min={legal.minRaiseTo}
              max={legal.maxRaiseTo}
              value={amount}
              onChange={(event) => setAmount(Math.round(Number(event.target.value)))}
              onBlur={() => setAmount(clamp(amount))}
              onKeyDown={submitOnEnter}
            />
          )}
          {bbMode && <span className="dollar" aria-hidden="true">BB</span>}
        </div>
      )}
    </div>
  );
}

export function App() {
  const [pool, setPool] = useState<Player[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** On the menu, or at the table (each start gets a fresh table). */
  const [playing, setPlaying] = useState<number | null>(SKIP_MENU ? 1 : null);
  /** At a Blackjack table (Quick Game): who, and the table chosen. */
  /** In the Blackjack Tournament: who. */
  const [bjTournament, setBjTournament] = useState<Profile | null>(null);
  const [blackjack, setBlackjack] = useState<{ readonly profile: Profile; readonly setup: BlackjackSetup } | null>(null);
  /** Continuing a saved event: its save, until the table has it. */
  const [resume, setResume] = useState<SavedGame | null>(null);
  /** The saved event offered on the title screen (read again each time the menu opens). */
  const [saved, setSaved] = useState<SavedGame | null>(null);
  /** The save has been read since the menu opened. */
  const [savedReady, setSavedReady] = useState(false);
  /** Registering from the live series: the table the world has ready. */
  const [worldStart, setWorldStart] = useState<WorldStart | null>(null);
  /** Where the menu opens: the title, or the schedule when you come back from an event. */
  const [menuAt, setMenuAt] = useState<"title" | "events" | "quick">("title");
  useEffect(() => {
    if (playing !== null) return;
    let live = true;
    void (async () => {
      let s = await loadSavedGame();
      // Knocked out, but never handed back (the page closed on "You're Out", say): do it now, so the schedule
      // doesn't offer a table you're no longer at.
      if (s && knockedOut(s)) {
        const event = LIBRARY.events.find((e) => e.number === s!.eventNumber);
        const key = careerNotesKey(s.profile.id, s.profile.career?.startedAt);
        const stored = !!event && (await handBack(key, event, s));
        if (stored) clearSave();
        // (Not stored, but the series in memory has it: the save is kept to try again.)
        if (stored || (event && currentWorld(key))) s = null;
      }
      if (!live) return;
      setSaved(s);
      setSavedReady(true);
    })();
    return () => {
      live = false;
      setSavedReady(false);
    };
  }, [playing]);
  useEffect(() => {
    loadPlayerPool().then(setPool, (e: unknown) => setError(String(e)));
  }, []);
  // The Blackjack Tournament (Quick Tournament).
  if (bjTournament)
    return (
      <BlackjackTournament
        hero={{ name: fullName(bjTournament), country: bjTournament.country, colors: { main: bjTournament.primary, accent: bjTournament.secondary } }}
        pool={pool}
        profileId={bjTournament.id}
        notesKey={careerNotesKey(bjTournament.id, bjTournament.career?.startedAt)}
        onQuit={() => {
          setMenuAt("quick");
          setBjTournament(null);
        }}
      />
    );
  // Blackjack (Quick Game): its own table, outside the poker game.
  if (blackjack)
    return (
      <Blackjack
        hero={{ name: fullName(blackjack.profile), country: blackjack.profile.country, colors: { main: blackjack.profile.primary, accent: blackjack.profile.secondary } }}
        pool={pool}
        setup={blackjack.setup}
        profileId={blackjack.profile.id}
        notesKey={careerNotesKey(blackjack.profile.id, blackjack.profile.career?.startedAt)}
        onQuit={() => {
          setMenuAt("title");
          setBlackjack(null);
        }}
      />
    );
  if (playing === null)
    return (
      <Menu
        events={LIBRARY.events}
        localEvents={LOCAL.events}
        calendar={CALENDAR}
        initialScreen={menuAt}
        pool={pool}
        saved={saved}
        savedReady={savedReady}
        onPlay={(profile, start) => {
          // One seat is saved at a time: another profile's is given up to this one, and their event plays on without them.
          if (saved && !saved.quick && saved.profile.id !== profile.id) {
            const event = LIBRARY.events.find((e) => e.number === saved.eventNumber);
            if (event) void handBack(careerNotesKey(saved.profile.id, saved.profile.career?.startedAt), event, saved, false);
          }
          chooseHero(profile, start.event, 0);
          setWorldStart(start);
          setResume(null);
          setPlaying(Date.now());
        }}
        onBlackjackTournament={(profile) => {
          setBjTournament(profile);
          setPlaying(null);
        }}
        onBlackjack={(profile, setup) => {
          setBlackjack({ profile, setup });
          setPlaying(null);
        }}
        onQuickGame={(profile, game, setup, quality) => {
          chooseQuickGame(profile, game, setup);
          QUALITY = quality;
          setWorldStart(null);
          setResume(null);
          setPlaying(Date.now());
        }}
        onContinue={(saved) => {
          chooseHero(saved.profile, ALL_EVENTS.find((e) => e.number === saved.eventNumber) ?? null, saved.entryMs, saved.quick === true);
          QUALITY = saved.quality;
          setWorldStart(null);
          setResume(saved);
          setPlaying(Date.now());
        }}
        onStart={async (profile, event, entryMs, quick) => {
          // A new event replaces any saved one: that seat is given up (its buy-in is not refunded).
          // (A saved quick tournament holds no career seat: it's just replaced.)
          const owner = saved && !saved.quick ? profileById(saved.profile.id) : null;
          const left = owner?.career && saved ? pendingOf(owner.career).find((a) => a.eventNumber === saved.eventNumber) : undefined;
          if (owner && saved && left) {
            const what = `${left.eventName.replace(/\s*\(.*\)$/, "")}`;
            if (!window.confirm(`${fullName(owner)} still has a seat in ${what}. Starting a new event gives that seat up, and its buy-in is not refunded. Go ahead?`)) return;
            // The series takes the event back: your seat folds until it's out, and that finish goes into the career.
            const lib = LIBRARY.events.find((e) => e.number === saved.eventNumber);
            const back = !!lib && (await handBack(careerNotesKey(owner.id, owner.career?.startedAt), lib, saved));
            if (!back) updateCareer(owner.id, (c) => finishEvent(c, { eventNumber: left.eventNumber, place: null, fieldSize: 0, prize: 0, tableMax: 9 }));
          }
          clearSave();
          setSaved(null);
          // The opponents' quality as the Options screen has it now.
          QUALITY = readQuality();
          chooseHero(profile, event, entryMs, quick);
          // Your first buy-in comes off the bankroll as you register.
          const refused = payForEntry();
          if (refused) {
            window.alert(refused);
            return;
          }
          setResume(null);
          setPlaying(Date.now());
        }}
      />
    );
  if (error) return <div className="loading">Could not load the players: {error}</div>;
  if (!pool) return <div className="loading">Shuffling up and dealing…</div>;
  const back = () => {
    setMenuAt(CAREER_ID ? "events" : "title");
    setPlaying(null);
  };
  return (
    <Lobby
      key={playing}
      pool={pool}
      resume={resume}
      worldStart={worldStart}
      onQuit={back}
      onRestart={() => setPlaying(Date.now())}
      onLeave={
        CAREER_ID && LIBRARY_EVENT
          ? (save) => {
              const event = LIBRARY_EVENT!;
              const key = careerNotesKey(HERO_PLAYER.id, HERO_PLAYER.career?.startedAt);
              void handBack(key, event, save).then(async (stored) => {
                // Couldn't be stored: the save stays (as you left it), and is handed back again when the menu next opens.
                if (stored || !knockedOut(save) || !(await writeSave(save))) clearSave();
                setWorldStart(null);
                setResume(null);
                back();
              });
            }
          : undefined
      }
    />
  );
}

/** A game about to start: the seed, the field and the tournament, already run on to your arrival if you register late. */
interface GameStart {
  readonly seed: number;
  readonly opponents: Player[];
  readonly tour: Tournament;
  readonly banks: number[];
  readonly logs: readonly HandLog[];
  /** Continuing a saved event: the trackers, feed and the rest, as they were. */
  readonly restore?: SavedGame;
}

/**
 * Sets up a new event. Registering late, the event plays on without you (in the
 * background worker) until your arrival time, then you're seated.
 */
/**
 * Your table hands its event back to the live series: the tournament and banks
 * (it plays on there), what you did so far (for re-entering and for your result),
 * and the series clock moves to where your table got to.
 */
/** `open`: false leaves whichever career's series is in memory alone (this one is changed in storage). True once it's stored. */
async function handBack(careerKey: string, event: EventDef, save: SavedGame, open = true): Promise<boolean> {
  // Through the world in memory, where the catcher is working on the other events: only this event (and the clock) change.
  if (open && !(await worldLoaded(careerKey))) return false;
  const { tour, banks, highlights: _picked, ...hero } = save;
  const tourPlayers = tour.players.filter((p) => p.person === HERO_PERSON).map((p) => ({ id: p.id, entry: p.entry }));
  const change = (world: World): World => {
    const times = timesOf(event, world.season);
    const ev = world.events[event.number] ?? { number: event.number, seed: save.seed };
    // Handed back already (only storing it had failed): the series has played on since.
    if (ev.heroAlive === false) return world;
    // The review's highlights: the background's, the other tables' while you played, and your own hands.
    const yourHands = tour.tables.flatMap((x) => x.history).filter((h) => h.players.some((p) => p.isHero));
    const highlights = mergeHighlights(ev.highlights, highlightsFrom(yourHands, save.highlights));
    const next = settle({ ...ev, tour, banks: banks.slice(), hero: { ...hero, tourPlayers } as Record<string, unknown>, heroAlive: false, highlights });
    return { ...world, clock: times ? Math.max(world.clock, seriesTimeOf(tour, times)) : world.clock, events: { ...world.events, [event.number]: next } };
  };
  if (currentWorld(careerKey)) {
    patchWorld(careerKey, change);
    const stored = await flushWorld();
    kick();
    return stored;
  }
  const world = await loadWorld(careerKey);
  return !!world && saveWorld(careerKey, change(world));
}

/** A career event's save where you're out, the hand over and no re-entry booked: there is no seat to come back to. */
function knockedOut(s: SavedGame): boolean {
  if (s.quick || s.eventNumber === null) return false;
  const id = latestEntry(s.tour, HERO_PERSON);
  if (id < 0 || s.tour.players[id]!.stack > 0 || pendingEntryMs(s.tour, HERO_PERSON) !== null) return false;
  const at = tableOf(s.tour, id);
  const table = at === null ? undefined : s.tour.tables[at];
  return !table?.hand || !!table.result;
}

/** This career's series in memory (loading it if need be), with the catcher playing its other events on. */
async function worldLoaded(careerKey: string, pool?: readonly Player[]): Promise<boolean> {
  if (!currentWorld(careerKey)) {
    const w = await loadWorld(careerKey);
    if (!w) return false;
    if (!currentWorld(careerKey)) openWorld(careerKey, w);
  }
  if (pool) startCatcher({ careerKey, playable: worldEvents(LIBRARY.events), pool, byId: new Map(pool.map((p) => [p.id, p])) });
  return true;
}

function Lobby({
  pool,
  resume,
  worldStart,
  onQuit,
  onRestart,
  onLeave,
}: {
  pool: readonly Player[];
  resume: SavedGame | null;
  worldStart: WorldStart | null;
  onQuit: () => void;
  onRestart: () => void;
  onLeave?: (save: SavedGame) => void;
}) {
  const [start, setStart] = useState<GameStart | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [waitFor] = useState(() => HERO_ENTRY_MS);
  /** Tag Team, a new event off the menu: you pick your partner before the field is drawn. */
  const needsPartner = !worldStart && !resume && !!LIBRARY_EVENT && isTagTeam(LIBRARY_EVENT);
  const [partner, setPartner] = useState<Player | null>(HERO_PARTNER);
  useEffect(() => {
    if (needsPartner && !partner) return;
    let cancelled = false;
    // The live series: the world's tournament (you registered), its field, and your part so far.
    if (worldStart) {
      const { tour: t, opponents, banks } = worldStart;
      const seed = t.options.seed;
      const restore = worldStart.hero ? ({ ...(worldStart.hero as object), tour: t, banks } as unknown as SavedGame) : undefined;
      const runner = tourRunner();
      runner.setField(fieldOf(opponents, t.options.game), seed);
      const seat = (tour: Tournament, after: number[], logs: readonly HandLog[]) => {
        const hero = latestEntry(tour, HERO_PERSON);
        const at = hero < 0 ? null : tableOf(tour, hero);
        setStart({ seed, opponents, tour: at !== null && canDeal(tour, at) ? dealAt(tour, at) : tour, banks: after, logs, restore });
      };
      if (pendingEntryMs(t, HERO_PERSON) === null) {
        seat(t, banks, []);
        return;
      }
      setProgress({ playersLeft: t.players.length, entries: t.players.length, handsDealt: 0 });
      void runner
        .run({ kind: "wait", tour: t, banks }, (p) => !cancelled && setProgress(p))
        .then(({ tour, banks: after, logs }) => !cancelled && seat(tour, after, logs));
      return () => {
        cancelled = true;
      };
    }
    if (resume) {
      const byId = new Map(pool.map((p) => [p.id, p]));
      // (0: a person the live series hadn't drawn yet.)
      const opponents = resume.opponentIds.map((id) => (id === 0 && pool[0] ? standIn(pool[0]) : byId.get(id)!));
      if (opponents.every(Boolean)) {
        setStart({ seed: resume.seed, opponents, tour: resume.tour, banks: resume.banks.slice(), logs: [], restore: resume });
        return;
      }
    }
    const seed = initialSeed();
    const opponents = pickOpponents(pool, seed, fieldSize(seed) - 1);
    const t = startTournament(seed, opponents);
    const banks = Array.from({ length: fieldSize(seed) }, () => startingBank());
    if (!heroEntersLate(t.options)) {
      setStart({ seed, opponents, tour: dealAt(t, tableOf(t, HERO_PERSON)!), banks, logs: [] });
      return;
    }
    const runner = tourRunner();
    runner.setField(fieldOf(opponents, t.options.game), seed);
    setProgress({ playersLeft: t.players.length, entries: t.players.length, handsDealt: 0 });
    void runner
      .run({ kind: "wait", tour: t, banks }, (p) => !cancelled && setProgress(p))
      .then(({ tour, banks: after, logs }) => {
        if (cancelled) return;
        const hero = latestEntry(tour, HERO_PERSON);
        const at = hero < 0 ? null : tableOf(tour, hero);
        setStart({ seed, opponents, tour: at !== null && canDeal(tour, at) ? dealAt(tour, at) : tour, banks: after, logs });
      });
    return () => {
      cancelled = true;
    };
  }, [pool, partner]);
  if (start) return <Game pool={pool} start={start} onQuit={onQuit} onRestart={onRestart} onLeave={onLeave} />;
  if (needsPartner && !partner)
    return (
      <PartnerPicker
        candidates={pool}
        country={HERO_PROFILE.country}
        seed={HERO_PLAYER.id.length * 7919 + (LIBRARY_EVENT?.number ?? 0)}
        seeSkill={readOption("seeSkill")}
        eventName={LIBRARY_EVENT!.name}
        onPick={(p) => {
          HERO_PARTNER = p;
          setPartner(p);
        }}
        onCancel={onQuit}
      />
    );
  return (
    <div className="loading late-wait">
      <div className="player-card moment playing-out" role="status" aria-label="Registering late">
        <div className="moment-title">Registering late</div>
        <p className="moment-text">
          The event is under way without you. You take your seat {clockText(waitFor)} in.
        </p>
        <WaitBar progress={progress} target={waitFor} />
        <button className="btn btn-call" onClick={onQuit}>Back to the menu</button>
      </div>
    </div>
  );
}

/**
 * Tag Team: who of your team is in the seat, whether each of you has played a
 * round of blinds (owed before registration closes), and the button to tag.
 */
function TagBar({
  team,
  seat,
  heroSeated,
  registrationOpen,
  lastTag,
  clockMs,
  onTag,
}: {
  team: NonNullable<Session["players"][number]["team"]>;
  seat: NonNullable<Tournament["players"][number]["team"]>;
  heroSeated: boolean;
  registrationOpen: boolean;
  lastTag: string | null;
  clockMs: number;
  onTag: () => void;
}) {
  const partner = heroSeated ? team.behind : team.playing;
  const first = partner.split(" ")[0] ?? partner;
  const youM = heroSeated ? seat.playing : seat.playing === 0 ? 1 : 0;
  const partnerM = youM === 0 ? 1 : 0;
  const stint = Math.max(0, clockMs - seat.sinceMs);
  const mins = Math.floor(stint / 60_000);
  const stintText = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  const tick = (ok: boolean) => (ok ? "played ✓" : "still to play");
  return (
    <div className="tag-bar" role="group" aria-label="Your tag team">
      <div className="tag-bar-who">
        <b>{heroSeated ? "You're in the seat" : `${partner} is playing`}</b> · {stintText}
        {registrationOpen && (
          <span className="tag-bar-blinds" title="Each teammate must play a round of blinds before registration closes">
            {" "}· Round of blinds: you {tick(playedBlinds(seat, youM as 0 | 1))}, {first} {tick(playedBlinds(seat, partnerM as 0 | 1))}
          </span>
        )}
        {lastTag && <div className="tag-bar-last">{lastTag}</div>}
      </div>
      <button className={`btn ${seat.request ? "btn-check" : "btn-raise"}`} onClick={onTag} title="Takes effect at your next hand">
        {seat.request ? "Tagging at the next hand · undo" : heroSeated ? `Tag ${first} in` : "Tag back in"}
      </button>
    </div>
  );
}

/** How far the event has run towards your sit-down time: the clock, the level and the field so far. */
function WaitBar({ progress, target }: { progress: Progress | null; target: number }) {
  const [from] = useState(() => progress?.clockMs ?? 0);
  const now = progress?.clockMs ?? from;
  const share = target > from ? Math.min(1, Math.max(0, (now - from) / (target - from))) : 1;
  const levels = LIBRARY_EVENT ? LIBRARY_EVENT.levels : null;
  const level = levels ? levelNumberAt({ levels }, now) + 1 : null;
  return (
    <div className="wait-progress">
      <div className="playing-out-bar">
        <div style={{ width: `${Math.round(100 * share)}%`, transition: "width 0.3s" }} />
      </div>
      <div className="wait-progress-text">
        <b>{Math.round(100 * share)}%</b> · clock {clockText(now)} of {clockText(target)}
        {level !== null && ` · Level ${level}`}
        {progress && ` · ${progress.entries.toLocaleString()} entries · ${progress.playersLeft.toLocaleString()} left · ${progress.handsDealt.toLocaleString()} hands`}
      </div>
    </div>
  );
}

function Game({
  pool,
  start,
  onQuit,
  onRestart,
  onLeave,
}: {
  pool: readonly Player[];
  start: GameStart;
  onQuit: () => void;
  onRestart: () => void;
  /** The live series: you're done at this table for now (out, out of time, or the event's over); the event goes back to the world. */
  onLeave?: (save: SavedGame) => void;
}) {
  /** Playing an event of the live series: entries are made on the schedule, and the event plays on there after you leave. */
  const inWorld = !!onLeave;
  // In the live series, the other events catch up in the background while you play, chasing your table's clock.
  const worldKey = inWorld && CAREER_ID ? careerNotesKey(HERO_PLAYER.id, HERO_PLAYER.career?.startedAt) : null;
  useEffect(() => {
    if (worldKey) void worldLoaded(worldKey, pool);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worldKey]);
  const [seed, setSeed] = useState(start.seed);
  const [opponents, setOpponents] = useState(start.opponents);
  const opponentNames = useMemo(() => opponents.map(nameOf), [opponents]);
  // Time banks by player id: 30 s free each turn (the shot clock), then the bank runs (2 minutes a day; see clock.ts).
  // A ref, because the other table's bots spend theirs while the tournament runs on.
  const banksRef = useRef<number[]>(start.banks.slice());
  const restore = start.restore;
  const botRng = useRef(createRng(seed ^ 0x9e3779b9));
  // Stats: what you've seen (hands at your table) and everyone's whole tournament.
  const tracker = useRef(new StatTracker(restore?.seen));
  /** Your stats by entry (player id), so each re-entry has its own result. */
  const entryTracker = useRef(new StatTracker(restore?.entries));
  const fullTracker = useRef(new StatTracker(restore?.whole));
  /** Other tables' hands already counted into the whole-tournament stats, by hand number. */
  const counted = useRef(restore?.counted ?? new Set<number>());

  // The tables you aren't watching run in a background worker (`src/game/tourWorker.ts`):
  // between your hands they catch up to your table's clock; once you're out they play to the end.
  const runner = tourRunner();
  const fieldFor = useRef<readonly Player[] | null>(null);
  if (fieldFor.current !== opponents) {
    fieldFor.current = opponents;
    const init: FieldInit = fieldOf(opponents, start.tour.options.game);
    runner.setField(init, seed);
  }
  const poolById = useMemo(() => new Map(pool.map((p) => [p.id, p])), [pool]);
  /**
   * The live series: before the background runs your event on, everyone due to sit down
   * in it through the end of its day is drawn (from the players free in the series), and
   * those out for good are freed for the other events.
   */
  const withDrawn = (t: Tournament): Tournament => {
    const w = worldKey ? currentWorld(worldKey) : null;
    const times = w && LIBRARY_EVENT ? timesOf(LIBRARY_EVENT, w.season) : null;
    if (!worldKey || !LIBRARY_EVENT || !times) return t;
    const drawn = drawForTable(worldKey, LIBRARY_EVENT, t, tableHorizon(t, times), pool, poolById);
    if (!drawn) return t;
    const next = drawn.field.map((id) => poolById.get(id) ?? standIn(pool[0]!));
    if (next.length !== opponents.length || next.some((p, i) => p.id !== opponents[i]?.id)) {
      fieldFor.current = next;
      runner.setField(fieldOf(next, t.options.game), seed);
      setOpponents(next);
    }
    return drawn.tour;
  };
  /** Bumped by a new game, so a job still running for the old one is ignored. */
  const generation = useRef(0);
  /** The rest of the event being played out after you're done: how far it has got. */
  const [playingOut, setPlayingOut] = useState<Progress | null>(null);
  /** Your flight's day is over and the other flights are playing theirs (on their own dates) before the next day. */
  const [flightWait, setFlightWait] = useState<Progress | null>(null);

  const [tour, setTourState] = useState(start.tour);
  // Dealer's Choice: the game you call on your turn. Kept apart and merged into the tournament, so a hand
  // finished from an older copy of it can't drop your call.
  const [heroPick, setHeroPick] = useState<number | undefined>(start.tour.heroPick);
  useEffect(() => {
    if (tour.options.dealersChoice && tour.heroPick !== heroPick) setTourState((t) => ({ ...t, heroPick }));
  }, [tour, heroPick]);
  // Dealer's Choice: your results in each game from your recorded hands (Career Mode: your career's; a Quick
  // Tournament: every hand you've recorded), so Auto and the recommendation lean to the games you do well in.
  const [callRecords, setCallRecords] = useState<ReadonlyMap<string, GameRecord> | null>(null);
  const dealersChoiceEvent = !!start.tour.options.dealersChoice;
  useEffect(() => {
    if (!dealersChoiceEvent) return;
    let live = true;
    const career = careerOf(HERO_PLAYER);
    const keys = [...career.results.map(resultKey), ...(inWorld ? [] : loadSessions(HERO_PLAYER.id).map((x) => sessionHandsKey(x.id)))];
    void Promise.all(keys.map((k) => loadEventHands(HERO_PLAYER.id, k))).then((lists) => {
      if (!live) return;
      const records = new Map<string, { hands: number; bbWon: number }>();
      for (const rows of lists)
        for (const r of rows) {
          if (!r.bigBlind || r.log?.hand.bombPot) continue;
          const key = r.log?.hand.variant ?? variantOf({ game: rowGame(r) });
          const rec = records.get(key) ?? { hands: 0, bbWon: 0 };
          rec.hands++;
          rec.bbWon += (r.endStack - r.startStack) / r.bigBlind;
          records.set(key, rec);
        }
      setCallRecords(records);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealersChoiceEvent]);
  const heroPrefs = useMemo(
    () => (callRecords && tour.options.rotation ? recordAffinities(normalizeRotation(tour.options.rotation, tour.options), callRecords, (g) => variantOf(g)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [callRecords],
  );
  useEffect(() => {
    const dc = tour.options.dealersChoice;
    if (!dc || !heroPrefs) return;
    const now = dc.prefs?.[HERO_PERSON] ?? null;
    if (now && now.length === heroPrefs.length && now.every((x, i) => x === heroPrefs[i])) return;
    setTourState((t) => {
      const prefs = [...(t.options.dealersChoice?.prefs ?? [])];
      prefs[HERO_PERSON] = heroPrefs;
      return { ...t, options: { ...t.options, dealersChoice: { ...t.options.dealersChoice, prefs } } };
    });
  }, [tour, heroPrefs]);
  // The series time at your table: the background catcher brings the other events up to it.
  useEffect(() => {
    const w = worldKey ? currentWorld(worldKey) : null;
    const times = w && LIBRARY_EVENT ? timesOf(LIBRARY_EVENT, w.season) : null;
    if (times) {
      const mine = tableOf(tour, HERO);
      setHeroClock(mine === null ? seriesTimeOf(tour, times) : seriesTimeAt(tour, times, tour.tables[mine]!.flight, tour.tables[mine]!.clockMs));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.handsDealt, worldKey]);
  // The series' own times for this event (its days' start times), for the clock in the header.
  const seriesTimes = useMemo(() => {
    const w = worldKey ? currentWorld(worldKey) : null;
    return w && LIBRARY_EVENT ? timesOf(LIBRARY_EVENT, w.season) : null;
  }, [worldKey]);
  /** You: your latest entry's player id (a re-entry is a new player id). */
  const HERO = latestEntry(tour, HERO_PERSON);
  /** The person playing an entry: re-entries share their first entry's profile and stats. */
  const personOf = (id: number, t: Tournament = tour) => t.players[id]?.person ?? id;
  /** An entry's profile (name, flag, skills), or null for you. Tag Team: whoever of the team is in the seat. */
  const profileOf = (id: number) => {
    const person = seatedPerson(tour, id);
    return person === HERO_PERSON ? null : opponents[person - 1]!;
  };
  /** A person's profile, or null for you. */
  const profileOfPerson = (person: number) => (person === HERO_PERSON ? null : (opponents[person - 1] ?? null));
  /** The person in an entry's seat (Tag Team: either of the team; otherwise the entry's own person). */
  const seatedOf = (id: number) => seatedPerson(tour, id);
  const isYou = (id: number) => personOf(id) === HERO_PERSON;
  // Re-entries and late entrants start with a full time bank.
  while (banksRef.current.length < tour.players.length) banksRef.current.push(startingBank());
  // Entries seated in the background (you too, registering late) can leave gaps: they start with a full bank.
  for (let i = 0; i < banksRef.current.length; i++) if (!Number.isFinite(banksRef.current[i])) banksRef.current[i] = startingBank();
  /** Your table: where you sit, or where you last sat once you're out. */
  const lastTable = useRef(tableOf(tour, HERO) ?? 0);
  // You switch tables only when your next hand is dealt (see the deal below), so a hand you
  // played stays on screen to its end. Out of the tournament, follow the table that's left.
  {
    // Which table you watch. Normally yours. After a move, the old table stays on screen only
    // while it still shows the hand you played, until the next deal switches you; you switch at
    // once if the old table has dealt on without you, or your new table has dealt you in.
    const mine = tableOf(tour, HERO);
    const shown = tour.tables[lastTable.current]!;
    if (mine === null) {
      // Out: stay on the hand you went out in; follow the table that's left otherwise.
      if (shown.broken && !shown.seats.includes(HERO)) lastTable.current = activeTables(tour)[0]?.id ?? lastTable.current;
    } else if (mine !== lastTable.current) {
      const oldHandIsMine = shown.hand !== null && shown.seats.includes(HERO);
      const dealtInThere = tour.tables[mine]!.hand !== null && tour.tables[mine]!.seats.includes(HERO) && !tour.tables[mine]!.result;
      if (!oldHandIsMine || dealtInThere) lastTable.current = mine;
    }
  }
  const tableId = lastTable.current;

  /** Hands finished in the background go into the whole-tournament stats (hands you watched were counted live). */
  const highlightsRef = useRef<Highlights | undefined>(start.restore?.highlights);
  const countLogs = (logs: readonly HandLog[], t: Tournament) => {
    if (inWorld && logs.length) highlightsRef.current = highlightsFrom(logs, highlightsRef.current);
    for (const log of logs) {
      const n = log.hand.handNumber;
      if (counted.current.has(n)) continue;
      counted.current.add(n);
      if (!liveCounted.current.has(n)) trackFromLog(fullTracker.current, log, (id) => personOf(id, t));
    }
  };
  // Hands played before you registered go into the whole-tournament stats.
  useEffect(() => {
    if (start.logs.length > 0) countLogs(start.logs, start.tour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Hands at your table counted live (into both trackers). */
  const liveCounted = useRef(restore?.liveCounted ?? new Set<number>());
  /** Everyone you've been dealt a hand with, for the leaderboard. */
  const met = useRef(restore?.met ?? new Set<number>());

  const viewRef = useRef<Session | null>(null);
  const freshView = useMemo(() => tableView(tour, tableId, opponentNames), [tour, tableId, opponentNames]);
  // A table between a redraw and its first deal has no hand to show: keep showing the last one.
  const session: Session = freshView.hand || !viewRef.current ? freshView : viewRef.current;
  if (freshView.hand) viewRef.current = freshView;
  const [display, setDisplay] = useState(() => ({
    seeSkill: readOption("seeSkill"),
    seeStats: readOption("seeStats"),
    chipMode: readOption("chipMode"),
    bbMode: readOption("bbMode"),
    fourColor: readOption("fourColor"),
    sortCards: readOption("sortCards"),
    sound: readOption("sound"),
    fastBots: readOption("fastBots"),
  }));
  setSoundOn(display.sound);
  useEffect(() => unlockOnGesture(), []);
  /** Sort Cards: the hand whose hole cards are sorted (once both have landed); when your second card lands. */
  const [sortedHand, setSortedHand] = useState(-1);
  /** Draw games: the cards you've picked to throw away, for the draw they were picked in. */
  const [picked, setPicked] = useState<{ key: string; cards: number[] }>({ key: "", cards: [] });
  const heroLandsMs = useRef(DEAL_STEP * 2 + DEAL_LAND_MS);
  useEffect(() => {
    const n = session.handNumber;
    const timer = window.setTimeout(() => setSortedHand(n), heroLandsMs.current);
    return () => window.clearTimeout(timer);
  }, [session.handNumber]);
  chipMode = display.chipMode;
  bbMode = display.bbMode;
  currentBb = session.hand?.betting.bigBlind ?? currentLevel(session).bigBlind;
  /** The hand open in the hand viewer, by hand number. */
  const [viewing, setViewing] = useState<number | null>(null);
  /** Your notes in this career, by opponent pool id: their plates show a pencil, and the note on hover. */
  const notesKey = careerNotesKey(HERO_PLAYER.id, HERO_PLAYER.career?.startedAt);
  const [noted, setNoted] = useState(() => notesFor(notesKey));
  /** The note shown while you hover a name plate, and where that plate is on screen. */
  const [noteHover, setNoteHover] = useState<{ text: string; box: DOMRect } | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showStructure, setShowStructure] = useState(false);
  const [showRules, setShowRules] = useState(false);
  /** The Options overlay (the same settings as the main menu's Options screen). */
  const [showOptions, setShowOptions] = useState(false);
  const [quality, setQualityShown] = useState<Quality>(readQuality);
  /** The finish screen, once the tournament ends for you; closed means "let me look at the table". */
  const [finishClosed, setFinishClosed] = useState(false);
  /** You won: the champion's screen has been seen (the results come after it). */
  const [championSeen, setChampionSeen] = useState(false);
  const toggle = (name: OptionName) => {
    const next = { ...display, [name]: !display[name] };
    setDisplay(next);
    saveOption(name, next[name]);
  };
  /** The table seat whose card is open. */
  const [inspected, setInspected] = useState<number | null>(null);
  /** Tag Team: the teammate whose card is open, when it isn't the one in the seat (the partner behind). */
  const [inspectedWho, setInspectedWho] = useState<number | null>(null);
  const inspect = (id: number, who: number | null = null) => {
    setInspected(id);
    setInspectedWho(who);
  };
  /** Whose card is open: the person in the inspected seat, or the teammate behind them. */
  const shownPerson = inspected === null ? null : (inspectedWho ?? seatedOf(inspected));
  /** Opened from the final standings: skills and the whole tournament, whatever the options. */
  const [inspectFull, setInspectFull] = useState(false);

  const banks = banksRef.current;
  /** When the current turn started, and whose it is. */
  const turnStart = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  // Paused: the tab is hidden (another tab or site, minimised), then until you click to carry on.
  // Nothing moves while paused: no bot acts, no hand is dealt, and your shot clock and bank don't run.
  const [paused, setPaused] = useState(() => typeof document !== "undefined" && document.hidden);
  const pausedAt = useRef<number | null>(paused ? Date.now() : null);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    if (paused) {
      pausedAt.current = Date.now();
      return;
    }
    // Back: the turn under way gets back the time spent away.
    if (pausedAt.current !== null) {
      turnStart.current = { ...turnStart.current, at: turnStart.current.at + (Date.now() - pausedAt.current) };
      callStart.current = { ...callStart.current, at: callStart.current.at + (Date.now() - pausedAt.current) };
    }
    pausedAt.current = null;
  }, [paused]);
  const [now, setNow] = useState(() => Date.now());
  /** When the Your Call pop-up went up, by its call: it runs your clock like a turn. */
  const callStart = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  // Live stats for the hands at your table, by player id (you are 0).
  // A hand saved once it was over was already counted. Saved mid-hand (you left with Menu), it
  // starts counting again from where it stands.
  const resumedTable = restore ? restore.tour.tables[tableOf(restore.tour, latestEntry(restore.tour, HERO_PERSON)) ?? 0] : undefined;
  const resumedHand = resumedTable?.result ? resumedTable.handNumber : 0;
  const tracked = useRef({ started: resumedHand, ended: resumedHand });
  /** Finished hands' log lines, oldest first. */
  const pastLog = useRef<{ hand: number; lines: LogLine[] }[]>(restore ? restore.feed.filter((b, i, all) => all.findIndex((x) => x.hand === b.hand) === i) : []);
  /** Your starting hands this event (all entries), for the analytics grid. */
  const handGrid = useRef<HandGrid>(restore?.grid ?? {});
  /** Re-entry offers so far and what you did, for reading your Rebuy skill. */
  const reEntryChoices = useRef<ReEntryChoice[]>(restore?.reEntryChoices ? restore.reEntryChoices.slice() : []);
  const noteReEntry = (took: boolean) => {
    const bb = currentLevel(session).bigBlind;
    reEntryChoices.current.push({ took, buyIn: LIBRARY_EVENT?.buyIn ?? 0, freshBb: tour.options.startingStack / Math.max(1, bb), entriesUsed: yourEntries });
  };
  /** Every hand you were dealt this event, in order (all entries). */
  const handRows = useRef<HandRow[]>(restore?.rows ? restore.rows.slice() : []);
  useEffect(() => {
    if (session.hand && tracked.current.started !== session.handNumber) {
      tracked.current.started = session.handNumber;
      // Stats by person, so a re-entry carries on the same numbers.
      tracker.current.startHand(session.seats.map((id) => seatedOf(id)));
      entryTracker.current.startHand(session.seats);
      fullTracker.current.startHand(session.seats.map((id) => seatedOf(id)));
      liveCounted.current.add(session.handNumber);
      for (const id of session.seats) met.current.add(id);
    }
    if (session.result && session.hand && tracked.current.ended !== session.handNumber) {
      tracked.current.ended = session.handNumber;
      // Each hand once (a hand can come round again after a sit-out or a reload).
      if (!pastLog.current.some((b) => b.hand === session.handNumber)) pastLog.current = [...pastLog.current, { hand: session.handNumber, lines: handLogLines(session) }];
      // Your starting hand and how it went, for the 169-hand grid.
      // Tag Team: only hands you played yourself (not your partner's).
      const heroSeat = session.seats.findIndex((id) => personOf(id) === HERO_PERSON && seatedOf(id) === HERO_PERSON);
      if (heroSeat >= 0) {
        const id = session.seats[heroSeat]!;
        const start = session.startStacks[id]!;
        const end = session.players[id]!.stack;
        recordHand(handGrid.current, session.hand, heroSeat, start, end);
        // One record per hand for the analytics filters and the event review. The field numbers
        // (players left, average stack, your ICM value) are as this hand ended.
        const { stacks } = icmStacks(tour);
        const live = stacks.filter((s) => s > 0);
        const average = live.length ? live.reduce((a, b) => a + b, 0) / live.length : 0;
        let icm: number | null = null;
        if (end > 0 && tour.payouts.length && !QUICK_GAME) {
          const { ids, stacks: all } = icmStacks(tour);
          const at = ids.indexOf(id);
          if (at >= 0) icm = icmEquities(all, tour.payouts)[at] ?? null;
        }
        handRows.current.push(
          handRow(session.hand, session.result, heroSeat, start, end, {
            label: String(session.handLabel ?? session.handNumber),
            clockMs: tour.tables[tableId]?.handStartMs ?? 0,
            level: session.levelIndex + 1,
            day: tour.day,
            entry: tour.players[id]?.entry ?? 1,
            playersLeft: live.length,
            averageStack: average,
            icm,
            names: session.seats.map((t) => session.players[t]!.name),
            log: session.history.find((l) => l.hand.handNumber === session.handNumber),
            paid: QUICK_GAME ? 0 : tour.payouts.length,
          }),
        );
      }
      for (const stats of [tracker.current, fullTracker.current, entryTracker.current]) {
        stats.endHand(
          session.hand,
          session.seats.map((t) => session.startStacks[t]!),
          session.seats.map((t) => session.players[t]!.stack),
        );
      }
      // User Stats: a Quick Tournament or Quick Game is kept as you play, every few hands.
      if (heroSeat >= 0 && handRows.current.length % 5 === 0) recordSession.current();
    }
  }, [session]);
  /** Every action, yours and the bots', goes through here so it is counted. */
  const act = (current: Session, action: Action, charged?: number) => {
    const seat = legalActions(current.hand!.betting)?.seat;
    if (seat !== undefined) {
      tracker.current.action(current.hand!, seat, action);
      if (isYou(current.seats[seat]!) && seatedOf(current.seats[seat]!) === HERO_PERSON) entryTracker.current.action(current.hand!, seat, action);
      fullTracker.current.action(current.hand!, seat, action);
      const tableSeat = current.seats[seat]!;
      // Bots are charged their sampled think time; you, the real time you took.
      const elapsed = charged ?? Date.now() - turnStart.current.at;
      banksRef.current[tableSeat] = bankAfter(banksRef.current[tableSeat]!, elapsed);
      const live = tour.tables[tableId]!;
      // Only your table moves during a hand; the others catch up between hands, in the background.
      if (live.hand && !live.result) setTourState(actAt(tour, tableId, action, elapsed));
    }
  };
  /** Bets on the table this street (rebuilt every render), and the last street's, being swept in. */
  type TableBet = { seat: number; x: number; y: number; amount: number };
  const liveBets = useRef<{ key: string; items: TableBet[] }>({ key: "", items: [] });
  const sweeping = useRef<{ key: string; items: TableBet[] }>({ key: "", items: [] });
  /** Bots wait for the deal or a new street to finish landing before they act. */
  const animBusy = useRef({ key: "", until: 0 });

  const hand = session.hand!;
  const betting = hand.betting;
  const { result, options } = session;
  const toAct = tableSeatToAct(session);
  const heroHandSeat = session.seats.indexOf(HERO);
  /** Tag Team: you're in the seat (not your partner). Always true otherwise. */
  const heroSeated = seatedOf(HERO) === HERO_PERSON;
  // Your turn only if the live tournament agrees (the screen never shows an out-of-date hand as yours to act in).
  const heroToAct = toAct === HERO && heroSeated && session === freshView && playerToAct(tour, tableId) === HERO;
  const legal = useMemo(() => legalActions(betting), [betting]);
  // Your draw: click cards to throw them away (click again to keep), then Draw or Stand pat.
  const pickKey = `${session.handNumber}-${betting.drawsDone ?? 0}`;
  const pickedNow = picked.key === pickKey ? picked.cards : [];
  const canDraw = heroToAct && !!legal?.draw;
  const togglePick = (round: number) =>
    setPicked({ key: pickKey, cards: pickedNow.includes(round) ? pickedNow.filter((r) => r !== round) : [...pickedNow, round] });
  /** How many times the card in this place has been thrown away and replaced (so a new card deals in). */
  const swapsAt = (handSeat: number, round: number) =>
    betting.log.filter((r) => r.type === "draw" && r.seat === handSeat && ((r.discard ?? 0) & (1 << round))).length;
  const sessionOver = isSessionOver(session);
  // In a Quick Game nobody is ever out: a lost stack is bought back before the next hand.
  const heroOut = !QUICK_GAME && session.players[HERO]!.stack === 0 && result !== null;
  const [declinedReEntry, setDeclinedReEntry] = useState(restore?.declinedReEntry ?? false);
  /** Your bank ran out: you sit out and are blinded down. */
  // Quick Game never ends, so running out of time doesn't sit you out (there's nothing to play out): you just check or fold that hand.
  const heroTimedOut = !QUICK_GAME && (banks[HERO] ?? TIME_BANK_MS) <= 0 && !heroOut;
  /** Out while re-entry is open: you're offered another entry before the event plays on without you. */
  const reEntryOffer = !inWorld && heroOut && !declinedReEntry && canReEnter(tour, HERO_PERSON);
  /** A re-entry you booked for later: when it's due. */
  const reEntryAt = heroOut ? pendingEntryMs(tour, HERO_PERSON) : null;
  /** Your event is over: you won, or you're out with no re-entry to come. */
  const eventDone = sessionOver || (heroOut && !reEntryOffer && reEntryAt === null);
  /** Re-entering later: which level you picked on the "You're Out" card. */
  const [reEntryLevel, setReEntryLevel] = useState<number | null>(null);
  const yourEntries = entriesOf(tour, HERO_PERSON);
  /** Career mode: your bankroll now (buy-ins paid, prizes in), and why a re-entry can't be paid. */
  const bankroll = careerBankroll();
  const reEntryBlocked = bankroll !== null && LIBRARY_EVENT ? cantAfford(careerOf(profileById(CAREER_ID!)!), LIBRARY_EVENT.buyIn) : null;
  // Mixed games: the game of the hand on show (with its betting), the level's amounts for it, and what comes next.
  const mixedEvent = !!tour.options.rotation?.length;
  const handKind = kindOf({ game: hand.config.game ?? "holdem", limit: hand.config.limit, potLimit: hand.config.potLimit });
  const forHand = (l: BlindLevel): BlindLevel => (mixedEvent ? { ...l, ...blindsFor(l, handKind, hand.config.potLimit) } : l);
  const blinds = forHand(currentLevel(session));
  const nextUp = nextLevel(session);
  const upcoming = nextUp ? forHand(nextUp) : null;
  const viewedTable = tour.tables[tableId];
  const mixNow = mixedEvent && viewedTable ? handGameAt(tour.options, viewedTable) : null;
  // Dealer's Choice: no order. Who called this orbit's game, how far into the orbit, and who calls the next.
  const choiceEvent = !!tour.options.dealersChoice && mixedEvent;
  const choice = choiceEvent ? viewedTable?.pick ?? null : null;
  const nameForCall = (id: number | null) => (id === null ? null : isYou(id) ? "You" : tour.players[id]?.name ?? null);
  const choiceBy = choice ? nameForCall(choice.chooser) : null;
  const choiceNext = choice && viewedTable ? nameForCall(nextChooser(viewedTable)) : null;
  const mixNext = mixedEvent && viewedTable && !choiceEvent ? rotationNext(tour.options, rotationIndex(viewedTable) - 1) : null;
  const mixPlace = choice ? { hand: choice.hands - choice.left, per: choice.hands } : mixNow && viewedTable ? rotationPosition(tour.options, rotationIndex(viewedTable) - 1) : null;
  const choiceGames = choiceEvent ? normalizeRotation(tour.options.rotation!, tour.options) : [];
  // Dealer's Choice: your turn to call is up next (this orbit's last hand is over). The next deal waits for your pick.
  const callKey =
    choice && result && viewedTable && !heroOut && tableOf(tour, HERO) === tableId && choice.left === 0 && (() => {
      const next = nextChooser(viewedTable);
      return next !== null && isYou(next);
    })()
      ? `${tableId}:${viewedTable.tableHands}`
      : null;
  const [answeredCall, setAnsweredCall] = useState<string | null>(null);
  const askCall = callKey !== null && answeredCall !== callKey;
  // The pop-up's highlighted game (-1 for Auto) before you confirm it; it starts on your last call.
  const [callDraft, setCallDraft] = useState<number | null>(null);
  const draftPick = callDraft ?? heroPick ?? -1;
  // Calling the game is on your clock, as a turn is: 30 seconds, then your time bank. Out of time, the highlighted game is called.
  const caller = callKey && viewedTable ? nextChooser(viewedTable) : null;
  if (askCall && callStart.current.key !== callKey) callStart.current = { key: callKey!, at: Date.now() };
  const callElapsed = askCall ? Math.max(0, (paused && pausedAt.current !== null ? pausedAt.current : now) - callStart.current.at) : 0;
  const callClock = askCall && caller !== null ? turnClock(banks[caller] ?? 0, callElapsed) : null;
  const confirmCall = () => {
    if (caller !== null) banksRef.current[caller] = bankAfter(banksRef.current[caller] ?? 0, Math.max(0, (paused && pausedAt.current !== null ? pausedAt.current : Date.now()) - callStart.current.at));
    setHeroPick(draftPick < 0 ? undefined : draftPick);
    setAnsweredCall(callKey);
    setCallDraft(null);
  };
  useEffect(() => {
    if (callClock?.timedOut && !paused) confirmCall();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callClock?.timedOut, paused]);
  // The pop-up's games, by how they're bet, each group with your stack in its big blinds (its small limit in limit and stud).
  const callGroups = (() => {
    if (!callKey) return [];
    const level = currentLevel(session);
    const stack = session.players[HERO]?.stack ?? 0;
    const bbText = (bbs: number[]) => {
      const counts = [...new Set(bbs.map((bb) => (bb > 0 ? stack / bb : 0)).map((n) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n))))].sort((a, b) => a - b);
      return counts.length === 0 ? "" : counts.length === 1 ? `${counts[0]} BB` : `${counts[0]}–${counts[counts.length - 1]} BB`;
    };
    const groups: { label: string; kinds: readonly string[] }[] = [
      { label: "Limit flop & draw", kinds: ["limit"] },
      { label: "Stud", kinds: ["stud"] },
      { label: "Pot-limit & no-limit", kinds: ["pl", "nl", "draw"] },
    ];
    return groups
      .map((grp) => {
        const games = choiceGames.map((g, i) => ({ g, i })).filter(({ g }) => grp.kinds.includes(kindOf(g)));
        return { label: grp.label, games, bb: bbText(games.map(({ g }) => blindsFor(level, kindOf(g), g.potLimit).bigBlind)) };
      })
      .filter((grp) => grp.games.length > 0);
  })();
  // What Auto would call for you now, and why: your results in it, or the spot.
  const recommended = callKey && viewedTable ? autoCall(tour, viewedTable, HERO, currentLevel(session)) : null;
  const recommendedWhy = (() => {
    if (recommended === null) return "";
    const g = choiceGames[recommended];
    const rec = g && callRecords?.get(variantOf(g));
    if (!rec || rec.hands < 50) return "for your stack and this table";
    const bb100 = (100 * rec.bbWon) / rec.hands;
    return `you're ${bb100 >= 0 ? "+" : ""}${bb100.toFixed(1)} BB/100 over ${rec.hands.toLocaleString()} hands${shrunkBb100(rec) < 0 ? ", but it suits your stack and this table" : ""}`;
  })();
  const limitNow = !!hand.config.limit;
  const handsLeft = handsLeftAtLevel(session);
  const playerCount = session.players.length;
  const playersLeft = seatsWithChips(session).length;
  // Chips already pulled into the middle: everything except bets still in front of players.
  const betsInFront = result ? 0 : betting.players.reduce((sum, p) => sum + p.committed, 0);
  const potInMiddle = potTotal(betting) - betsInFront;
  const lastLevel = session.history[session.history.length - 1]?.hand.level;
  const blindsJustRose = session.levelIndex > 0 && (options.levelMs ? lastLevel !== undefined && lastLevel < session.levelIndex + 1 : handsLeft === options.handsPerLevel);

  // All-in before the river: the rest of the board comes out slowly. Cards are
  // tabled at once; after a pause the flop comes one card a second, then the
  // turn, then the river, each after a longer wait.
  const stud = isStud(hand.config.game);
  const draw = isDrawGame(hand.config.game);
  // Quick Game's Hold'em variants: Pineapple and Watermelon throw cards away, Swap Hold'em swaps them,
  // Showtime turns folded hands face up, Short Deck has one blind (the button's) and antes from everyone.
  const discarding = discards(hand.config.game);
  const swapGame = hand.config.game === "swap";
  const showtime = QUICK_GAME?.game.code === "SHOWTIME";
  const shortDeck = hand.config.game === "shortDeck";
  const runoutFrom = useMemo(() => {
    // Stud has no board to run out: the cards to come are dealt to the players at once. Draw games have no board at all.
    if (!result || betting.status !== "showdown" || stud || draw) return null;
    const last = betting.log[betting.log.length - 1];
    const shownAtEnd = last ? BOARD_CARDS[last.street] : 0;
    return shownAtEnd < 5 ? shownAtEnd : null;
  }, [result, betting, stud, draw]);
  const [runout, setRunout] = useState({ hand: 0, shown: 0, done: true });
  useEffect(() => {
    if (runoutFrom === null) return;
    const handNumber = session.handNumber;
    setRunout({ hand: handNumber, shown: runoutFrom, done: false });
    const times: { at: number; shown: number }[] = [];
    let t = RUNOUT.allInPause;
    for (let card = runoutFrom; card < 5; card++) {
      if (card === 3) t += card === runoutFrom ? 0 : RUNOUT.beforeTurn;
      else if (card === 4) t += card === runoutFrom ? 0 : RUNOUT.beforeRiver;
      else if (card > runoutFrom) t += RUNOUT.betweenFlopCards;
      times.push({ at: t, shown: card + 1 });
    }
    const timers = times.map(({ at, shown }) => window.setTimeout(() => setRunout({ hand: handNumber, shown, done: false }), at));
    timers.push(window.setTimeout(() => setRunout({ hand: handNumber, shown: 5, done: true }), t + RUNOUT.afterRiver));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [runoutFrom, session.handNumber]);
  // Stud all-in before seventh street: the cards still to come are dealt a street at a time (all of them face up, as everyone's cards are tabled), seventh street last and slowest.
  const studRunoutFrom = useMemo(() => {
    if (!result || betting.status !== "showdown" || !stud) return null;
    const last = betting.log[betting.log.length - 1];
    const held = last ? (STUD_CARDS[last.street] ?? 7) : 7;
    const most = Math.max(...hand.holeCards.map((h) => h.length));
    return held < most ? held : null;
  }, [result, betting, stud, hand.holeCards]);
  const [studRunout, setStudRunout] = useState({ hand: 0, shown: 7, done: true });
  useEffect(() => {
    if (studRunoutFrom === null) return;
    const handNumber = session.handNumber;
    setStudRunout({ hand: handNumber, shown: studRunoutFrom, done: false });
    const timers: number[] = [];
    let t = STUD_RUNOUT.allInPause;
    for (let cards = studRunoutFrom + 1; cards <= 7; cards++) {
      if (cards > studRunoutFrom + 1) t += STUD_RUNOUT.beforeStreet[cards]!;
      const shown = cards;
      timers.push(window.setTimeout(() => setStudRunout({ hand: handNumber, shown, done: false }), t));
    }
    timers.push(window.setTimeout(() => setStudRunout({ hand: handNumber, shown: 7, done: true }), t + STUD_RUNOUT.afterSeventh));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [studRunoutFrom, session.handNumber]);
  const studRunning = studRunoutFrom !== null && !(studRunout.hand === session.handNumber && studRunout.done);
  /** Stud: how many of each player's cards are on the table so far (all of them outside a runout). */
  const studShown = studRunning ? (studRunout.hand === session.handNumber ? studRunout.shown : studRunoutFrom!) : 7;
  const runningOut = (runoutFrom !== null && !(runout.hand === session.handNumber && runout.done)) || studRunning;
  const boardRunning = runoutFrom !== null && !(runout.hand === session.handNumber && runout.done);
  const boardShown = boardRunning ? hand.board.slice(0, runout.hand === session.handNumber ? runout.shown : runoutFrom!) : hand.board;
  /** Double Board Bomb Pot: the second board, run out alongside the first. */
  const boardShown2 = hand.board2 ? hand.board2.slice(0, boardShown.length) : null;
  /** The result, once it can be shown (after any runout). */
  const shownResult = runningOut ? null : result;
  // Uncalled chips go back as soon as the betting is over: a big stack whose all-in is called
  // for less gets the rest back before the runout, and isn't all-in any more.
  const refunds = result && !shownResult ? result.refunds : null;
  const refundOf = (handSeat: number) => (refunds && handSeat >= 0 ? (refunds[handSeat] ?? 0) : 0);
  const refunded = refunds ? refunds.reduce((sum, r) => sum + r, 0) : 0;
  // The pots in the middle: the main pot under the board, any side pots beside it. While a street
  // is being bet, only the chips from earlier streets (bets in front of players aren't in a pot yet).
  const middlePots = (() => {
    if (shownResult) return [];
    if (result) return result.pots.map((pot) => pot.amount);
    const before = { ...betting, players: betting.players.map((p) => ({ ...p, totalCommitted: p.totalCommitted - p.committed })) };
    return buildPots(before).pots.map((pot) => pot.amount);
  })().filter((amount) => amount > 0);
  const sidePots = middlePots.length > 1 ? middlePots.slice(1) : [];

  /** "Day 2 · " in a multi-day event. */
  const yourFlight = tour.tables[tableId]?.flight ?? 0;
  /** A heads-up bracket: the match at your table (or the one you're waiting at). */
  const yourMatch = tour.bracket ? matchAt(tour, tableId) : null;
  const dayLabel = yourMatch
    ? `${bracketStages(tour.options)[yourMatch.stage]!.label} · ${matchLabel(tour, yourMatch)} · `
    : hasDays(tour.options) ? `Day ${tour.day}${splitFlights(tour) ? laneName(tour, yourFlight) : ""} · ` : "";
  /** On a split Day 1, news from other flights' tables isn't yours. */
  const inYourFlight = (table: number) => !splitFlights(tour) || tour.tables[table]?.flight === yourFlight;

  // ---- Tournament moments: popups for the final table and the money, notices for moves ----
  const [moment, setMoment] = useState<{ kind: "final" | "money" | "day" | "move"; text: string; left?: number } | null>(null);
  const [notices, setNotices] = useState<{ id: number; text: string }[]>([]);
  // News from before you sat down (registering late: earlier days, tables, moves) is not announced.
  const seenEvents = useRef(start.tour.events.length);
  useEffect(() => {
    // Nothing is announced while cards are still running out.
    if (runningOut) return;
    const fresh = tour.events.slice(seenEvents.current);
    seenEvents.current = tour.events.length;
    const heroIn = tableOf(tour, HERO) !== null;
    const mine = tableOf(tour, HERO);
    const say: string[] = [];
    for (const e of fresh as TourEvent[]) {
      if (e.type === "finalTable" && heroIn) {
        const redrawn = fresh.some((x) => x.type === "break");
        setMoment({ kind: "final", text: `You've made the final table, with ${tour.players.filter((p) => p.stack > 0).length} players left.${redrawn ? " Seats have been redrawn." : ""}` });
      } else if (e.type === "money" && heroIn && !tour.bracket) {
        const left = tour.players.filter((p) => p.stack > 0).length;
        setMoment({ kind: "money", text: `The bubble has burst with ${left} players left.`, left });
      } else if (e.type === "dayEnd" && heroIn && tour.bracket) {
        // A bracket day is over: who goes on, and your next match if today's draw has you in it.
        const stages = bracketStages(tour.options);
        const ended = stages[e.day - 1]!;
        const today = stages[e.day];
        const next = tour.bracket.matches.find((m) => m.stage === e.day && m.table !== null && m.winner === null && m.players.includes(HERO));
        const them = next?.players.find((p) => p !== HERO);
        const paid = today && today.flight === null && today.entrants <= tour.payouts.length ? ` You're in the money: at least ${units(tour.payouts[today.entrants - 1] ?? 0)}.` : "";
        setMoment({
          kind: "day",
          text: `${ended.label} is over: ${e.playersLeft} players left.${paid} ${
            next && them !== undefined && them !== null
              ? `${today!.label}'s draw is made: ${matchLabel(tour, next)}, you play ${tour.players[them]!.name}, ${chips(tour.options.bracket!.rounds[next.round - 1]!.startingStack)} each.`
              : today
                ? `${today.label} is played next; you wait for ${stages.find((s) => s.index > e.day && s.flight === null)?.label ?? "the next day"}, drawn when it starts.`
                : ""
          }`,
        });
      } else if (e.type === "match") {
        // Your next match is seated (a new day's first matches come with the day's news).
        const m = tour.bracket?.matches[e.match];
        const them = m?.players.find((p) => p !== HERO);
        if (m && m.players.includes(HERO) && them !== undefined && them !== null && !fresh.some((x) => x.type === "dayEnd")) {
          say.push(`${matchLabel(tour, m)}: you play ${tour.players[them]!.name}, ${chips(tour.options.bracket!.rounds[m.round - 1]!.startingStack)} each, blinds back to level 1.`);
        }
      } else if (e.type === "dayEnd" && heroIn) {
        const mineNow = tour.players[HERO]!.stack;
        const rank = 1 + tour.players.filter((p) => p.stack > mineNow).length;
        const seat = mine === null ? -1 : tour.tables[mine]!.chairs.indexOf(HERO);
        setMoment({
          kind: "day",
          text: `Day ${e.day} is over${(tour.options.flights ?? 1) > 1 && e.day === 1 ? (tour.options.flights === 2 ? " in both flights" : ` in all ${tour.options.flights} flights`) : ""}, with ${e.playersLeft} players left. You bag ${chips(mineNow)}, ${ordinal(rank)} in chips.${
            e.redrawn
              ? ` For Day ${e.day + 1} the seats are redrawn over ${e.tables} ${e.tables === 1 ? "table" : "tables"}: you're at Table ${(mine ?? 0) + 1}, seat ${seat + 1}.`
              : ` Day ${e.day + 1} picks up at the same table: same seats, same button.`
          }`,
        });
      } else if (e.type === "move") {
        // Other tables' moves and breaks happen quietly in the background: only your own move is news.
        // Your own move gets the big popup (a bracket's next match is announced on its own).
        if (e.player === HERO && !tour.bracket) {
          const broke = fresh.some((x) => x.type === "break" && x.table === e.from);
          const there = tour.tables[e.to]!.chairs.filter((c) => c !== null).length;
          const mineNow = tour.players[HERO]!.stack;
          const rank = 1 + tour.players.filter((p) => p.stack > mineNow).length;
          // A final table, a day's end or the bubble says more: they win the popup.
          if (!fresh.some((x) => x.type === "finalTable" || x.type === "dayEnd" || x.type === "money")) {
            setMoment({
              kind: "move",
              text: `${broke ? `Table ${e.from + 1} is breaking.` : "The tables are being balanced."} You move to Table ${e.to + 1}, seat ${e.chair + 1}, with ${there} players. You have ${chips(mineNow)}, ${ordinal(rank)} in chips.`,
            });
          }
        } else if (e.player === HERO) say.push(`You move to Table ${e.to + 1}, seat ${e.chair + 1}.`);
      } else if (e.type === "register") {
        if (isYou(e.player)) say.push(`You re-enter: Table ${e.table + 1}, seat ${e.chair + 1}.`);
      } else if (e.type === "bounty") {
        if (isYou(e.to) && e.from !== e.to) say.push(`You collect ${tour.options.bounty?.kind === "mystery" ? "a mystery bounty" : "a bounty"} of ${dollars(e.amount)} for knocking out ${tour.players[e.from]!.name}.`);
      } else if (e.type === "registrationClosed") {
        const pool = tour.payouts.reduce((a, b) => a + b, 0);
        say.push(`Registration closed: ${e.entries} entries, ${units(Number(pool.toFixed(1)))} prize pool, ${tour.payouts.length} paid.`);
      } else if (e.type === "handForHand") {
        say.push(e.on ? "Hand-for-hand: every table plays one hand at a time until the bubble bursts." : "Hand-for-hand is over.");
      }
    }
    if (say.length) {
      const stamp = Date.now();
      setNotices((n) => [...n, ...say.map((text, i) => ({ id: stamp + i, text }))]);
      window.setTimeout(() => setNotices((n) => n.filter((x) => x.id < stamp || x.id >= stamp + say.length)), 5000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.events.length, runningOut]);
  useEffect(() => {
    if (!moment) return;
    if (moment.kind === "final") sound.finalTable();
    else if (moment.kind === "money") sound.money();
    else sound.levelUp();
  }, [moment]);

  // A finished hand stays up for a moment, then the next one is dealt by itself.
  useEffect(() => {
    if (!result || runningOut || sessionOver || heroOut || moment || paused || askCall) return;
    // While the result is on show, the background catches the other tables up to your clock,
    // makes the moves and table breaks, and gets your table ready to deal (waiting on the others if it must).
    let cancelled = false;
    let timer = 0;
    const started = Date.now();
    const gen = generation.current;
    void runner.run({ kind: "between", tour: withDrawn(tour), tableId, banks: banksRef.current }, (p) => {
      if (p.flights && !cancelled && gen === generation.current) setFlightWait(p);
    }).then(({ tour: ready, banks: after, logs }) => {
      setFlightWait(null);
      if (cancelled || gen !== generation.current) return;
      timer = window.setTimeout(() => {
        if (cancelled || gen !== generation.current) return;
        banksRef.current = after;
        countLogs(logs, ready);
        let next = ready;
        const at = tableOf(next, HERO) ?? tableId;
        // The final table, the money, the day's end or your table change just arrived: hold the deal until you've seen the popup.
        const big = next.events
          .slice(tour.events.length)
          .some((e) => e.type === "finalTable" || e.type === "money" || e.type === "dayEnd" || (e.type === "move" && e.player === HERO && !next.bracket));
        if (big && tableOf(next, HERO) !== null) {
          setTourState(next);
          return;
        }
        if (canDeal(next, at)) next = dealAt(next, at);
        // Moved: now you watch your new table (its hand in progress, if you arrived mid-hand).
        lastTable.current = at;
        setTourState(next);
      }, Math.max(0, NEXT_HAND_DELAY - (Date.now() - started)));
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [session, result, runningOut, sessionOver, heroOut, moment, tour, paused, askCall]);

  // User Stats: a Quick Tournament or Quick Game, kept by profile with its hands (Career Mode keeps its own results).
  // Saved every few hands, when a Quick Tournament ends, when you leave the table and when the page closes.
  const sessionStart = useRef(Date.now());
  const recordSession = useRef(() => {});
  recordSession.current = () => {
    if (!QUICK || SKIP_MENU || inWorld || handRows.current.length === 0) return;
    const mode = QUICK_GAME ? "quickGame" : "quickTournament";
    const id = `${mode}-${seed}`;
    const profileId = HERO_PLAYER.id;
    const before = loadSessions(profileId).find((s) => s.id === id);
    const over = !QUICK_GAME && isTournamentOver(tour);
    void saveSession(
      profileId,
      {
        id,
        mode,
        name: QUICK_GAME ? QUICK_GAME.game.name : (LIBRARY_EVENT?.name ?? "Practice event"),
        ...(LIBRARY_EVENT ? { eventNumber: LIBRARY_EVENT.number } : {}),
        game: tour.options.game ?? "holdem",
        startedAt: before?.startedAt ?? sessionStart.current,
        updatedAt: Date.now(),
        stats: tracker.current.of(HERO_PERSON),
        grid: handGrid.current,
        handCount: handRows.current.length,
        ...(QUICK_GAME ? {} : { place: over ? placeOf(session, HERO) : null, fieldSize: tour.players.length }),
      },
      handRows.current.slice(),
    );
  };
  useEffect(() => {
    const onHide = () => recordSession.current();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      // Leaving the table (Menu, a new game): keep what was played.
      recordSession.current();
    };
  }, []);

  // Career: once your event is over (your place known, the rest played out), the prize goes into
  // your bankroll and the result into your career. Recorded once: the career's event in progress is closed.
  const [careerLine, setCareerLine] = useState<{ prize: number; bankroll: number } | null>(null);
  const yourPlace = placeOf(session, HERO);
  // Out early, your place isn't final until late registration has closed and the rest is played out.
  const recorded = eventDone && isTournamentOver(tour) && !playingOut && yourPlace !== null && !runningOut;
  useEffect(() => {
    if (!recorded || inWorld) return;
    // A Quick Tournament's finish goes into User Stats.
    if (QUICK) recordSession.current();
    if (CAREER_ID && LIBRARY_EVENT) {
      const prize = prizeFor(session, yourPlace!) * heroShare(LIBRARY_EVENT);
      const tableMax = tour.options.seatsPerTable;
      const stats = tracker.current.of(HERO_PERSON);
      const grid = handGrid.current;
      const hands = handRows.current;
      // Each of your entries is its own result: its place, prize, stats and hands.
      const mine = tour.players.filter((p) => p.person === HERO_PERSON).sort((a, b) => a.entry - b.entry);
      const perEntry = mine.map((p) => {
        const place = placeOf(session, p.id);
        const rows = hands.filter((r) => r.entry === p.entry);
        return {
          place,
          prize: place === null ? 0 : prizeFor(session, place) * heroShare(LIBRARY_EVENT),
          // Older saves have no per-entry stats: a single entry takes the event's. Tag Team: your own hands only.
          stats: tour.options.tagTeam ? stats : entryTracker.current.stats.has(p.id) ? entryTracker.current.of(p.id) : mine.length === 1 ? stats : undefined,
          grid: rows.length ? gridOf(rows) : mine.length === 1 ? grid : undefined,
          hands: rows,
          // The offers go with the event's last entry.
          reEntryChoices: p === mine[mine.length - 1] ? reEntryChoices.current : undefined,
        };
      });
      const updated = updateCareer(CAREER_ID, (c) => (pendingEvent(c, LIBRARY_EVENT!.number) ? finishEvent(c, { eventNumber: LIBRARY_EVENT!.number, place: yourPlace, fieldSize: tour.players.length, prize, tableMax, stats, grid, hands, perEntry }) : c));
      if (updated?.career) {
        // Each entry's hands are stored under its own result.
        const fresh = updated.career.results.slice(-perEntry.length);
        fresh.forEach((res, i) => void saveEventHands(updated.id, resultKey(res), perEntry[i]!.hands));
        HERO_PLAYER = updated;
        setCareerLine({ prize, bankroll: updated.career.bankroll });
      }
    }
    clearSave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorded]);

  // Save and resume (step 18): at the end of every hand, the whole event is saved, so a reload
  // (or Menu, then Continue) sits you back down here. Once your event is over the save is cleared.
  const buildSave = (): SavedGame => ({
      version: 1,
      savedAt: Date.now(),
      profile: HERO_PLAYER,
      eventNumber: LIBRARY_EVENT?.number ?? null,
      eventName: LIBRARY_EVENT?.name ?? "Practice event",
      entryMs: HERO_ENTRY_MS,
      quality: QUALITY,
      ...(QUICK ? { quick: true } : {}),
      seed,
      opponentIds: opponents.map((p) => p.id),
      tour,
      banks: banksRef.current,
      seen: tracker.current.stats,
      whole: fullTracker.current.stats,
      entries: entryTracker.current.stats,
      counted: counted.current,
      liveCounted: liveCounted.current,
      met: met.current,
      feed: pastLog.current,
      grid: handGrid.current,
      rows: handRows.current,
      reEntryChoices: reEntryChoices.current,
      highlights: highlightsRef.current,
      declinedReEntry,
    });
  const saveNow = () => {
    if (SKIP_MENU || QUICK_GAME || recorded) return Promise.resolve(false);
    const saved = buildSave();
    return writeSave(saved).then((ok) => ok || (console.warn("Event not saved (storage full or blocked, or a newer save took its place)."), false));
  };
  // As you sit down, then at the end of every hand.
  const savedOnce = useRef(false);
  useEffect(() => {
    if (SKIP_MENU || QUICK_GAME || runningOut || playingOut || recorded) return;
    const live = tour.tables[tableId];
    if (savedOnce.current && live?.hand && !live.result) return;
    savedOnce.current = true;
    void saveNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour, runningOut, playingOut, declinedReEntry, recorded]);

  // A new turn starts its clock.
  const turnKey = toAct === null ? "" : `${session.handNumber}:${betting.log.length}`;
  if (turnStart.current.key !== turnKey) turnStart.current = { key: turnKey, at: Date.now() };
  // While anyone is on the clock, tick so the timers move.
  // Ticks too while a hand is being settled (all-in runouts, the pause before the next deal).
  const settling = result !== null && !sessionOver;
  useEffect(() => {
    if ((toAct === null && !settling) || paused) return;
    const interval = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(interval);
  }, [toAct, settling, paused]);
  // When the current hand finished, for the clock between hands.
  const resultAt = useRef({ hand: 0, at: 0 });
  if (result && resultAt.current.hand !== session.handNumber) resultAt.current = { hand: session.handNumber, at: Date.now() };

  // Bots decide at once, then take as long as a real player would to act.
  useEffect(() => {
    if (toAct === null || (toAct === HERO && heroSeated) || paused) return;
    const options = legalActions(session.hand!.betting);
    if (!options) return;
    // Each opponent plays by their own skills, seeing only what a player at the table could see.
    const player = profileOf(session.seats[options.seat]!)!;
    // In their own game, experts play sharper than their everyday skills (`playSkills`).
    const action = chooseSkilledAction(botView(session.hand!, options.seat), options, rushed(playSkills(player, session.hand!.config.game), banks[toAct]!), botRng.current, {
      equityTrials: 80,
      tournament: tourInfo(tour, session.seats[options.seat]!),
    });
    const think = thinkTime({
      betting: session.hand!.betting,
      legal: options,
      action,
      tempo: tempoFor(player.id) * (tour.options.thinkScale ?? 1),
      bankLeft: banks[toAct]!,
      delay: TURN_DELAY_MS,
      rng: botRng.current,
      game: session.hand!.config.game,
    });
    // Fast Bots: act in a moment (the clocks are still charged the full think time). Off: really take it.
    const wait = display.fastBots ? BOT_SHOWN_MS[0] + Math.random() * (BOT_SHOWN_MS[1] - BOT_SHOWN_MS[0]) : think;
    const shown = Math.max(0, animBusy.current.until - Date.now()) + wait;
    const timer = window.setTimeout(() => act(session, action, think), shown);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, toAct, opponents, paused]);

  // Knocked out, or out of time: the rest of the tournament is played out at
  // once, so the final standings (and everyone's stats) are ready on the
  // finish screen. Out of time, you sit out and fold every hand until the
  // blinds take your chips (or the others finish without you).
  // In the live series, out of time: you sit out the rest of the day (or until you're out); the next day starts with a full bank.
  useEffect(() => {
    if (!inWorld || !heroTimedOut || heroOut || runningOut || sessionOver) return;
    let cancelled = false;
    const gen = generation.current;
    const before = tour.handsDealt;
    tracked.current = { started: Number.MAX_SAFE_INTEGER, ended: Number.MAX_SAFE_INTEGER };
    setPlayingOut({ playersLeft: playersLeftIn(tour), entries: tour.players.length, handsDealt: tour.handsDealt });
    void runner
      .run({ kind: "sitOut", tour: withDrawn(tour), banks: banksRef.current }, (p) => {
        if (!cancelled && gen === generation.current) setPlayingOut(p);
      })
      .then(({ tour: done, banks: after, logs }) => {
        if (cancelled || gen !== generation.current) return;
        banksRef.current = after;
        countLogs(logs, done);
        const simulated = done.handsDealt - before;
        const stillIn = (done.players[latestEntry(done, HERO_PERSON)]?.stack ?? 0) > 0;
        pastLog.current = [
          ...pastLog.current,
          { hand: done.handsDealt + 0.5, lines: [{ key: "simulated", text: `Out of time: ${simulated} ${simulated === 1 ? "hand was" : "hands were"} played while you sat out${stillIn ? " to the end of the day" : ""}.`, kind: "win" }] },
        ];
        setPlayingOut(null);
        const at = stillIn ? tableOf(done, latestEntry(done, HERO_PERSON)) : null;
        const next = at !== null && canDeal(done, at) ? dealAt(done, at) : done;
        // Hands already on the table (counted from the logs above) aren't counted or listed again; your next deal is.
        const shown = next.tables[at ?? tableId]?.handNumber ?? 0;
        const fresh = at !== null && next !== done;
        tracked.current = fresh ? { started: 0, ended: 0 } : { started: shown, ended: shown };
        setTourState(next);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inWorld, heroTimedOut, heroOut, runningOut, sessionOver]);

  useEffect(() => {
    if (inWorld || !(heroOut || heroTimedOut) || reEntryOffer || runningOut || sessionOver) return;
    let cancelled = false;
    const gen = generation.current;
    const before = tour.handsDealt;
    // A re-entry booked for later: the event plays on until you're seated again.
    if (reEntryAt !== null) {
      setPlayingOut({ playersLeft: playersLeftIn(tour), entries: tour.players.length, handsDealt: tour.handsDealt });
      void runner
        .run({ kind: "wait", tour, banks: banksRef.current }, (p) => {
          if (!cancelled && gen === generation.current) setPlayingOut(p);
        })
        .then(({ tour: done, banks: after, logs }) => {
          if (cancelled || gen !== generation.current) return;
          banksRef.current = after;
          countLogs(logs, done);
          const simulated = done.handsDealt - before;
          if (simulated > 0) pastLog.current = [...pastLog.current, { hand: done.handsDealt + 0.5, lines: [{ key: "simulated", text: `${simulated} ${simulated === 1 ? "hand was" : "hands were"} played while you waited to re-enter.`, kind: "win" }] }];
          setPlayingOut(null);
          setReEntryLevel(null);
          const hero = latestEntry(done, HERO_PERSON);
          const at = tableOf(done, hero);
          setTourState(at !== null && canDeal(done, at) ? dealAt(done, at) : done);
        });
      return () => {
        cancelled = true;
      };
    }
    // Hands you sit out at your table aren't watched live: they're counted from the logs.
    tracked.current = { started: Number.MAX_SAFE_INTEGER, ended: Number.MAX_SAFE_INTEGER };
    setPlayingOut({ playersLeft: playersLeftIn(tour), entries: tour.players.length, handsDealt: tour.handsDealt });
    void runner
      .run({ kind: "playOut", tour, banks: banksRef.current }, (p) => {
        if (!cancelled && gen === generation.current) setPlayingOut(p);
      })
      .then(({ tour: done, banks: after, logs }) => {
        if (cancelled || gen !== generation.current) return;
        banksRef.current = after;
        countLogs(logs, done);
        const simulated = done.handsDealt - before;
        // Shown as its own block (a half-step number, so it is never taken for a hand on the table).
        if (simulated > 0) pastLog.current = [...pastLog.current, { hand: done.handsDealt + 0.5, lines: [{ key: "simulated", text: `The last ${simulated} ${simulated === 1 ? "hand was" : "hands were"} played out at once.`, kind: "win" }] }];
        setPlayingOut(null);
        setTourState(done);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroOut, heroTimedOut, reEntryOffer, runningOut, sessionOver, reEntryAt]);

  // ?autopilot in the address (for testing): your hands are played by a bot, at once.
  useEffect(() => {
    if (!heroToAct || !legal || !new URLSearchParams(window.location.search).has("autopilot")) return;
    const timer = window.setTimeout(() => {
      const action = chooseSkilledAction(botView(session.hand!, legal.seat), legal, opponents[0]!.skills, botRng.current, { equityTrials: 40, tournament: tourInfo(tour, HERO) });
      act(session, action, 2000);
    }, Math.max(0, animBusy.current.until - Date.now()) + 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroToAct, turnKey]);

  // Your clock: when the free 30 seconds and your bank are both gone, you check if you can, else fold.
  const turnElapsed = toAct === null ? 0 : Math.max(0, (paused && pausedAt.current !== null ? pausedAt.current : now) - turnStart.current.at);
  const clockNow = toAct === null ? null : turnClock(banks[toAct]!, turnElapsed);
  useEffect(() => {
    if (!heroToAct || !clockNow?.timedOut || !legal || paused) return;
    act(session, passiveAction(legal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroToAct, clockNow?.timedOut]);

  // Each remaining player's prize equity by ICM, from the stacks as currently shown.
  const icmNow = useMemo(() => {
    if (!showLeaderboard || playersLeftIn(tour) > ICM_LEADERBOARD_UP_TO) return new Map<number, number>();
    const payouts = options.payouts ?? [];
    // Everyone still in, at every table. At your table, stacks as shown, so a runout gives nothing away.
    const { ids, stacks: live } = icmStacks(tour);
    const stacks = ids.map((t, i) => {
      if (session.chairs[t]! < 0) return live[i]!;
      const handSeat = session.seats.indexOf(t);
      const state = handSeat >= 0 ? betting.players[handSeat]! : null;
      return shownResult || !state ? session.players[t]!.stack : state.stack + state.totalCommitted;
    });
    const equities = payouts.length ? icmEquities(stacks, payouts) : stacks.map(() => 0);
    return new Map(ids.map((t, i) => [t, equities[i]!]));
  }, [tour, session, betting, shownResult, options.payouts, showLeaderboard]);

  const [tableArea, areaSize] = useElementSize<HTMLElement>();
  const phone = usePhone();
  // Phone: the corner of the table area the game tiles sit in, and whether they stack or sit side
  // by side. Picked after each deal as the first corner clear of the seats (see mixTiles).
  const mixTilesRef = useRef<HTMLDivElement>(null);
  const [tileSpot, setTileSpot] = useState("bl col");
  // The two tiles' full size (with labels), kept from when they last showed whole.
  const tileSizes = useRef<{ width: number; height: number }[]>([]);
  useEffect(() => {
    if (!phone || !mixNow) return;
    // After the deal has landed: cards fly in from the middle.
    const timer = window.setTimeout(() => {
      const tiles = mixTilesRef.current;
      const area = tiles?.closest(".table-area")?.getBoundingClientRect();
      if (tiles && !tiles.classList.contains("line")) tileSizes.current = [...tiles.children].map((t) => t.getBoundingClientRect());
      const [one, two] = tileSizes.current;
      if (!tiles || !area || !one || !two) return;
      const seats = [...tiles.closest(".table-area")!.querySelectorAll(".plate, .seat-cards, .buttons")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 2);
      const shapes = {
        col: { w: Math.max(one.width, two.width), h: one.height + two.height + 3 },
        row: { w: one.width + two.width + 3, h: Math.max(one.height, two.height) },
        // The last resort: one slim line, no labels.
        line: { w: one.width + two.width - 6, h: 17 },
      };
      const covered = (spot: string) => {
        const [corner, shape] = spot.split(" ") as [string, "col" | "row" | "line"];
        const { w, h } = shapes[shape];
        const x0 = corner[1] === "r" ? area.right - 4 - w : area.left + 4;
        const y0 = corner[0] === "b" ? area.bottom - 4 - h : area.top + 4;
        return seats.reduce(
          (sum, r) => sum + Math.max(0, Math.min(r.right, x0 + w) - Math.max(r.left, x0)) * Math.max(0, Math.min(r.bottom, y0 + h) - Math.max(r.top, y0)),
          0,
        );
      };
      const spots = ["bl col", "br col", "tl col", "tr col", "bl row", "br row", "tl row", "tr row", "bl line", "br line", "tl line", "tr line"];
      const best = spots.find((spot) => covered(spot) === 0) ?? spots.reduce((a, b) => (covered(b) < covered(a) ? b : a));
      setTileSpot(best);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [phone, mixNow ? mixShortName(mixNow) : "", session.handNumber, session.tableSize, areaSize.width, areaSize.height]);
  const table = tableGeometry(areaSize.width, areaSize.height, session.tableSize, phone);
  // Players are spaced evenly round the table in chair order, turned so the
  // human always sits at the bottom. There are no empty seats.
  const seatedOrder = session.players
    .map((_, seat) => seat)
    .filter((seat) => session.chairs[seat]! >= 0)
    .sort((a, b) => session.chairs[a]! - session.chairs[b]!);
  const heroIndex = Math.max(0, seatedOrder.indexOf(HERO));
  const playerAngle = (tableSeat: number) =>
    seatAngle((seatedOrder.indexOf(tableSeat) - heroIndex + seatedOrder.length) % seatedOrder.length, seatedOrder.length);
  const insets = tableInsets(table);

  // Along the straight top and bottom the table edge runs flat; round the ends it curves.
  const onStraight = (angle: number) =>
    Math.abs(pointOnTable(table, angle, 0).x - table.cx) <= (table.width - table.height) / 2;
  // How wide a bet is: chips at 24px each plus the dollar label.
  const betHalfWidth = (amount: number) =>
    (display.chipMode ? (display.bbMode ? chipsInBb(amount / currentBb) : chipsFor(amount)).length * (phone ? 18 : 24) : chips(amount).length * (phone ? 6 : 8) + (phone ? 12 : 18)) / 2;
  // A bet sits just over the line. Round the ends, where the line runs up and down,
  // a wide bet reaches back sideways toward the player's chips, so it is pushed in
  // just far enough to stay clear of them (stacks there are at most 58px wide).
  const betInset = (angle: number, halfWidth: number) => {
    // (On a phone the chips are on the plate, not the table: nothing to keep clear of.)
    if (phone || onStraight(angle)) return insets.bet;
    const radians = (angle * Math.PI) / 180;
    const reach = halfWidth * Math.abs(Math.cos(radians)) + 13 * Math.abs(Math.sin(radians));
    return Math.max(insets.bet, insets.stack + 29 + 6 + reach);
  };

  // The logo, board and pot in the middle, by their fixed sizes round the centre
  // (the pot is widest with its "with bets" note).
  // (On a phone the logo is hidden and the board and pot are smaller.)
  const centreBoxes = phone
    ? hand.board2
      ? [{ x: table.cx, y: table.cy, halfWidth: 86, halfHeight: 31 }]
      : stud || draw
        ? [{ x: table.cx, y: table.cy, halfWidth: 40, halfHeight: 11 }]
        : [
        { x: table.cx, y: table.cy - 2, halfWidth: 92, halfHeight: 21 },
        { x: table.cx, y: table.cy + 30, halfWidth: 64, halfHeight: 11 },
        ]
    : [
    { x: table.cx, y: table.cy - 66, halfWidth: 86, halfHeight: 26 },
    { x: table.cx, y: table.cy + 10, halfWidth: 176, halfHeight: 45 },
    { x: table.cx, y: table.cy + 77, halfWidth: 102, halfHeight: 15 },
  ];

  // Where each bet sits, for keeping the dealer and blind buttons clear of them.
  // On a phone, the dealer and blind buttons placed so far this render, for the next seat's to keep clear of.
  const placedButtons: { x: number; y: number; halfWidth: number }[] = [];
  const betBoxes = result
    ? []
    : session.players.flatMap((_, tableSeat) => {
        const handSeat = session.seats.indexOf(tableSeat);
        const committed = handSeat >= 0 ? betting.players[handSeat]!.committed : 0;
        if (committed <= 0 || session.chairs[tableSeat]! < 0) return [];
        const angle = playerAngle(tableSeat);
        const halfWidth = betHalfWidth(committed);
        const point = pointOnTable(table, angle, betInset(angle, halfWidth));
        return [{ seat: tableSeat, x: point.x, y: point.y, halfWidth }];
      });

  // On a big screen: each player's plate and chips, for setting the dealer and blind buttons down in front of their player.
  const seatSpots = phone
    ? []
    : seatedOrder.map((tableSeat) => {
        const angle = playerAngle(tableSeat);
        const seat = pointOnTable(table, angle, insets.seat);
        // Cards over the plate (yours are bigger); see .seat in styles.css.
        const halfHeight = tableSeat === HERO ? 84 : 67;
        const chipsAt = pointOnTable(table, angle, insets.stack);
        const handSeat = session.seats.indexOf(tableSeat);
        const stack = shownResult || handSeat < 0 ? session.players[tableSeat]!.stack : betting.players[handSeat]!.stack + refundOf(handSeat);
        const piles = !display.chipMode ? 0 : (display.bbMode ? chipsInBb(stack / currentBb, true) : chipsForStack(stack)).length;
        // Chips in one row along the straight sides, in rows of two round the ends.
        const across = onStraight(angle) ? piles : Math.min(2, piles);
        const chipBox = display.chipMode
          ? { ...chipsAt, halfWidth: (across * 29) / 2, halfHeight: (Math.ceil(piles / Math.max(1, across)) * 29) / 2 }
          : { ...chipsAt, halfWidth: chips(stack).length * 4 + 9, halfHeight: 13 };
        return { tableSeat, plate: { x: seat.x, y: seat.y + halfHeight - 34 }, boxes: [{ ...seat, halfWidth: 75, halfHeight: tableSeat === HERO ? 78 : halfHeight }, ...(stack > 0 ? [chipBox] : [])] };
      });

  const newGame = () => {
    // A late registration is set up again from the lobby.
    if (HERO_ENTRY_MS > 0) return onRestart();
    generation.current++;
    setPlayingOut(null);
    const next = randomSeed();
    botRng.current = createRng(next ^ 0x9e3779b9);
    tracker.current = new StatTracker();
    fullTracker.current = new StatTracker();
    counted.current = new Set();
    liveCounted.current = new Set();
    met.current = new Set();
    tracked.current = { started: 0, ended: 0 };
    pastLog.current = [];
    viewRef.current = null;
    setInspected(null);
    setViewing(null);
    setFinishClosed(false);
    setChampionSeen(false);
    banksRef.current = Array.from({ length: fieldSize(next) }, () => startingBank());
    const nextOpponents = pickOpponents(pool, next, fieldSize(next) - 1);
    setSeed(next);
    setOpponents(nextOpponents);
    const fresh = startTournament(next, nextOpponents);
    const at = tableOf(fresh, HERO_PERSON)!;
    setDeclinedReEntry(false);
    lastTable.current = at;
    setTourState(dealAt(fresh, at));
  };

  // The latest action each player took on the current street, shown on their plate.
  const lastAction = new Map<number, ActionRecord>();
  for (const record of betting.log) {
    if (record.street === betting.street || record.type === "fold") lastAction.set(record.seat, record);
  }
  const winners = new Set(shownResult?.pots.flatMap((pot) => [...pot.winners, ...(pot.lowWinners ?? []), ...(pot.winners2 ?? [])].map((seat) => session.seats[seat]!)));
  const showdown = shownResult !== null && betting.status === "showdown";
  // After a showdown: the five cards that won the main pot (each winner's, if it was split).
  const cardKey = (c: Card) => `${c.rank}${c.suit}`;
  const winningCards = new Set<string>(
    showdown && draw && hand.config.game === "draw5"
      ? (shownResult!.pots[0]?.winners ?? []).flatMap((seat) => hand.holeCards[seat]!.map(cardKey))
      : showdown && draw && shownResult!.badugis
      ? [
          ...(shownResult!.pots[0]?.winners ?? []).flatMap((seat) => shownResult!.badugis![seat]?.cards.map(cardKey) ?? []),
          ...(shownResult!.pots[0]?.lowWinners ?? []).flatMap((seat) => shownResult!.lows![seat]?.cards.map(cardKey) ?? []),
        ]
      : showdown && draw
      ? (shownResult!.pots[0]?.winners ?? []).flatMap((seat) => shownResult!.lows![seat]!.cards.map(cardKey))
      : showdown && isStudLow(hand.config.game ?? "holdem")
      ? (shownResult!.pots[0]?.winners ?? []).flatMap((seat) => shownResult!.lows![seat]!.cards.map(cardKey))
      : showdown && (hand.board.length === 5 || stud)
      ? [
          ...(shownResult!.pots[0]?.winners ?? []).flatMap((seat) => bestHighFive(hand.config.game ?? "holdem", hand.holeCards[seat]!, hand.board).map(cardKey)),
          ...(shownResult!.pots[0]?.lowWinners ?? []).flatMap((seat) => shownResult!.lows![seat]!.cards.map(cardKey)),
        ]
      : [],
  );
  // Two boards: the second board's winning five, from the main pot's second half.
  const winningCards2 = new Set<string>(
    showdown && hand.board2?.length === 5
      ? (shownResult!.pots[0]?.winners2 ?? []).flatMap((seat) => bestHighFive(hand.config.game ?? "holdem", hand.holeCards[seat]!, hand.board2!).map(cardKey))
      : [],
  );
  const highlight = (card: Card | undefined, owner: "board" | "board2" | number) => {
    if (owner === "board2") {
      if (!card || winningCards2.size === 0) return "";
      return winningCards2.has(cardKey(card)) ? " card-win" : " card-dim";
    }
    if (!card || winningCards.size === 0) return "";
    if (winningCards.has(cardKey(card)) && (owner === "board" || winners.has(owner))) return " card-win";
    if (owner !== "board" && winningCards2.has(cardKey(card)) && winners.has(owner)) return " card-win";
    return owner === "board" || winners.has(owner) ? " card-dim" : "";
  };

  // ---- Animation bookkeeping ----
  // Mixed games: the game being dealt and how far into it the table is (on a phone, in the
  // corner of the table area, where the level clock is on a big screen).
  const mixTiles =
    mixNow && mixPlace ? (
      <div className={`mix-tiles${phone ? ` mix-tiles-corner ${tileSpot}` : ""}`} ref={mixTilesRef}>
        <div className="mix-tile" title={mixGameName(mixNow)}>
          <span className="mix-tile-label">Game</span>
          <span className="mix-tile-value">{mixShortName(mixNow)}</span>
        </div>
        <div className={`mix-tile${mixPlace.hand === mixPlace.per ? " mix-tile-last" : ""}`} title={mixNext ? `${mixGameName(mixNext.next)} next` : undefined}>
          <span className="mix-tile-label">Hand</span>
          <span className="mix-tile-value">
            {mixPlace.hand} of {mixPlace.per}
          </span>
        </div>
      </div>
    ) : null;

  // Where the pot sits, for chips swept into it and pushed out of it. On a phone the
  // pot is just under the board, beside a double board (see styles.css), or alone in the middle.
  const potPoint = phone
    ? hand.board2 ? { x: table.cx + 58, y: table.cy } : stud || draw ? { x: table.cx, y: table.cy } : { x: table.cx, y: table.cy + 30 }
    : { x: table.cx, y: table.cy + 77 };
  const burns = stud || draw ? 0 : boardShown.length >= 5 ? 3 : boardShown.length >= 4 ? 2 : boardShown.length >= 3 ? 1 : 0;
  // In a runout from preflop the flop comes a card a second, so its cards don't stagger.
  const flopTogether = !(runoutFrom !== null && runoutFrom < 3);
  /**
   * Sort Cards: a board card in its slot. Once the flop's three cards have landed,
   * they slide into order, highest first (the turn and river stay where they land).
   */
  const flopSlot = (board: readonly Card[], index: number, key: string, view: ReactNode, extraMs = 0) => {
    const sorted = display.sortCards && index < 3 && board.length >= 3;
    let shift = 0;
    if (sorted) {
      const order = [0, 1, 2].sort((a, b) => board[b]!.rank - board[a]!.rank || a - b);
      shift = order.indexOf(index) - index;
    }
    // After the last flop card has landed (0.42 s), and a moment to see it.
    const after = BURN_LEAD + (flopTogether ? 2 * BOARD_STEP : 0) + 420 + 300 + extraMs;
    return (
      <span
        key={key}
        className={`board-slot${sorted && shift !== 0 ? " board-sorting" : ""}`}
        style={{ "--sort-x": `calc(${shift} * (100% + var(--board-gap)))`, "--sort-delay": `${after}ms` } as CSSProperties}
      >
        {view}
      </span>
    );
  };
  const streetKey = `${session.handNumber}-${betting.street}-${result ? "end" : "live"}`;
  if (liveBets.current.key !== streetKey) {
    if (liveBets.current.items.length > 0) sweeping.current = { key: liveBets.current.key, items: liveBets.current.items };
    else if (!liveBets.current.key.startsWith(`${session.handNumber}-`)) sweeping.current = { key: "", items: [] };
    liveBets.current = { key: streetKey, items: [] };
  } else {
    liveBets.current.items = [];
  }
  const animKey = `${session.handNumber}-${boardShown.length}`;
  if (animBusy.current.key !== animKey) {
    const dealing = boardShown.length === 0 ? session.seats.length * 2 * DEAL_STEP + 350 : BURN_LEAD + 3 * BOARD_STEP + 350;
    animBusy.current = { key: animKey, until: Date.now() + dealing };
  }

  // ---- Sounds ----
  // The deal: a flick for every card going out, and a fanfare when the blinds go up.
  useEffect(() => {
    if (!session.hand || session.result) return;
    for (let i = 0; i < session.seats.length * 2; i++) sound.card(i * DEAL_STEP);
    if (blindsJustRose) sound.levelUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.handNumber]);
  // Each action: knocks, swishes and chips.
  const heardActions = useRef({ hand: 0, count: 0 });
  useEffect(() => {
    const log = betting.log;
    const heard = heardActions.current;
    if (heard.hand !== session.handNumber) heardActions.current = { hand: session.handNumber, count: 0 };
    const from = heardActions.current.count;
    heardActions.current.count = log.length;
    const record = log.length > from ? log[log.length - 1] : undefined;
    if (!record) return;
    if (record.allIn) return sound.allIn();
    if (record.type === "fold") return sound.fold();
    if (record.type === "check") return sound.check();
    const put = record.type === "call" ? record.amount : record.to;
    sound.chips(Math.min(9, 2 + Math.round(Math.log2(1 + put / blinds.bigBlind))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [betting.log.length, session.handNumber]);
  // A new street: the burn, then the cards.
  const heardBoard = useRef({ hand: 0, count: 0 });
  useEffect(() => {
    const before = heardBoard.current.hand === session.handNumber ? heardBoard.current.count : 0;
    heardBoard.current = { hand: session.handNumber, count: boardShown.length };
    if (boardShown.length <= before) return;
    // The last street's bets pushed in, then the burn.
    if (sweeping.current.items.length > 0) sound.chips(5);
    sound.burn(120);
    for (let k = 0; k < boardShown.length - before; k++) sound.card(BURN_LEAD + (flopTogether ? k * BOARD_STEP : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardShown.length, session.handNumber]);
  // A Stud runout street: a flick for each card going round.
  const heardStud = useRef({ hand: 0, shown: 7 });
  useEffect(() => {
    if (!studRunning) return;
    const before = heardStud.current.hand === session.handNumber ? heardStud.current.shown : studRunoutFrom!;
    heardStud.current = { hand: session.handNumber, shown: studShown };
    if (studShown <= before) return;
    const getting = hand.holeCards.filter((h) => h.length >= studShown).length;
    for (let k = 0; k < getting; k++) sound.card(k * DEAL_STEP);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studShown, session.handNumber]);
  // The pot pushed, a bust, the tournament won.
  const heardResult = useRef(0);
  useEffect(() => {
    if (!shownResult || heardResult.current === session.handNumber) return;
    heardResult.current = session.handNumber;
    const timer = window.setTimeout(() => {
      sound.pot();
      // A Quick Game has no busts (a lost stack is bought back), so no knockout sound.
      if (!QUICK_GAME && session.history[session.history.length - 1]?.players.some((p) => p.finalStack === 0 && p.startingStack > 0)) {
        // Winning has its own fanfare, on the champion's screen.
        if (!(isSessionOver(session) && session.players[HERO]!.stack > 0)) window.setTimeout(() => sound.bust(), 450);
      }
    }, AWARD_DELAY);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownResult]);
  // Your turn, your bank starting, and the last ten seconds ticking.
  useEffect(() => {
    if (heroToAct) sound.yourTurn();
  }, [heroToAct, turnKey]);
  const heroBankSecond = heroToAct && clockNow && clockNow.delayLeft === 0 ? Math.ceil(clockNow.bankLeft / 1000) : null;
  const heardBank = useRef<number | null>(null);
  useEffect(() => {
    const previous = heardBank.current;
    heardBank.current = heroBankSecond;
    if (heroBankSecond === null) return;
    if (previous === null) sound.bankStarts();
    else if (heroBankSecond < previous && heroBankSecond <= 10) sound.tick();
  }, [heroBankSecond]);

  // The hand log keeps every hand of the game, newest at the bottom; earlier
  // hands are kept as they were when they finished.
  const currentLines = handLogLines(session, !runningOut);
  const shownPast = pastLog.current.filter((block) => block.hand !== session.handNumber);
  const logLines = [...shownPast.flatMap((block) => block.lines), ...currentLines];

  const logEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: "nearest" });
  }, [logLines.length]);

  let status = "";
  // Nothing about who busted shows until an all-in runout is over.
  // The level clock: tournament time, plus your turn's time so far while you think.
  // Between hands the clock runs in real time (runout, awarding the pot, the deal)
  // up to the time the next deal charges anyway, so it never stops or jumps back.
  const betweenHands = result ? Math.min(Math.max(0, now - resultAt.current.at), handOverhead(options, session.seats.length)) : 0;
  const levelLeft = levelTimeLeft(session, heroToAct ? turnElapsed : betweenHands);
  // Late registration: time left on the same clock, while it is open.
  // On a split Day 1 your flight has its own clock (and its own late registration).
  const myFlight = tour.tables[tableId]?.flight ?? 0;
  const myLevels = splitFlights(tour) ? laneLevels(tour, myFlight) : tour.options;
  const lateClose = (splitFlights(tour) ? laneLateReg(tour, myFlight) : tour.options.lateRegistration)?.closeMs;
  /** Times you can book a re-entry for: the start of each level still to come while registration is open, and its last minutes. */
  const laterLevels: { value: number; label: string }[] = [];
  if (reEntryOffer && lateClose !== undefined) {
    const now = flightClock(tour, myFlight);
    for (let i = 1; i < tour.options.levels.length; i++) {
      const at = levelStartMs(myLevels, i);
      if (at >= lateClose) break;
      if (at > now) laterLevels.push({ value: at, label: `Start of level ${i + 1} (${tour.options.levels[i]!.smallBlind.toLocaleString()}/${tour.options.levels[i]!.bigBlind.toLocaleString()})` });
    }
    if (lateClose - 5 * 60_000 > now) laterLevels.push({ value: lateClose - 5 * 60_000, label: "Last call (5 minutes before registration closes)" });
  }
  const lateRegLeft = tour.registrationOpen && lateClose !== undefined ? Math.max(0, lateClose - (session.clockMs + (heroToAct ? turnElapsed : betweenHands))) : null;
  const prizeText = (place: number) => {
    const prize = prizeFor(session, place);
    return prize > 0 ? ` You win ${units(prize)}.` : " No prize.";
  };
  if (heroOut && !runningOut && tour.bracket) status = `You're out in ${(() => {
    const r = tour.bracket.bustRound[HERO];
    return r ? roundName(tour, r).toLowerCase() : "the bracket";
  })()}.${tour.registrationOpen ? "" : prizeText(placeOf(session, HERO)!)}`;
  else if (heroOut && !runningOut) status = `You finished ${ordinal(placeOf(session, HERO)!)} of ${playerCount}.${prizeText(placeOf(session, HERO)!)}`;
  else if (sessionOver && !runningOut) status = `You won the tournament!${prizeText(1)}`;
  else if (runningOut) status = "All-in!";
  else if (result) {
    const heroChange = session.players[HERO]!.stack - session.startStacks[HERO]!;
    status =
      heroChange > 0 ? `You won ${chips(heroChange)}.` : heroChange < 0 ? `You lost ${chips(-heroChange)}.` : "Hand over.";
  } else if (heroToAct) status = "Your turn.";
  else if (toAct !== null) status = `${session.players[toAct]!.name} is thinking…`;

  return (
    <div className={`app${display.fourColor ? " four-color" : ""}`}>
      {paused && (
        <div className="paused-cover" role="dialog" aria-label="Paused" onClick={() => setPaused(false)}>
          <div className="paused-box">
            <b>Paused</b>
            <span>You stepped away: the clocks, the bots and the series clock are stopped.</span>
            <button className="btn btn-raise" autoFocus onClick={() => setPaused(false)}>
              Carry on
            </button>
          </div>
        </div>
      )}
      <div className="rotate-hint" role="alert">
        <div className="rotate-hint-icon" aria-hidden="true">📱</div>
        <div className="rotate-hint-text">Turn your phone sideways</div>
        <div className="rotate-hint-sub">The table is laid out for a phone held in landscape.</div>
      </div>
      <header className="top-bar">
        <div className="top-title">
          <h1>McCade's Series of Poker</h1>
          {LIBRARY_EVENT && <span className="event-name">{eventTitle(LIBRARY_EVENT)}</span>}
          {QUICK_GAME && <span className="event-name">Quick Game · {QUICK_GAME.game.name}</span>}
        </div>
        <div className="tournament-info">
          {/* Phone mode: the level clock lives here, not in the corner of the table. */}
          {!QUICK_GAME && (
            <span className={`phone-clock${levelLeft !== null && levelLeft < 60_000 ? " soon" : ""}`}>
              {levelLeft === null ? "Final" : levelLeft > 0 ? formatBank(levelLeft) : "0:00"}
            </span>
          )}
          <span className="info-main">
            {QUICK_GAME ? "" : `${dayLabel}Level ${session.levelIndex + 1} · `}
            {/* A mixed event says which game is being played; so do draw games. */}
            {mixNow ? `${mixGameName(mixNow)} · ` : draw && `${DRAW_NAMES[hand.config.game as DrawGame]} · `}
            {options.bombPot
              ? `Bomb pot · Ante ${plain(blinds.ante)} each · Two boards`
              : shortDeck
              ? `Ante ${plain(blinds.ante)} each · Button blind ${plain(blinds.bigBlind)}`
              : stud
              ? `Ante ${plain(blinds.ante)} · Bring-in ${plain(blinds.smallBlind)} · Limits ${plain(blinds.bigBlind)}/${plain(blinds.bigBlind * 2)}`
              : `Blinds ${plain(blinds.smallBlind)}/${plain(blinds.bigBlind)} · ${limitNow ? `Limits ${plain(blinds.bigBlind)}/${plain(blinds.bigBlind * 2)}` : `Ante ${plain(blinds.ante)}`}`}
            {/* Double-board PLO: the usual blinds, two boards. */}
            {!options.bombPot && hand.config.boards === 2 && " · Two boards"}
            {blindsJustRose && <span className="blinds-up">{stud || limitNow ? "Limits up" : "Blinds up"}</span>}
            {mixNext && <span className="mix-next">{mixNext.left === 0 ? `${mixGameName(mixNext.next)} next hand` : `${mixGameName(mixNext.next)} in ${mixNext.left + 1} hands`}</span>}
            {choice && (
              <span className="mix-next">
                {choiceBy === "You" ? "Your call" : `${choiceBy}'s call`}
                {choiceNext ? ` · ${choiceNext === "You" ? "you call" : `${choiceNext} calls`} ${choice.left === 0 ? "next hand" : `in ${choice.left + 1} hands`}` : ""}
              </span>
            )}
            {choiceEvent && tableOf(tour, HERO) !== null && (
              <label className="mix-call" title="The game you call when it's your turn (for an orbit)">
                Your call{" "}
                <select value={heroPick ?? -1} onChange={(e) => setHeroPick(Number(e.target.value) < 0 ? undefined : Number(e.target.value))}>
                  <option value={-1}>Auto (what suits your spot)</option>
                  {choiceGames.map((g, i) => (
                    <option key={g.code} value={i}>
                      {mixGameName(g)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </span>
          <span hidden={!!QUICK_GAME}>
            {upcoming
              ? `Next: ${options.bombPot ? `ante ${plain(upcoming.ante)}` : stud ? `limits ${plain(upcoming.bigBlind)}/${plain(upcoming.bigBlind * 2)}` : `${plain(upcoming.smallBlind)}/${plain(upcoming.bigBlind)}`} ${
                  levelLeft !== null
                    ? levelLeft > 0
                      ? `in ${formatBank(levelLeft)}`
                      : "next hand"
                    : `in ${handsLeft} ${handsLeft === 1 ? "hand" : "hands"}`
                }`
              : "Final level"}
          </span>
          <span>Hand {session.handLabel ?? session.handNumber}</span>
          {seriesTimes && (
            <span className="series-clock-chip" title="The series clock: the date and time at your table">
              {(() => {
                const at = seriesTimeAt(tour, seriesTimes, tour.tables[tableId]?.flight ?? 0, session.clockMs);
                const d = new Date(at);
                return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })}`;
              })()}
            </span>
          )}
          {tour.options.bounty && (
            <span
              className="bounty-chip"
              title={
                tour.options.bounty.kind === "knockout"
                  ? `Every player carries a ${dollars(tour.options.bounty.amount)} bounty, paid in cash to whoever knocks them out (split on a chopped pot). The winner keeps their own.`
                  : `${dollars(tour.options.bounty.amount)} of every buy-in goes into mystery bounties. From Day ${tour.options.bounty.fromDay ?? 2}, once registration has closed, every knockout draws a random envelope.`
              }
            >
              {(() => {
                const b = tour.options.bounty;
                const mine = tour.players.reduce((sum, p) => sum + (isYou(p.id) ? (tour.bounties?.won[p.id] ?? 0) : 0), 0);
                const env = tour.bounties?.envelopes;
                const head =
                  b.kind === "knockout"
                    ? `Bounty ${dollars(b.amount)}`
                    : env
                      ? `Mystery bounties: ${env.length} left, top ${dollars(Math.max(0, ...env))}`
                      : `Mystery bounties from Day ${b.fromDay ?? 2}`;
                return mine > 0 ? `${head} · yours ${dollars(mine)}` : head;
              })()}
            </span>
          )}
          {lateRegLeft !== null && (
            <span className="late-reg" title="Late registration: new players can still buy in">
              Late reg {formatBank(lateRegLeft)} · {tour.players.length} entries
            </span>
          )}
          {bankroll !== null && (
            <span className="bankroll-chip" title="Your career bankroll: buy-ins paid so far come off it, prizes go in">
              Bankroll {units(bankroll)}
            </span>
          )}
          {QUICK_GAME ? (
            <span className="table-label">{QUICK_GAME.setup.bigBlinds} big blinds every hand</span>
          ) : (
            <>
              <span className="table-label">{activeTables(tour).length === 1 && !tour.registrationOpen ? "Final table" : `Table ${tableId + 1}`}</span>
              <span>{runningOut ? playersLeft + session.seats.filter((t) => session.players[t]!.stack === 0).length : playersLeft} of {playerCount} left</span>
            </>
          )}
          {/* The buttons always sit together on their own line, in the same place. */}
          <div className="top-buttons">
          {!QUICK_GAME && (
            <button className="test-toggle leaderboard-button" onClick={() => setShowLeaderboard(true)}>
              <span className="top-icon" aria-hidden="true">🏆</span>
              <span className="top-text">Leaderboard</span>
              <span className="top-short" aria-hidden="true">Leaders</span>
            </button>
          )}
          <button
            className="test-toggle leaderboard-button menu-return"
            onClick={() => {
              // Leaving keeps your seat: the event is saved as it stands (mid-hand too) for Continue.
              // A Quick Game is just left: there's nothing to keep.
              if (QUICK_GAME) onQuit();
              else if (SKIP_MENU) {
                if (window.confirm("Leave this event and go back to the menu? The event will be lost.")) onQuit();
              } else void saveNow().then(() => onQuit());
            }}
            title={QUICK_GAME ? "Leave the table and go back to the menu" : SKIP_MENU ? "Back to the menu" : "Back to the menu: your seat is saved, press Continue to come back"}
          >
            <span className="top-icon" aria-hidden="true">☰</span>
            <span className="top-text">Menu</span>
            <span className="top-short" aria-hidden="true">Menu</span>
          </button>
          {!QUICK_GAME && (
            <button className="test-toggle leaderboard-button" onClick={() => setShowStructure(true)}>
              <span className="top-icon" aria-hidden="true">📋</span>
              <span className="top-text">Structure</span>
              <span className="top-short" aria-hidden="true">Levels</span>
            </button>
          )}
          <button className="test-toggle leaderboard-button" onClick={() => setShowRules(true)} title="How to play this game">
            <span className="top-icon" aria-hidden="true">📖</span>
            <span className="top-text">Rules</span>
            <span className="top-short" aria-hidden="true">Rules</span>
          </button>
          <button className="test-toggle leaderboard-button" onClick={() => setShowOptions(true)}>
            <span className="top-icon" aria-hidden="true">⚙️</span>
            <span className="top-text">Options</span>
            <span className="top-short" aria-hidden="true">Options</span>
          </button>
          </div>
        </div>
      </header>

      <main className="layout">
        <section
          className={`table-area table-theme-${!QUICK_GAME && activeTables(tour).length === 1 && !tour.registrationOpen && !splitFlights(tour) ? "final" : colorFor(tour)}`}
          aria-label="Poker table"
          ref={tableArea}
        >
          {phone && mixTiles}
          {/* The level clock, big, in the corner behind the table. */}
          <div className={`level-clock${levelLeft !== null && levelLeft < 60_000 ? " soon" : ""}`} aria-label="Level clock">
            <div className="level-clock-level">{QUICK_GAME ? QUICK_GAME.game.name : `${dayLabel}Level ${session.levelIndex + 1}`}</div>
            {mixNow && <div className="level-clock-game">{mixGameName(mixNow)}</div>}
            <div className="level-clock-time">
              {QUICK_GAME ? `Hand ${session.handNumber}` : levelLeft === null ? "Final" : levelLeft > 0 ? formatBank(levelLeft) : "0:00"}
            </div>
            <div className="level-clock-blinds">
              {options.bombPot
                ? `ante ${plain(blinds.ante)} each`
                : shortDeck
                ? `button ${plain(blinds.bigBlind)} · ante ${plain(blinds.ante)} each`
                : stud
                ? `${plain(blinds.bigBlind)} / ${plain(blinds.bigBlind * 2)} · ante ${plain(blinds.ante)} · bring-in ${plain(blinds.smallBlind)}`
                : `${plain(blinds.smallBlind)} / ${plain(blinds.bigBlind)} · ${limitNow ? `limits ${plain(blinds.bigBlind)} / ${plain(blinds.bigBlind * 2)}` : `ante ${plain(blinds.ante)}`}`}
            </div>
            {upcoming && (
              <div className="level-clock-next">
                {levelLeft === 0 ? "Up next hand: " : "Next: "}
                {options.bombPot ? `ante ${plain(upcoming.ante)}` : stud ? `${plain(upcoming.bigBlind)} / ${plain(upcoming.bigBlind * 2)}` : `${plain(upcoming.smallBlind)} / ${plain(upcoming.bigBlind)}`}
              </div>
            )}
            {lateRegLeft !== null && (
              <div className="level-clock-latereg">
                Late reg closes in {formatBank(lateRegLeft)} · {tour.players.length} entries
              </div>
            )}
          </div>
          <div
            className="felt"
            style={
              {
                left: table.left,
                top: table.top,
                width: table.width,
                height: table.height,
                borderWidth: table.rail,
                // The final table's travelling gleam runs round the rail.
                "--rail-width": `${table.rail}px`,
              } as CSSProperties
            }
          >
            <div className="felt-inner" style={{ inset: table.ring, borderWidth: table.line }}>
              <div className="centre">
                {QUICK_GAME ? (
                  <div className="felt-table">Quick Game</div>
                ) : activeTables(tour).length === 1 && !tour.registrationOpen && !tour.tables[tableId]!.broken ? (
                  <div className="felt-table felt-table-final">Final Table</div>
                ) : (
                  <div className="felt-table">Table {tableId + 1}</div>
                )}
                {!phone && mixTiles}
                <div className="logo" aria-hidden="true">
                  <span className="logo-name">McCade's</span>
                  <span className="logo-line">Series of Poker</span>
                </div>
                <div className={`board${boardShown2 ? " board-double" : ""}`}>
                  {/* One burn card goes face down before each street. */}
                  <div className="burn-pile" aria-label={`${burns} burned`}>
                    {Array.from({ length: burns }, (_, k) => (
                      <CardView key={`${session.handNumber}-burn${k}`} small className="burn-in" style={{ "--burn-offset": `${k * 3}px` } as CSSProperties} />
                    ))}
                  </div>
                  {/* Stud: no board, only the one community card when the deck runs short on seventh street. */}
                  {(stud || draw ? boardShown.map((_, i) => i) : [0, 1, 2, 3, 4]).map((index) => {
                    const card = boardShown[index];
                    if (!card) return <span key={index} className="card card-empty" />;
                    // The flop's three cards land one after another, after the burn.
                    const delay = BURN_LEAD + (index < 3 && flopTogether ? index * BOARD_STEP : 0);
                    const view = (
                      <CardView
                        key={`${session.handNumber}-b${index}`}
                        card={card}
                        className={"board-in" + highlight(card, "board")}
                        style={{ "--board-delay": `${delay}ms` } as CSSProperties}
                      />
                    );
                    return stud || draw ? view : flopSlot(boardShown, index, `${session.handNumber}-b${index}`, view);
                  })}
                  {sidePots.length > 0 && (
                    // Side pots sit beside the board, each with what's in it.
                    <div className="side-pots" aria-label="Side pots">
                      {sidePots.map((amount, i) => (
                        <div key={i} className="side-pot">
                          <ChipStack amount={amount} />
                          <span className="pot-name">
                            {sidePots.length > 1 ? `Side pot ${i + 1}` : "Side pot"}{chipMode ? ` ${chips(amount)}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {boardShown2 && (
                  // Double Board Bomb Pot: the second board, dealt card for card with the first; half of each pot rides on it.
                  <div className="board board-double board-second" aria-label="Second board">
                    {[0, 1, 2, 3, 4].map((index) => {
                      const card = boardShown2[index];
                      if (!card) return <span key={index} className="card card-empty" />;
                      const delay = BURN_LEAD + (index < 3 && flopTogether ? index * BOARD_STEP : 0) + 120;
                      return flopSlot(
                        boardShown2,
                        index,
                        `${session.handNumber}-c${index}`,
                        <CardView
                          key={`${session.handNumber}-c${index}`}
                          card={card}
                          className={"board-in" + highlight(card, "board2")}
                          style={{ "--board-delay": `${delay}ms` } as CSSProperties}
                        />,
                        120,
                      );
                    })}
                  </div>
                )}
                <div className="pot">
                  {!shownResult && <ChipStack amount={sidePots.length > 0 ? middlePots[0]! : potInMiddle - refunded} />}
                  {sidePots.length > 0 && <span className="pot-name">Main pot{chipMode ? ` ${chips(middlePots[0]!)}` : ""}</span>}
                </div>
              </div>
            </div>
          </div>

          {session.players.map((player, tableSeat) => {
            // Players knocked out before this hand have left the table.
            if (session.chairs[tableSeat]! < 0) return null;
            const handSeat = session.seats.indexOf(tableSeat);
            const dealtIn = handSeat >= 0;
            const state = dealtIn ? betting.players[handSeat]! : null;
            const stack = shownResult || !state ? player.stack : state.stack + refundOf(handSeat);
            const action = dealtIn ? lastAction.get(handSeat) : undefined;
            // Cards are tabled at a showdown, and as soon as an all-in runout starts.
            // Showtime: a folded hand goes face up for everyone.
            const reveal = dealtIn && (tableSeat === HERO || ((showdown || runningOut) && !state!.folded) || (showtime && state!.folded));
            const holeCount = hand.holeCards[handSeat]?.length ?? 2;
            // Omaha's four or five cards go out faster, so a deal takes about as long as Hold'em's two.
            const dealStep = (DEAL_STEP * 2) / holeCount;
            const allInNow = dealtIn && state!.allIn && !state!.folded && !shownResult && refundOf(handSeat) === 0;
            const rank = showdown && dealtIn ? result!.ranks[handSeat] : null;
            const place = placeOf(session, tableSeat);
            const out = !runningOut && place !== null && place > 1;
            const profile = profileOf(tableSeat);
            // A plate opens a card when there is something to show: stats for anyone, skills for opponents.
            // Opponents always open (for your notes); you open when See Stats is on.
            const canOpen = display.seeStats || profile !== null;
            const noteText = profile !== null ? noted.get(profile.id) : undefined;
            const classes = [
              "seat",
              tableSeat === toAct ? "seat-active" : "",
              state?.folded ? "seat-folded" : "",
              !dealtIn ? "seat-out" : "",
              winners.has(tableSeat) ? "seat-winner" : "",
              allInNow ? "seat-allin" : "",
            ].join(" ");
            // Dealer's Choice: this player called the game being dealt.
            const calledGame = !!choice && session.chairs[tableSeat] === choice.chooserChair;
            const markers = [
              tableSeat === session.button ? "D" : "",
              !stud && handSeat >= 0 && handSeat === betting.smallBlindSeat ? "SB" : "",
              !stud && handSeat >= 0 && handSeat === betting.bigBlindSeat ? "BB" : "",
            ].filter(Boolean);
            const angle = playerAngle(tableSeat);
            // On a phone the end seats can reach past the edge of a short, wide table area: keep each plate on screen.
            const seatOnTable = pointOnTable(table, angle, insets.seat);
            const seatPoint = phone
              ? {
                  x: Math.min(areaSize.width - 49, Math.max(49, seatOnTable.x)),
                  // Keep the top seats' cards clear of the top strip (a Stud seat, up cards over the plate, is taller).
                  y: Math.max(stud ? 37 : 31, seatOnTable.y),
                }
              : seatOnTable;
            const stackPoint = pointOnTable(table, angle, insets.stack);
            // On a phone the buttons sit just past the edge of the player's own bet: on the
            // player's right if that is clear of every other bet, else on the left.
            const ownBet = betBoxes.find((box) => box.seat === tableSeat);
            const myBetInset = betInset(angle, ownBet?.halfWidth ?? 30);
            const betPoint = pointOnTable(table, angle, myBetInset);
            const fromCentre = Math.max(1, Math.hypot(betPoint.x - table.cx, betPoint.y - table.cy));
            const discsHalf = (markers.length * (phone ? 24 : 34) - 4) / 2;
            const shiftFor = (gap: number) => ((gap / fromCentre) * 180) / Math.PI;
            // Half the height of a button disc (smaller on a phone).
            const discHalfHeight = phone ? 9 : 15;
            // How far the buttons at a point would cover the board, the pot and the bets (0: clear).
            // The player's own bet counts only when asked: the spots beside it are already a gap away.
            const covering = (point: { x: number; y: number }, ownToo = false) => {
              const over = (box: { x: number; y: number; halfWidth: number }, halfHeight: number) =>
                Math.max(0, box.halfWidth + discsHalf + 2 - Math.abs(point.x - box.x)) *
                Math.max(0, halfHeight + discHalfHeight + 2 - Math.abs(point.y - box.y));
              return (
                centreBoxes.reduce((sum, box) => sum + over(box, box.halfHeight), 0) +
                betBoxes.reduce((sum, box) => sum + (box.seat === tableSeat && !ownToo ? 0 : over(box, phone ? 9 : 13)), 0) +
                placedButtons.reduce((sum, box) => sum + over(box, discHalfHeight), 0)
              );
            };
            // (On a phone, where the line curves tightly, the spots beside the bet can still reach it.)
            const clearOfBets = (point: { x: number; y: number }) => covering(point, phone) === 0;
            const ownHalf = ownBet?.halfWidth ?? 30;
            const gap = ownHalf + discsHalf + 6;
            const right = angle - shiftFor(gap);
            const left = angle + shiftFor(gap);
            const rightPoint = pointOnTable(table, right, myBetInset);
            const leftPoint = pointOnTable(table, left, myBetInset);
            // On a phone the plate sits behind the bet, over the rail, so first try a little
            // further along the line either way, then in toward the middle.
            const phoneSpots = phone
              ? [
                  pointOnTable(table, angle - shiftFor(gap + discsHalf * 2 + 4), myBetInset),
                  pointOnTable(table, angle + shiftFor(gap + discsHalf * 2 + 4), myBetInset),
                  pointOnTable(table, angle - shiftFor(discsHalf + 4), myBetInset + 16),
                  pointOnTable(table, angle + shiftFor(discsHalf + 4), myBetInset + 16),
                  pointOnTable(table, angle - shiftFor(gap), myBetInset + 20),
                  pointOnTable(table, angle + shiftFor(gap), myBetInset + 20),
                ]
              : [];
            // (If none is clear on a phone, the spot that covers least.)
            // On a big screen they sit in front of the player, beside their chips (`buttonSpot`).
            const buttonPoint = phone
              ? ([rightPoint, leftPoint, ...phoneSpots].find(clearOfBets) ??
                [rightPoint, leftPoint, ...phoneSpots].reduce((best, spot) => (covering(spot, true) < covering(best, true) ? spot : best)))
              : markers.length === 0
                ? stackPoint
                : buttonSpot(
                    table,
                    angle,
                    { halfWidth: discsHalf, halfHeight: discHalfHeight },
                    seatSpots.find((s) => s.tableSeat === tableSeat)!.plate,
                    seatSpots.filter((s) => s.tableSeat !== tableSeat).map((s) => s.plate),
                    [...seatSpots.flatMap((s) => s.boxes), ...betBoxes.map((b) => ({ ...b, halfHeight: 13 })), ...centreBoxes],
                  );
            if (phone && markers.length > 0) placedButtons.push({ ...buttonPoint, halfWidth: discsHalf });
            // Along the straight top and bottom there is room to lay chips in one row.
            const onStraightSide =
              Math.abs(pointOnTable(table, angle, 0).x - table.cx) <= (table.width - table.height) / 2;
            // What the plate says under the name: a finishing place, a shown hand, or the last action.
            const plateLine = out
              ? `Out · ${ordinal(place)}`
              : showdown && draw && dealtIn && (result!.lows?.[handSeat] || rank) && !state!.folded
                ? (describeShown(hand.config.game ?? "holdem", rank, result!.lows?.[handSeat], result!.badugis?.[handSeat]) ?? " ")
              : rank && isStudLow(hand.config.game ?? "holdem")
                ? (describeShown(hand.config.game ?? "holdem", rank, result!.lows?.[handSeat]) ?? " ")
                : rank && result!.ranks2?.[handSeat]
                ? // Two boards: each board's hand, in short ("Flush | Two pair").
                  `${describeHand(rank).split(",")[0]} | ${describeHand(result!.ranks2[handSeat]!).split(",")[0]}`
                : rank
                ? `${describeHand(rank)}${result!.lows?.[handSeat] ? ` · ${describeLow(result!.lows[handSeat]!)}` : ""}`
                : action
                  ? actionText(action, hand.config.game)
                  : stack === 0 && dealtIn
                    ? "All-in"
                    : " ";

            return (
              <div key={tableSeat}>
                <div className={classes} style={at(seatPoint)}>
                  {stud ? (
                    <div className={`seat-cards seat-cards-four seat-cards-stud${tableSeat === HERO ? " stud-hero" : ""}`}>
                      {dealtIn &&
                        hand.holeCards[handSeat]!.slice(0, studShown).map((c, round, cards) => {
                          // Sort Cards: your down cards slide into order among the down cards' places.
                          const studLayout = tableSeat === HERO && display.sortCards && sortedHand === session.handNumber ? sortStudCards(hand.config.game!, cards) : null;
                          const studShift = studLayout ? studLayout.place[round]! - round : 0;
                          // Up cards (third to sixth) face up for everyone; down cards only to you, or at a showdown.
                          const faceUp = isUpCard(round) || reveal;
                          // Each street goes round the players still in from the dealer's left, a card at a time.
                          const n = session.seats.length;
                          const from = session.seats.indexOf(session.button);
                          const offset = (s: number) => (s - from - 1 + n) % n;
                          const order =
                            round < 3
                              ? round * n + offset(handSeat)
                              : hand.holeCards.filter((h, s) => h.length > round && offset(s) < offset(handSeat)).length;
                          const style = {
                            "--dx": `${table.cx - seatPoint.x}px`,
                            "--dy": `${table.cy - seatPoint.y}px`,
                            "--deal-delay": `${order * (round < 3 ? (DEAL_STEP * 2) / 3 : DEAL_STEP)}ms`,
                            // Cards overlap, each on the one before it: stacked by their place, so every corner shows.
                            ...(studLayout
                              ? { "--sort-x": studShift, position: "relative", zIndex: studLayout.place[round]!, transitionDelay: cards.length >= 7 ? `${SORT_AFTER_BOARD_MS}ms` : "0ms" }
                              : {}),
                          } as CSSProperties;
                          return (
                            <CardView
                              key={`${session.handNumber}-${round}`}
                              card={faceUp ? c : undefined}
                              small={tableSeat !== HERO}
                              className={(state!.folded ? "deal-in muck" : "deal-in") + (isUpCard(round) ? " stud-up" : " stud-down") + (studLayout && !isUpCard(round) ? " stud-sorted" : "") + highlight(faceUp ? c : undefined, tableSeat)}
                              style={style}
                            />
                          );
                        })}
                    </div>
                  ) : (
                  <div
                    className={draw && tableSeat === HERO ? `seat-cards draw-hand${canDraw ? " draw-picking" : ""}` : `seat-cards${holeCount > 2 ? " seat-cards-four" : ""}${holeCount > 2 && tableSeat === HERO && display.sortCards ? " hole-grid" : ""}`}
                    style={{ "--cols": Math.max(2, holeCount - 2) } as CSSProperties}
                  >
                    {dealtIn &&
                      Array.from({ length: holeCount }, (_, round) => {
                        // Dealt one at a time from the small blind round, flying in from the middle;
                        // on a fold the cards slide back toward the middle and vanish.
                        const n = session.seats.length;
                        const order = round * n + ((handSeat - session.seats.indexOf(session.button) - 1 + n) % n);
                        // Draw games: a card thrown away is replaced by a new one dealt in from the middle.
                        const swaps = draw || swapGame ? swapsAt(handSeat, round) : 0;
                        const style = {
                          "--dx": `${table.cx - seatPoint.x}px`,
                          "--dy": `${table.cy - seatPoint.y}px`,
                          "--deal-delay": `${swaps > 0 ? round * 90 : order * dealStep}ms`,
                        } as CSSProperties;
                        const card = (
                          <CardView
                            key={`${session.handNumber}-${round}-${swaps}`}
                            card={reveal ? hand.holeCards[handSeat]![round] : undefined}
                            small={tableSeat !== HERO}
                            className={(state!.folded ? (showtime ? "deal-in showtime-folded" : "deal-in muck") : "deal-in") + highlight(reveal ? hand.holeCards[handSeat]![round] : undefined, tableSeat)}
                            style={style}
                          />
                        );
                        if (draw && tableSeat !== HERO && display.sortCards) {
                          // Sort Cards: a draw hand shown down reads high to low too, the cards that hurt it at the right.
                          const layout = reveal && !state!.folded ? sortDrawCards(hand.config.game as DrawGame, hand.holeCards[handSeat]!) : null;
                          const shift = layout ? layout.place[round]! - round : 0;
                          return (
                            <span key={`${session.handNumber}-${round}`} className="sort-slot" style={{ translate: `calc(${shift} * var(--sort-step, calc(100% + 4px))) 0px`, zIndex: round + shift }}>
                              {card}
                            </span>
                          );
                        }
                        if (draw && tableSeat === HERO) {
                          const chosen = canDraw && pickedNow.includes(round);
                          const slot = (
                            <span
                              key={`${session.handNumber}-${round}-${swaps}`}
                              className={`draw-slot${chosen ? " draw-chosen" : ""}`}
                              onClick={canDraw ? () => togglePick(round) : undefined}
                              title={canDraw ? (chosen ? "Keep this card" : "Throw this card away") : undefined}
                            >
                              {card}
                            </span>
                          );
                          if (!display.sortCards) return slot;
                          // Sort Cards: the hand reads high to low, the cards that hurt it at the right and a little lower.
                          // Clicking still picks the card you click, wherever it sits.
                          if (round === holeCount - 1) heroLandsMs.current = order * dealStep + DEAL_LAND_MS;
                          const layout = sortedHand === session.handNumber ? sortDrawCards(hand.config.game as DrawGame, hand.holeCards[handSeat]!) : null;
                          const shift = layout ? layout.place[round]! - round : 0;
                          const idle = !!layout?.idle[round] && !state!.folded;
                          return (
                            <span
                              key={`${session.handNumber}-${round}`}
                              className="sort-slot"
                              style={{ translate: `calc(${shift} * var(--sort-step, calc(100% + 4px))) ${idle ? "10px" : "0px"}`, zIndex: round + shift, transitionDelay: (betting.drawsDone ?? 0) > 0 ? `${SORT_AFTER_BOARD_MS}ms` : "0ms" }}
                            >
                              {slot}
                            </span>
                          );
                        }
                        if (tableSeat === HERO && canDraw && discarding) {
                          // Crazy Pineapple and Watermelon: click the card to throw away.
                          const chosen = pickedNow.includes(round);
                          return (
                            <span
                              key={`${session.handNumber}-${round}`}
                              className={`draw-slot${chosen ? " draw-chosen" : ""}`}
                              style={{ cursor: "pointer" }}
                              onClick={() => setPicked({ key: pickKey, cards: chosen ? [] : [round] })}
                              title={chosen ? "Keep this card" : "Throw this card away"}
                            >
                              {card}
                            </span>
                          );
                        }
                        if (tableSeat !== HERO || !display.sortCards) return card;
                        // Sort Cards: each card slides to its place (once all are dealt).
                        if (round === holeCount - 1) heroLandsMs.current = order * dealStep + DEAL_LAND_MS;
                        if (holeCount > 2) {
                          // Omaha: a 2x2 grid, the two cards your hand uses in front, the other two behind and above.
                          const grid = sortedHand === session.handNumber ? gridHoleCards(hand.holeCards[handSeat]!, boardShown) : null;
                          // Five cards: three behind, the two in front centred under them.
                          const backCount = holeCount - 2;
                          const front = grid ? grid.front.indexOf(round) : round >= backCount ? round - backCount : -1;
                          const col = front >= 0 ? front + (backCount - 2) / 2 : grid ? grid.back.indexOf(round) : round;
                          const row = front >= 0 ? 1 : 0;
                          return (
                            <span
                              key={`${session.handNumber}-${round}`}
                              className={`grid-slot${row === 1 ? " grid-front" : ""}`}
                              style={{ "--col": col, "--row": row, transitionDelay: boardShown.length >= 3 ? `${SORT_AFTER_BOARD_MS}ms` : "0ms" } as CSSProperties}
                            >
                              {card}
                            </span>
                          );
                        }
                        const layout = sortedHand === session.handNumber ? sortHoleCards(hand.holeCards[handSeat]!, boardShown) : null;
                        const shift = layout ? layout.order.indexOf(round) - round : 0;
                        const idle = !!layout?.idle[round] && !state!.folded;
                        return (
                          <span
                            key={`${session.handNumber}-${round}`}
                            className="sort-slot"
                            style={{ translate: `calc(${shift} * (100% + 4px)) ${idle ? "10px" : "0px"}`, transitionDelay: boardShown.length >= 4 ? `${SORT_AFTER_BOARD_MS}ms` : "0ms" }}
                          >
                            {card}
                          </span>
                        );
                      })}
                  </div>
                  )}
                  <div className={player.team ? "plate-stack" : "plate-solo"}>
                  {player.team &&
                    (() => {
                      // Tag Team: the teammate waiting behind, their card peeking out above the one playing.
                      const behind = profileOfPerson(player.team.behindPerson);
                      const behindPerson = player.team.behindPerson;
                      const openBehind = display.seeStats || behind !== null;
                      return (
                        <div
                          className={`plate plate-behind${behind ? "" : " plate-hero"}${openBehind ? " plate-clickable" : ""}`}
                          onClick={openBehind ? () => inspect(tableSeat, behindPerson) : undefined}
                          style={behind ? ({ "--main": behind.colors.main, "--accent": behind.colors.accent } as CSSProperties) : (plateStyle(HERO_PLAYER) as CSSProperties)}
                          title={`${player.team.behind} sits behind ${player.team.playing}: either can tag in between hands`}
                        >
                          <span className="plate-behind-name">{player.team.behind}</span>
                          <span className={`fi fi-${countryCode(behind?.country ?? HERO_PROFILE.country)} flag`} />
                        </div>
                      );
                    })()}
                  <div
                    className={`plate${tableSeat === HERO && heroSeated ? " plate-hero" : ""}${canOpen ? " plate-clickable" : ""}`}
                    style={profile ? ({ "--main": profile.colors.main, "--accent": profile.colors.accent } as CSSProperties) : (plateStyle(HERO_PLAYER) as CSSProperties)}
                    onClick={canOpen ? () => inspect(tableSeat) : undefined}
                    onMouseEnter={noteText ? (e) => setNoteHover({ text: noteText, box: e.currentTarget.getBoundingClientRect() }) : undefined}
                    onMouseLeave={noteText ? () => setNoteHover(null) : undefined}
                  >
                    <div className="plate-name">
                      <span className="plate-name-text">{player.name}</span>
                      {profile && isExpertIn(profile, tour.options.game) && (
                        <span className="plate-expert" title={`${SPECIALTY_NAMES[specialtyOf(tour.options.game)]} expert`} aria-label="Expert in this game">
                          ★
                        </span>
                      )}
                      {noteText && (
                        <span className="plate-note" aria-label="You have notes on this player">
                          ✎
                        </span>
                      )}
                      <span className={`fi fi-${countryCode(profile?.country ?? HERO_PROFILE.country)} flag`} title={profile?.country ?? HERO_PROFILE.country} />
                    </div>
                    {phone ? (
                      // On a phone the chips aren't on the table: the stack is on the plate, by the last action.
                      <div className="plate-action plate-phone-line">
                        {stack > 0 && !out && <span className="plate-chips">{chips(stack)}</span>}
                        <span className="plate-phone-action">{plateLine}</span>
                      </div>
                    ) : (
                      <div className="plate-action">{plateLine}</div>
                    )}
                    {!out && (() => {
                      const onClock = toAct === tableSeat && clockNow && !result;
                      const bank = onClock ? clockNow.bankLeft : banks[tableSeat]!;
                      return (
                        <div className={`plate-clock${onClock ? " ticking" : ""}${onClock && clockNow.delayLeft === 0 ? " in-bank" : ""}${bank < 60_000 ? " low" : ""}`}>
                          {onClock && clockNow.delayLeft > 0 && <span className="shot" style={{ width: `${(clockNow.delayLeft / TURN_DELAY_MS) * 100}%` }} />}
                          <span className="bank">{onClock && clockNow.delayLeft > 0 ? `${Math.ceil(clockNow.delayLeft / 1000)}s · ` : ""}{formatBank(bank)}</span>
                        </div>
                      );
                    })()}
                    {allInNow && <span className="allin-badge">ALL-IN</span>}
                    {/* Dealer's Choice: the disc of whoever called the game being dealt, on their plate. */}
                    {calledGame && (
                      <span className="button-disc button-dc plate-dc" title={`Dealer's Choice: called ${mixNow ? mixGameName(mixNow) : "this game"}`}>
                        DC
                      </span>
                    )}
                    {draw && dealtIn && !state!.folded && (() => {
                      // How many cards they drew each time ("2 · 1 · pat"), what everyone at the table can see.
                      const drew = betting.log.filter((r) => r.type === "draw" && r.seat === handSeat).map((r) => (r.drew ? String(r.drew) : "pat"));
                      return drew.length > 0 && !allInNow ? <span className="draw-badge" title="Cards drawn each time">{drew.join(" · ")}</span> : null;
                    })()}
                  </div>
                  </div>
                </div>
                {/* The player's chips, on the table in the player area in front of them. */}
                {stack > 0 && !phone && (
                  <div
                    className={`stack${onStraightSide ? " stack-row" : ""}`}
                    style={at(pointOnTable(table, angle, insets.stack))}
                  >
                    <ChipStack amount={stack} asStack />
                  </div>
                )}
                {/* Dealer and blind buttons: in front of the player, beside their chips (on a phone, beside the bet). */}
                {markers.length > 0 && (
                  <div className="buttons" style={at(buttonPoint)}>
                    {markers.map((marker) => (
                      <span
                        key={marker}
                        className={`button-disc button-${marker.toLowerCase()}`}
                        title={marker === "D" ? "Dealer" : marker === "SB" ? "Small blind" : "Big blind"}
                      >
                        {marker}
                      </span>
                    ))}
                  </div>
                )}
                {state && state.committed > 0 && !result && (() => {
                  liveBets.current.items.push({ seat: tableSeat, x: betPoint.x, y: betPoint.y, amount: state.committed });
                  return (
                    <div key={`${session.handNumber}-${betting.street}-${state.committed}`} className="bet" style={at(betPoint)}>
                      <div
                        className="bet-in"
                        style={{ "--dx": `${stackPoint.x - betPoint.x}px`, "--dy": `${stackPoint.y - betPoint.y}px` } as CSSProperties}
                      >
                        <ChipStack amount={state.committed} />
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })}
          {/* Bets from the street just finished, swept into the pot. */}
          {sweeping.current.items.map((bet) => (
            <div key={`${sweeping.current.key}-${bet.seat}`} className="bet" style={at(bet)}>
              <div className="bet-sweep" style={{ "--dx": `${potPoint.x - bet.x}px`, "--dy": `${potPoint.y - bet.y}px` } as CSSProperties}>
                <ChipStack amount={bet.amount} />
              </div>
            </div>
          ))}
          {/* The pot pushed to each winner. */}
          {shownResult &&
            shownResult.winnings.map((won, handSeat) => {
              if (won <= 0) return null;
              const tableSeat = session.seats[handSeat]!;
              const to = pointOnTable(table, playerAngle(tableSeat), insets.stack);
              const from = potPoint;
              return (
                <div key={`${session.handNumber}-award-${handSeat}`} className="bet" style={at(from)}>
                  <div className="pot-award" style={{ "--dx": `${to.x - from.x}px`, "--dy": `${to.y - from.y}px`, "--award-delay": `${AWARD_DELAY}ms` } as CSSProperties}>
                    <ChipStack amount={won} />
                  </div>
                </div>
              );
            })}
        </section>

        {/* ?sounds in the address: a panel to audition every sound. */}
        {new URLSearchParams(window.location.search).has("sounds") && (
          <div className="sound-test">
            {(Object.keys(sound) as (keyof typeof sound)[]).map((name) => (
              <button key={name} className="test-toggle" onClick={() => (sound[name] as (n?: number) => void)()}>
                {name}
              </button>
            ))}
            <button className="test-toggle" onClick={() => sound.chips(1)}>1 chip</button>
            <button className="test-toggle" onClick={() => sound.chips(8)}>big bet</button>
          </div>
        )}
        <aside className="log" aria-label="Hand log">
          <h2>Hand log</h2>
          <div className="log-lines">
            {logLines.map((line) => (
              line.kind === "hand" && session.history.some((h) => h.hand.handNumber === line.hand) ? (
                <button key={line.key} className="log-hand log-hand-link" onClick={() => setViewing(line.hand!)} title="See every player's cards">
                  {line.text} <span aria-hidden="true">›</span>
                </button>
              ) : (
                <div key={line.key} className={line.kind === "hand" ? "log-hand" : line.kind === "street" ? "log-heading" : line.kind === "win" ? "log-line log-win" : "log-line"}>{line.text}{line.took && <span className="log-took">{line.took}</span>}</div>
              )
            ))}
            <div ref={logEnd} />
          </div>
        </aside>
      </main>

      {playingOut && !runningOut && (
        <div className="card-backdrop">
          <div className="player-card moment playing-out" role="status" aria-label="Playing out the tournament">
            <div className="moment-title">{reEntryAt !== null ? "Waiting to re-enter" : inWorld && heroTimedOut ? "Out of Time" : "Playing out the rest"}</div>
            {inWorld && heroTimedOut && (
              <p className="moment-text">Your time bank ran out: you sit out, checking or folding, to the end of the day (or until you're out). Tomorrow starts with a full bank.</p>
            )}
            <p className="moment-text">
              {playingOut.playersLeft.toLocaleString()} of {playingOut.entries.toLocaleString()} players left · {playingOut.handsDealt.toLocaleString()} hands dealt
            </p>
            {reEntryAt !== null ? (
              <WaitBar progress={playingOut} target={reEntryAt} />
            ) : (
              <div className="playing-out-bar">
                <div style={{ width: `${Math.round((100 * (playingOut.entries - playingOut.playersLeft)) / Math.max(1, playingOut.entries - 1))}%` }} />
              </div>
            )}
          </div>
        </div>
      )}
      {flightWait?.flights && (
        <div className="card-backdrop">
          <div className="player-card moment playing-out" role="status" aria-label="The other flights are playing">
            <div className="moment-title">Chips Bagged</div>
            <p className="moment-text">
              Your flight's day is over: you bag {chips(tour.players[HERO]?.stack ?? 0)}. {flightWait.flights.names} {flightWait.flights.names.includes(" and ") ? "are" : "is"} being played before Day {tour.day + 1}.
            </p>
            <p className="moment-text">
              {flightWait.playersLeft.toLocaleString()} of {flightWait.entries.toLocaleString()} players left · {flightWait.handsDealt.toLocaleString()} hands dealt
            </p>
            <div className="playing-out-bar">
              <div style={{ width: `${Math.min(100, Math.round((100 * (flightWait.flights.levelClockMs - flightWait.flights.startMs)) / Math.max(1, flightWait.flights.dayEndMs - flightWait.flights.startMs)))}%` }} />
            </div>
          </div>
        </div>
      )}
      {askCall && !runningOut && !moment && viewing === null && (
        <div className="card-backdrop">
          <div className="player-card moment call-card" role="dialog" aria-label="Your call">
            <div className="moment-title">Your Call</div>
            <p className="moment-text">It's your turn to pick the game. You call it for the next orbit, {choice!.hands} hands.</p>
            {callClock && (
              <div className={`call-clock${callClock.delayLeft === 0 ? " call-clock-bank" : ""}`}>
                {callClock.delayLeft > 0 ? `${Math.ceil(callClock.delayLeft / 1000)}s` : `Time bank ${formatBank(callClock.bankLeft)}`}
                {callClock.delayLeft > 0 && <span> + {formatBank(callClock.bankLeft)} bank</span>}
              </div>
            )}
            <div className="call-pick">
              {callGroups.map((grp) => (
                <div key={grp.label} className="call-group">
                  <div className="call-group-label">
                    {grp.label} <span>{grp.bb}</span>
                  </div>
                  <div className="call-options">
                    {grp.games.map(({ g, i }) => (
                      <button key={g.code} className={draftPick === i ? "on" : ""} onClick={() => setCallDraft(i)} onDoubleClick={confirmCall}>
                        {mixGameName(g)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="call-options call-auto">
                <button className={draftPick < 0 ? "on" : ""} onClick={() => setCallDraft(-1)} onDoubleClick={confirmCall}>
                  Recommended: <b>{recommended !== null && choiceGames[recommended] ? mixGameName(choiceGames[recommended]!) : "what suits your spot"}</b>
                  {recommendedWhy && <span className="call-why"> · {recommendedWhy}</span>}
                </button>
              </div>
              <div className="call-confirm">
                <button className="btn btn-raise" onClick={confirmCall}>
                  Confirm: {mixGameName(choiceGames[draftPick < 0 ? (recommended ?? 0) : draftPick]!)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {reEntryOffer && !runningOut && viewing === null && (
        <div className="card-backdrop">
          <div className="player-card moment moment-money" role="dialog" aria-label="Re-enter">
            <div className="moment-title">You're Out</div>
            <p className="moment-text">
              {tour.bracket ? (
                <>
                  Your {ordinal(yourEntries)} entry is out of {bracketStages(tour.options)[0]!.label}. {bracketStages(tour.options)[1]?.label ?? "The next flight"} is still to come: re-enter it for {units(options.buyIn ?? 1)}, drawn into a fresh section of {bracketStages(tour.options)[1]?.sectionSize ?? 8} when it starts, on {plain(tour.options.startingStack)} chips a match.
                </>
              ) : (
                <>
              Your {ordinal(yourEntries)} entry finished {ordinal(placeOf(session, HERO) ?? 0)}. Late registration is still open
              {lateRegLeft !== null ? ` for ${formatBank(lateRegLeft)}` : ""}: re-enter for {units(options.buyIn ?? 1)} with a fresh {plain(tour.options.startingStack)} stack at a new seat
              {tour.options.reEntry && Number.isFinite(tour.options.reEntry.maxReEntries)
                ? ` (re-entry ${yourEntries} of ${tour.options.reEntry.maxReEntries} allowed)`
                : ""}.
                </>
              )}
            </p>
            {bankroll !== null && (
              <p className={`moment-text bankroll-note${reEntryBlocked ? " finish-down" : ""}`}>
                {reEntryBlocked ? `You can't re-enter: ${reEntryBlocked}.` : `Bankroll ${units(bankroll)}: re-entering leaves ${units(bankroll - (LIBRARY_EVENT?.buyIn ?? 0))}.`}
              </p>
            )}
            <div className="moment-buttons">
              <button className="btn btn-raise" disabled={!!reEntryBlocked} onClick={() => payForEntry() === null && (noteReEntry(true), setTourState(reEnter(tour, HERO_PERSON)))}>Re-enter now</button>
              <button className="btn btn-call" onClick={() => (noteReEntry(false), setDeclinedReEntry(true))}>No thanks</button>
            </div>
            {laterLevels.length > 0 && (
              <div className="re-enter-later">
                <span>Or re-enter later:</span>
                <select value={reEntryLevel ?? ""} onChange={(e) => setReEntryLevel(e.target.value === "" ? null : Number(e.target.value))}>
                  <option value="">Choose a time…</option>
                  {laterLevels.map((l) => (
                    <option key={l.value} value={l.value}>{l.label}</option>
                  ))}
                </select>
                <button
                  className="btn btn-call"
                  disabled={reEntryLevel === null || !!reEntryBlocked}
                  onClick={() => reEntryLevel !== null && payForEntry() === null && (noteReEntry(true), setTourState(reEnter(tour, HERO_PERSON, reEntryLevel)))}
                >
                  Book it
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {inWorld && !sessionOver && heroOut && !runningOut && !playingOut && viewing === null && (
        <div className="card-backdrop">
          <div className="player-card moment moment-money" role="dialog" aria-label="You're out">
            <div className="moment-title">{heroOut ? "You're Out" : "Out of Time"}</div>
            <p className="moment-text">
              {heroOut
                ? `Your ${ordinal(yourEntries)} entry is out, with ${playersLeft} players left${tour.registrationOpen ? " so far" : ""}. Your place is settled once registration closes.`
                : "Your time bank ran out: you sit out and fold until the blinds take your chips."}{" "}
              The event plays on in the series.{" "}
              {tour.registrationOpen
                ? "While registration is open you can re-enter from the schedule. Your result goes into your career once registration closes."
                : (() => {
                    const prize = yourPlace !== null && LIBRARY_EVENT ? prizeFor(session, yourPlace) * heroShare(LIBRARY_EVENT) : 0;
                    return `You finish ${yourPlace !== null ? ordinal(yourPlace) : "out"} of ${tour.players.length.toLocaleString("en-US")}${prize > 0 ? `, for ${dollars(prize)}` : ""}. Your result${prize > 0 ? ", prize" : ""} and stats go into your career when you head back to the schedule.`;
                  })()}
            </p>
            <div className="moment-buttons">
              <button className="btn btn-raise" onClick={() => onLeave!(buildSave())}>
                Back to the schedule
              </button>
              <button className="btn btn-call" onClick={() => setViewing(session.handNumber)}>
                See the hand
              </button>
            </div>
          </div>
        </div>
      )}
      {(sessionOver || (!inWorld && heroOut && !reEntryOffer)) && !runningOut && !playingOut && !finishClosed && viewing === null && (() => {
        const place = placeOf(session, HERO) ?? 1;
        const heroStats = tracker.current.of(HERO_PERSON);
        if (place === 1 && !championSeen) {
          const profile = CAREER_ID ? profileById(CAREER_ID) : null;
          return (
            <ChampionScreen
              name={HERO_PROFILE.name}
              year={profile ? FIRST_SERIES_YEAR + careerOf(profile).season : new Date().getFullYear()}
              eventNumber={LIBRARY_EVENT?.number ?? null}
              eventName={LIBRARY_EVENT?.name ?? "Practice event"}
              prize={prizeFor(session, 1)}
              entries={playerCount}
              units={units}
              practice={!CAREER_ID}
              onContinue={() => setChampionSeen(true)}
            />
          );
        }
        return (
          <FinishScreen
            place={place}
            playerCount={playerCount}
            prize={prizeFor(session, place)}
            buyIn={(options.buyIn ?? 1) * yourEntries}
            history={session.history}
            heroSeat={HERO}
            standings={session.players.map((player, tableSeat) => {
              const p = placeOf(session, tableSeat);
              return {
                tableSeat,
                name: player.name,
                country: profileOf(tableSeat)?.country ?? HERO_PROFILE.country,
                place: p,
                prize: p === null ? 0 : prizeFor(session, p),
                isHero: isYou(tableSeat),
              };
            })}
            stats={heroStats.hands ? STATS.map((s) => {
              const r = s.rate(heroStats);
              return { label: s.label, title: s.name, value: r.chances ? `${((r.taken / r.chances) * 100).toFixed(2)}%` : "–" };
            }) : []}
            amount={plain}
            units={units}
            ordinal={ordinal}
            winningHand={tour.winningHand}
            onViewHand={(n) => setViewing(n)}
            onNewGame={inWorld ? () => onLeave!(buildSave()) : CAREER_ID ? onQuit : newGame}
            newGameLabel={CAREER_ID ? "Back to the schedule" : undefined}
            bankrollLine={careerLine ? `${careerLine.prize > 0 ? `+${units(careerLine.prize)}` : "No prize"} → bankroll ${units(careerLine.bankroll)}` : undefined}
            onClose={() => setFinishClosed(true)}
            onOpenPlayer={(tableSeat) => {
              setInspectFull(true);
              inspect(tableSeat);
            }}
            timedOut={(banks[HERO] ?? TIME_BANK_MS) <= 0}
          />
        );
      })()}
      {noteHover &&
        createPortal(
          // Drawn on the page itself, so a folded (dimmed) seat doesn't dim it and nothing covers it.
          <div
            className="plate-note-pop"
            role="tooltip"
            style={
              noteHover.box.bottom + 140 < window.innerHeight
                ? { left: noteHover.box.left + noteHover.box.width / 2, top: noteHover.box.bottom + 8 }
                : { left: noteHover.box.left + noteHover.box.width / 2, bottom: window.innerHeight - noteHover.box.top + 8 }
            }
          >
            <b>Your notes</b>
            {noteHover.text}
          </div>,
          document.body,
        )}
      {notices.length > 0 && (
        <div className="notices" role="status">
          {notices.map((n) => (
            <div key={n.id} className="notice">{n.text}</div>
          ))}
        </div>
      )}
      {moment && (
        <div className="card-backdrop" onClick={() => setMoment(null)}>
          {/* Cashing feels good (notes and chips falling); the final table, great (gold from both sides). */}
          {moment.kind === "money" && <Confetti kind="money" count={50} duration={4200} />}
          {moment.kind === "final" && (
            <>
              <Confetti kind="gold" count={60} from="cannons" duration={5000} />
              <Confetti kind="gold" count={70} duration={5500} bursts={1} />
            </>
          )}
          <div className={`player-card moment moment-${moment.kind}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={moment.kind === "final" ? "Final table" : moment.kind === "day" ? "End of the day" : moment.kind === "move" ? "Table change" : "In the money"}>
            <div className="moment-title">{moment.kind === "final" ? "Final Table" : moment.kind === "day" ? "Chips Bagged" : moment.kind === "move" ? "Table Change" : "In The Money"}</div>
            <p className="moment-text">{moment.text}</p>
            {moment.kind === "final" && (
              <ol className="moment-list">
                {[...tour.players]
                  .filter((p) => p.stack > 0)
                  .sort((a, b) => b.stack - a.stack)
                  .map((p) => (
                    <li key={p.id} className={isYou(p.id) ? "lb-hero" : ""}>
                      <span>{p.name}</span>
                      <span>{chips(p.stack)}</span>
                    </li>
                  ))}
              </ol>
            )}
            {moment.kind === "money" && moment.left !== undefined && (
              <>
                <div className="money-floor">
                  <b>
                    <CountUp value={tour.payouts[moment.left - 1] ?? 0} format={(n) => units(Math.round(n * 100) / 100)} ms={1600} />
                  </b>
                  <span>guaranteed</span>
                </div>
                <div className="money-ladder" aria-label="Payouts">
                  {tiers(tour.payouts).map(([from, to]) => {
                    const here = moment.left! - 1 >= from && moment.left! - 1 <= to;
                    return (
                      <div key={from} className={`money-tier${here ? " money-here" : ""}${from === 0 ? " money-top" : ""}`}>
                        <span>{to > from ? `${ordinal(from + 1)}–${ordinal(to + 1)}` : ordinal(from + 1)}</span>
                        <span>{units(tour.payouts[from]!)}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <button className="btn btn-raise" onClick={() => setMoment(null)}>{moment.kind === "final" ? "Bring it home" : moment.kind === "money" ? "Let's keep going" : "Let's go"}</button>
          </div>
        </div>
      )}
      {showOptions && (
        <OptionsPanel
          overlay
          values={display}
          onToggle={toggle}
          quality={quality}
          onQuality={(q) => {
            saveQuality(q);
            setQualityShown(q);
          }}
          onClose={() => setShowOptions(false)}
        />
      )}
      {showRules && (
        <Rules
          start={QUICK_GAME?.game.code === "SHOWTIME" ? "showtime" : ruleIdFor(mixNow ?? tour.options)}
          here={
            tour.options.rotation?.length
              ? [...new Set([...normalizeRotation(tour.options.rotation, tour.options).map(ruleIdFor), tour.options.dealersChoice ? "dealersChoice" : "mixed"])]
              : [QUICK_GAME?.game.code === "SHOWTIME" ? "showtime" : ruleIdFor(tour.options)]
          }
          onClose={() => setShowRules(false)}
        />
      )}
      {showStructure && (
        <Structure
          levels={options.levels}
          current={session.levelIndex}
          levelMinutes={options.levelMs ? options.levelMs / 60_000 : null}
          handsPerLevel={options.handsPerLevel}
          timeLeft={levelLeft !== null ? formatBank(levelLeft) : null}
          payouts={options.payouts ?? []}
          entries={tour.options.bracket ? tour.options.bracket.rounds[0]!.players : tour.players.length}
          projected={tour.registrationOpen && !tour.bracket}
          lateStack={tour.registrationOpen && !tour.bracket && (lateClose === undefined || session.clockMs < lateClose) ? tour.options.startingStack : undefined}
          buyIn={options.buyIn ?? 1}
          dayEnds={tour.bracket ? [] : dayEndsPlan(tour)}
          days={structureDays(tour.options, tour.bracket ? [] : dayEndsPlan(tour), seriesTimes, {
            tour,
            // Yours: the flight you're in (your table's lane once Day 2 is in groups is found from it).
            yours: tour.players[HERO]?.flight ?? null,
          })}
          cashing={(() => {
            // When the money comes: where it did, or a guess from the structure (on the entries so far once registration has closed).
            if (tour.bracket || !LIBRARY_EVENT || !tour.payouts.length) return undefined;
            const paid = tour.payouts.length;
            const money = tour.events.find((x) => x.type === "money");
            if (money) return { level: levelNumberAt(tour.options, money.clockMs) + 1, done: true, paid };
            const level = estimatedCashLevel(tour.registrationOpen ? LIBRARY_EVENT : { ...LIBRARY_EVENT, expectedEntries: tour.players.length, placesPaid: paid });
            return level === null ? undefined : { level, done: false, paid };
          })()}
          registrationEnd={(() => {
            // When late registration closes, on your flight's level clock: at a level's end, or partway into one.
            if (tour.bracket || lateClose === undefined) return undefined;
            const n = levelNumberAt(myLevels, lateClose);
            const into = lateClose - levelStartMs(myLevels, n);
            const done = !tour.registrationOpen || session.clockMs >= lateClose;
            return into === 0 ? { afterLevel: n, done } : { afterLevel: n + 1, intoMin: Math.round(into / 60_000), done };
          })()}
          limit={!!tour.options.limit}
          rotation={
            choiceEvent
              ? {
                  games: choiceGames.map(mixGameName),
                  current: choice?.game ?? -1,
                  hand: mixPlace?.hand ?? 0,
                  per: mixPlace?.per ?? 0,
                  kind: mixNow ? kindOf(mixNow) : "nl",
                  potLimit: !!mixNow?.potLimit,
                  choice: { by: choiceBy, next: choiceNext },
                }
              : mixedEvent
                ? rotationView(tour.options, viewedTable ? rotationIndex(viewedTable) - 1 : 0)
                : undefined
          }
          stud={isStud(tour.options.game)}
          note={
            yourMatch
              ? `${bracketStages(tour.options)[yourMatch.stage]!.label} · ${matchLabel(tour, yourMatch)} (round ${yourMatch.round} of ${tour.options.bracket!.rounds.length}) · ${plain(tour.options.bracket!.rounds[yourMatch.round - 1]!.startingStack)} chips each · every match starts again at level 1`
              : undefined
          }
          winners={(() => {
            // Each paid place's finisher, from the bust order once (not every player searched for every place).
            const names: (string | null)[] = (options.payouts ?? []).map(() => null);
            if (runningOut) return names;
            session.bustOrder.forEach((t, i) => {
              const place = session.players.length - i;
              if (place <= names.length) names[place - 1] = session.players[t]!.name;
            });
            if (isSessionOver(session) && session.result) {
              const winner = session.players.findIndex((p) => p.stack > 0);
              if (winner >= 0 && names.length) names[0] = session.players[winner]!.name;
            }
            return names;
          })()}
          blinds={(amount) => plain(amount)}
          units={units}
          ordinal={ordinal}
          onClose={() => setShowStructure(false)}
        />
      )}
      {showLeaderboard && tour.bracket && <Bracket tour={tour} isYou={isYou} amount={plain} onClose={() => setShowLeaderboard(false)} />}
      {showLeaderboard && !tour.bracket && (() => {
        // Finishing places looked up once (not searched for each of thousands of players).
        const placeBySeat = new Map(session.bustOrder.map((t, i) => [t, session.players.length - i]));
        const over = isSessionOver(session) && !!session.result;
        const placeAt = (t: number) => placeBySeat.get(t) ?? (over ? 1 : null);
        const players = session.players.map((player, tableSeat): LeaderBase => {
          const handSeat = session.seats.indexOf(tableSeat);
          const state = handSeat >= 0 ? betting.players[handSeat]! : null;
          // During an all-in runout nothing gives the result away: stacks are as they stand.
          const stack = shownResult || !state ? player.stack : state.stack;
          const place = runningOut && handSeat >= 0 ? null : placeAt(tableSeat);
          const eliminated = place !== null && place > 1;
          return { tableSeat, name: player.name, stack: eliminated ? null : stack, place: eliminated ? place : null, isHero: isYou(tableSeat) };
        });
        return (
          <Leaderboard
            event={
              LIBRARY_EVENT
                ? {
                    title: eventTitle(LIBRARY_EVENT),
                    status: `${dayLabel}Level ${session.levelIndex + 1} · ${stud ? `Limits ${plain(blinds.bigBlind)}/${plain(blinds.bigBlind * 2)}` : `Blinds ${plain(blinds.smallBlind)}/${plain(blinds.bigBlind)}`}`,
                  }
                : undefined
            }
            units={units}
            players={players}
            detail={(tableSeat): LeaderDetail => {
              const place = placeAt(tableSeat);
              const eliminated = place !== null && place > 1;
              // The whole tournament: every hand logged (yours and the other tables'), plus those played in the background of the series.
              const person = personOf(tableSeat);
              const stats = fullTracker.current.stats.get(person);
              const away = tour.awayCounts?.[person];
              const hands = (stats?.hands ?? 0) + (away?.[0] ?? 0);
              const share = (chances: number, taken: number) => (chances > 0 ? taken / chances : null);
              const vpip = share((stats?.vpip.chances ?? 0) + (away?.[1] ?? 0), (stats?.vpip.taken ?? 0) + (away?.[2] ?? 0));
              const pfr = share((stats?.pfr.chances ?? 0) + (away?.[3] ?? 0), (stats?.pfr.taken ?? 0) + (away?.[4] ?? 0));
              const bustLog = eliminated ? outHandOf(session, tableSeat) : undefined;
              const outAt = eliminated && !bustLog ? tour.outAt?.[tableSeat] : undefined;
              const profile = profileOf(tableSeat);
              const team = session.players[tableSeat]?.team;
              const lastName = (person: number) => {
                const p = profileOfPerson(person);
                return p ? p.lastName : HERO_PROFILE.name.trim().split(/\s+/).pop()!;
              };
              const countryOf = (person: number) => profileOfPerson(person)?.country ?? HERO_PROFILE.country;
              return {
                country: profile?.country ?? HERO_PROFILE.country,
                // Tag Team: "Pearson / Black", the one playing first, each with their flag.
                ...(team
                  ? {
                      team: [
                        { name: lastName(team.playingPerson), country: countryOf(team.playingPerson) },
                        { name: lastName(team.behindPerson), country: countryOf(team.behindPerson) },
                      ] as const,
                    }
                  : {}),
                bustHand: bustLog
                  ? `${bustLog.hand.label ?? bustLog.hand.handNumber}${bustLog.hand.endClockMs !== undefined ? ` · ${clockText(bustLog.hand.endClockMs)}` : ""}`
                  : outAt
                    ? `${outAt.label} · ${clockText(outAt.clockMs)}`
                    : null,
                prize: eliminated ? prizeFor(session, place!) : null,
                icm: eliminated ? null : (icmNow.get(tableSeat) ?? null),
                vpip: hands > 0 ? vpip : null,
                pfr: hands > 0 ? pfr : null,
                hands,
                table: tableOf(tour, tableSeat),
              };
            }}
            entries={tour.players.length}
            reEntries={tour.players.length - new Set(tour.players.map((p) => p.person)).size}
            tableCount={activeTables(tour).length}
            yourTable={tableOf(tour, HERO)}
            met={met.current}
            showIcm={playersLeftIn(tour) <= ICM_LEADERBOARD_UP_TO}
            amount={plain}
            canOpen={(row) => display.seeStats || (display.seeSkill && !row.isHero)}
            onOpen={(tableSeat) => inspect(tableSeat)}
            onClose={() => setShowLeaderboard(false)}
          />
        );
      })()}

      {inspected !== null && (display.seeStats || shownPerson !== HERO_PERSON) && (
        <PlayerCard
          key={`${inspected}-${inspectFull}`}
          profile={
            shownPerson === HERO_PERSON
              ? { name: HERO_PROFILE.name, country: HERO_PROFILE.country, colors: HERO_COLORS, bankroll: careerBankroll() }
              : (() => {
                  const p = profileOfPerson(shownPerson!)!;
                  // In career mode, their bankroll in your world; otherwise what they brought to the series.
                  const world = CAREER_ID ? currentWorld(careerNotesKey(HERO_PLAYER.id, HERO_PLAYER.career?.startedAt)) : null;
                  return { name: `${p.firstName} ${p.lastName}`, country: p.country, colors: p.colors, player: p, bankroll: bankrollIn(world, p) };
                })()
          }
          stats={display.seeStats || inspectFull ? tracker.current.of(shownPerson!) : null}
          fullStats={display.seeStats || inspectFull ? fullTracker.current.of(shownPerson!) : null}
          startWith={inspectFull ? "full" : "seen"}
          scopeLabel={QUICK_GAME ? "This session" : undefined}
          note={
            shownPerson === HERO_PERSON
              ? undefined
              : (() => {
                  const p = profileOfPerson(shownPerson!)!;
                  return {
                    text: noteOn(notesKey, p.id),
                    onChange: (text: string) => {
                      saveNote(notesKey, p.id, text);
                      setNoted(notesFor(notesKey));
                    },
                  };
                })()
          }
          knockedOut={(() => {
            const place = placeOf(session, inspected);
            if (place === null) return null;
            if (place === 1) {
              const log = tour.winningHand;
              if (!log) return null;
              const me = log.players.find((p) => p.tableSeat === inspected);
              const beaten = log.players.filter((p) => p.tableSeat !== inspected && p.finalStack === 0 && p.startingStack > 0);
              return {
                place,
                won: true,
                label: log.hand.label ?? String(log.hand.handNumber),
                clock: log.hand.endClockMs !== undefined ? clockText(log.hand.endClockMs) : null,
                cards: me?.holeCards || null,
                by: beaten.length > 0 ? beaten.map((p) => `${p.name}${p.holeCards ? ` (${p.holeCards})` : ""}`).join(" and ") : null,
                handNumber: log.hand.handNumber,
                board: log.hand.fullBoard || log.hand.board,
                level: log.hand.level,
              };
            }
            const log = outHandOf(session, inspected);
            if (!log) return { place, label: null, clock: null, cards: null, by: null, handNumber: null };
            const me = log.players.find((p) => p.tableSeat === inspected)!;
            const by = [...log.players].filter((p) => p.tableSeat !== inspected).sort((a, b) => b.won - a.won)[0];
            return {
              place,
              label: log.hand.label ?? String(log.hand.handNumber),
              clock: log.hand.endClockMs !== undefined ? clockText(log.hand.endClockMs) : null,
              cards: me.holeCards || null,
              by: by && by.won > 0 ? `${by.name}${by.holeCards ? ` (${by.holeCards})` : ""}` : null,
              handNumber: log.hand.handNumber,
              board: log.hand.fullBoard || log.hand.board,
              level: log.hand.level,
            };
          })()}
          onViewHand={(n) => {
            setInspected(null);
            setViewing(n);
          }}
          showSkills={display.seeSkill || inspectFull}
          onClose={() => {
            setInspected(null);
            setInspectFull(false);
          }}
        />
      )}

      {viewing !== null &&
        (() => {
          const log =
            session.history.find((h) => h.hand.handNumber === viewing) ??
            Object.values(session.outHands ?? {}).find((h) => h.hand.handNumber === viewing) ??
            (tour.winningHand?.hand.handNumber === viewing ? tour.winningHand : undefined);
          return log ? (
            <HandViewer log={log} money={(amount) => (bbMode ? inBb(amount, log.hand.bigBlind) : chips(amount))} onClose={() => setViewing(null)} />
          ) : null;
        })()}

      <footer className="bottom-bar">
        <div className="status-block">
          <div className="status" role="status">{status}</div>
          {/* The pot you are playing for, and on your turn what it costs to stay in. No pot odds: that maths is yours. */}
          {!shownResult && (
            <div className="pot-info">
              <span>
                Pot <strong>{chips(potTotal(betting) - refunded)}</strong>
              </span>
              {heroToAct && legal && legal.callAmount > 0 && (
                <span>
                  To call <strong>{chips(legal.callAmount)}</strong>
                </span>
              )}
            </div>
          )}
        </div>
        {tour.options.tagTeam && !heroOut && !sessionOver && session.players[HERO]?.team && (
          <TagBar
            team={session.players[HERO]!.team!}
            seat={tour.players[HERO]!.team!}
            heroSeated={heroSeated}
            registrationOpen={tour.registrationOpen}
            lastTag={(() => {
              const last = [...tour.events].reverse().find((x) => x.type === "tag" && x.table === tableId);
              if (!last || last.type !== "tag") return null;
              const sinceMs = (tour.tables[tableId]?.clockMs ?? 0) - last.clockMs;
              if (sinceMs > 15 * 60_000) return null;
              const name = last.person === HERO_PERSON ? "You" : (opponents[last.person - 1] ? nameOf(opponents[last.person - 1]!) : "A player");
              const entry = tour.players[last.player];
              return `${name} tagged in${entry && entry.id !== HERO ? ` (${entry.name})` : ""} ${TAG_REASON_TEXT[last.reason]}.`;
            })()}
            clockMs={tour.tables[tableId]?.clockMs ?? 0}
            onTag={() => setTourState(requestTag(tour, HERO))}
          />
        )}
        {canDraw && heroHandSeat >= 0 && discarding && (
          // Crazy Pineapple and Watermelon: one card goes, nothing comes back.
          <div className="action-bar draw-bar">
            <div className="action-buttons">
              <button className="btn btn-call" disabled={pickedNow.length !== 1} onClick={() => act(session, { type: "draw", discard: pickedNow.slice(0, 1) })}>
                Throw away
              </button>
            </div>
            <span className="draw-hint">Click the card you want to throw away.</span>
          </div>
        )}
        {canDraw && heroHandSeat >= 0 && !discarding && (
          // Your draw: the cards you've clicked go, as many new ones come.
          <div className="action-bar draw-bar">
            <div className="action-buttons">
              <button className="btn btn-call" onClick={() => act(session, { type: "draw", discard: [...pickedNow].sort((a, b) => a - b) })}>
                {pickedNow.length === 0 ? "Stand pat" : `Draw ${pickedNow.length}`}
              </button>
              {pickedNow.length > 0 && <button className="btn btn-fold" onClick={() => setPicked({ key: pickKey, cards: [] })}>Keep all</button>}
            </div>
            <span className="draw-hint">
              {betting.draws === 1 ? "The only draw." : `Draw ${(betting.drawsDone ?? 0) + 1} of ${betting.draws}.`} Click the cards you want to throw away.
            </span>
          </div>
        )}
        {heroToAct && legal && !legal.draw && heroHandSeat >= 0 && !!legal.canSwap?.length && (
          // Swap Hold'em: throw a card away for a new one before you act (each place once a hand).
          <div className="swap-bar">
            {legal.canSwap.map((i) => (
              <button key={i} className="btn btn-swap" onClick={() => act(session, { type: "draw", discard: [i] })}>
                Swap {i === 0 ? "left" : "right"} card
              </button>
            ))}
          </div>
        )}
        {heroToAct && legal && !legal.draw && heroHandSeat >= 0 && (
          <ActionBar
            key={betting.log.length}
            legal={legal}
            pot={potTotal(betting)}
            currentBet={betting.currentBet}
            bigBlind={blinds.bigBlind}
            limit={betting.limit}
            complete={stud && betting.street === "third" && betting.currentBet < betting.bigBlind}
            allInTo={betting.players[heroHandSeat]!.committed + betting.players[heroHandSeat]!.stack}
            onAction={(action) => act(session, action)}
          />
        )}
        {(sessionOver || heroOut) && !runningOut && (
          <>
            {finishClosed && <button className="btn btn-call" onClick={() => setFinishClosed(false)}>Result</button>}
            {inWorld ? (
              <button className="btn btn-raise" onClick={() => onLeave!(buildSave())}>Back to the schedule</button>
            ) : (
              <button className="btn btn-raise" onClick={newGame}>New game</button>
            )}
          </>
        )}
        <span className="seed">
          {session.history.length > 0 && (
            <button className="link-button" onClick={() => saveHandLog(session)}>
              Save hand log ({session.history.length} {session.history.length === 1 ? "hand" : "hands"})
            </button>
          )}
          Game seed {seed}
        </span>
      </footer>
    </div>
  );
}
