/**
 * Play one hand of No-Limit Hold'em in the terminal against random bots.
 *
 *   npm run play
 *   npm run play -- --seed 42 --players 6
 *
 * You are seat 0. Type f to fold, c to check or call, r 600 to bet or raise to
 * 600 in total, a to go all-in.
 */
import { createInterface } from "node:readline";
import { chooseRandomAction } from "../bots/randomBot";
import { legalActions, potTotal, type Action, type ActionRecord, type LegalActions } from "../engine/betting";
import { cardToString, type Card } from "../engine/cards";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { createRng, randomSeed } from "../engine/rng";

const HERO = 0;

function option(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? Number(process.argv[index + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const chips = (amount: number) => amount.toLocaleString("en-US");
const show = (cards: readonly Card[]) => cards.map(cardToString).join(" ");
const print = (line = "") => console.log(line);

const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
/** Reads one line. Returns null if input has ended. */
async function readLine(prompt: string): Promise<string | null> {
  process.stdout.write(prompt);
  const next = await input.next();
  return next.done ? null : next.value.trim().toLowerCase();
}

function seatName(hand: Hand, seat: number): string {
  const { button, smallBlindSeat, bigBlindSeat } = hand.betting;
  const tags = [
    seat === button ? "BTN" : "",
    seat === smallBlindSeat ? "SB" : "",
    seat === bigBlindSeat ? "BB" : "",
  ].filter(Boolean);
  const name = seat === HERO ? "You" : `Bot ${seat}`;
  return tags.length ? `${name} (${tags.join("/")})` : name;
}

function describeAction(hand: Hand, record: ActionRecord): string {
  const who = seatName(hand, record.seat);
  const s = record.seat === HERO ? "" : "s";
  const allIn = record.allIn ? ` and ${record.seat === HERO ? "are" : "is"} all-in` : "";
  switch (record.type) {
    case "fold":
      return `${who} fold${s}`;
    case "check":
      return `${who} check${s}`;
    case "call":
      return `${who} call${s} ${chips(record.amount)}${allIn}`;
    case "bet":
      return `${who} bet${s} ${chips(record.to)}${allIn}`;
    case "raise":
      return `${who} raise${s} to ${chips(record.to)}${allIn}`;
    case "draw":
      return record.drew ? `${who} draw${s} ${record.drew}` : `${who} stand${s} pat`;
    case "bringIn":
      return `${who} bring${s} it in for ${chips(record.amount)}${allIn}`;
  }
}

function describeOptions(legal: LegalActions): string {
  const parts = ["f = fold"];
  parts.push(legal.canCheck ? "c = check" : `c = call ${chips(legal.callAmount)}`);
  if (legal.canRaise) {
    const verb = legal.canCheck ? "bet" : "raise to";
    parts.push(
      legal.minRaiseTo === legal.maxRaiseTo
        ? `a = all-in for ${chips(legal.maxRaiseTo)}`
        : `r N = ${verb} N (${chips(legal.minRaiseTo)} to ${chips(legal.maxRaiseTo)}), a = all-in`,
    );
  }
  return parts.join("  |  ");
}

/** Turns typed text into an action, or returns a message saying why it can't. */
function parseAction(text: string, legal: LegalActions): Action | string {
  const [word = "", amountText] = text.split(/\s+/);
  if (word === "f" || word === "fold") return { type: "fold" };
  if (word === "c" || word === "check" || word === "call") {
    return legal.canCheck ? { type: "check" } : { type: "call" };
  }
  if (!legal.canRaise && ["a", "all-in", "allin", "r", "raise", "b", "bet"].includes(word)) {
    return "You can't bet or raise here.";
  }
  if (word === "a" || word === "all-in" || word === "allin") {
    return { type: "raise", to: legal.maxRaiseTo };
  }
  if (word === "r" || word === "raise" || word === "b" || word === "bet") {
    const to = Number((amountText ?? "").replace(/,/g, ""));
    if (!Number.isInteger(to)) return "Give a whole number, for example: r 600";
    if (to < legal.minRaiseTo) return `The minimum is ${chips(legal.minRaiseTo)}.`;
    if (to > legal.maxRaiseTo) return `You only have ${chips(legal.maxRaiseTo)}.`;
    return { type: "raise", to };
  }
  return "Type f, c, r <amount> or a.";
}

async function heroAction(hand: Hand, legal: LegalActions): Promise<Action> {
  const me = hand.betting.players[HERO]!;
  print();
  print(`  Your cards: ${show(hand.holeCards[HERO]!)}   Board: ${show(hand.board) || "-"}`);
  print(`  Pot: ${chips(potTotal(hand.betting))}   Your stack: ${chips(me.stack)}`);
  print(`  ${describeOptions(legal)}`);
  for (;;) {
    const text = await readLine("  > ");
    if (text === null) {
      // No more input (for example when piped): take the free option or fold.
      return legal.canCheck ? { type: "check" } : { type: "fold" };
    }
    const action = parseAction(text, legal);
    if (typeof action !== "string") return action;
    print(`  ${action}`);
  }
}

async function main(): Promise<void> {
  const seed = option("seed", randomSeed());
  const playerCount = Math.min(9, Math.max(2, option("players", 6)));
  const startingStack = option("stack", 1000);
  const botRng = createRng(seed ^ 0x9e3779b9);

  let hand = dealHand({
    stacks: new Array<number>(playerCount).fill(startingStack),
    button: createRng(seed)() * playerCount | 0,
    smallBlind: 5,
    bigBlind: 10,
    ante: 10,
    anteType: "bigBlind",
    seed,
  });
  const startingStacks = hand.config.stacks;

  print(`Hand seed ${seed}  |  ${playerCount} players  |  blinds 5/10, big blind ante 10`);
  print();
  hand.betting.players.forEach((p) => {
    print(`  ${seatName(hand, p.seat).padEnd(16)} ${chips(startingStacks[p.seat]!).padStart(8)}`);
  });

  let street = "";
  let boardShown = 0;
  const announce = () => {
    if (hand.betting.street !== street && !isHandOver(hand)) {
      street = hand.betting.street;
      print();
      print(`--- ${street[0]!.toUpperCase()}${street.slice(1)} ---  ${show(hand.board)}`);
      boardShown = hand.board.length;
    }
  };

  announce();
  while (!isHandOver(hand)) {
    const legal = legalActions(hand.betting)!;
    const action =
      legal.seat === HERO ? await heroAction(hand, legal) : chooseRandomAction(legal, botRng);
    hand = actInHand(hand, action);
    print(`  ${describeAction(hand, hand.betting.log.at(-1)!)}`);
    announce();
  }

  const result = finishHand(hand);
  print();
  if (hand.betting.status === "showdown") {
    if (hand.board.length > boardShown) print(`--- Board runs out ---  ${show(hand.board)}`);
    print(`--- Showdown ---  ${show(hand.board)}`);
    for (const p of hand.betting.players) {
      if (p.folded) continue;
      const rank = result.ranks[p.seat]!;
      print(`  ${seatName(hand, p.seat).padEnd(16)} ${show(hand.holeCards[p.seat]!)}   ${rank.name}`);
    }
  } else {
    print("--- Everyone else folded ---");
  }

  print();
  result.pots.forEach((pot, index) => {
    const label = index === 0 ? "Main pot" : `Side pot ${index}`;
    const winners = pot.winners.map((seat) => seatName(hand, seat)).join(" and ");
    const verb = pot.winners.length > 1 ? "split by" : "won by";
    print(`  ${label} ${chips(pot.amount)} ${verb} ${winners}`);
  });
  result.refunds.forEach((amount, seat) => {
    if (amount > 0) print(`  ${chips(amount)} uncalled returned to ${seatName(hand, seat)}`);
  });

  print();
  print("--- Stacks ---");
  result.finalStacks.forEach((stack, seat) => {
    const change = stack - startingStacks[seat]!;
    const sign = change > 0 ? "+" : "";
    print(`  ${seatName(hand, seat).padEnd(16)} ${chips(stack).padStart(8)}  ${change === 0 ? "" : sign + chips(change)}`);
  });
  const total = result.finalStacks.reduce((a, b) => a + b, 0);
  print();
  print(`  Chips in play: ${chips(total)} (started with ${chips(startingStack * playerCount)})`);
  print(`  Replay this hand: npm run play -- --seed ${seed} --players ${playerCount}`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
