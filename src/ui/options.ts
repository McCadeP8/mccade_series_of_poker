/**
 * The game's options, in one place: the Options screen on the main menu and
 * the Options overlay at the table both read and change these. Remembered in
 * this browser between visits.
 */
import { QUALITIES, type Quality } from "../players/field";

export type OptionName = "seeSkill" | "seeStats" | "chipMode" | "bbMode" | "fourColor" | "sortCards" | "sound" | "fastBots";

export const OPTION_DEFAULTS: Record<OptionName, boolean> = {
  seeSkill: true,
  seeStats: true,
  chipMode: false,
  bbMode: false,
  fourColor: false,
  sortCards: true,
  sound: true,
  fastBots: true,
};

export type OptionGroup = "Table" | "Gameplay" | "Audio";

/** Every on/off option: its label, what it does, and where it sits on the Options screen. */
export const OPTION_INFO: readonly { readonly name: OptionName; readonly label: string; readonly about: string; readonly group: OptionGroup }[] = [
  { name: "sortCards", label: "Sort cards", about: "Your cards in order: high to low in Hold'em and Omaha (from the turn, the cards that play move forward), lowball hands read high to low with the cards that hurt set aside, stud down cards in order.", group: "Table" },
  { name: "fourColor", label: "Four-colour deck", about: "Spades black, hearts red, diamonds blue, clubs green.", group: "Table" },
  { name: "chipMode", label: "Chips on the table", about: "Bets and stacks as chips with no amounts written on them.", group: "Table" },
  { name: "bbMode", label: "Big blind mode", about: "Every amount in big blinds, and bets entered in big blinds.", group: "Table" },
  { name: "fastBots", label: "Fast opponents", about: "Opponents act on screen in under a second (their thinking still runs the clock).", group: "Gameplay" },
  { name: "seeSkill", label: "Scouting reports", about: "Click an opponent to see their skills.", group: "Gameplay" },
  { name: "seeStats", label: "Live stats", about: "Click any player, you included, for their stats in this tournament.", group: "Gameplay" },
  { name: "sound", label: "Sound", about: "Chips, cards and the clock.", group: "Audio" },
];

export const OPTION_GROUPS: readonly OptionGroup[] = ["Table", "Gameplay", "Audio"];

export function readOption(name: OptionName): boolean {
  try {
    const saved = localStorage.getItem(name);
    return saved === null ? OPTION_DEFAULTS[name] : saved === "on";
  } catch {
    return OPTION_DEFAULTS[name];
  }
}

export function saveOption(name: OptionName, on: boolean): void {
  try {
    localStorage.setItem(name, on ? "on" : "off");
  } catch {
    // Not saved; it still applies for this visit.
  }
}

export type Options = Record<OptionName, boolean>;

export const readOptions = (): Options => Object.fromEntries(OPTION_INFO.map((o) => [o.name, readOption(o.name)])) as Options;

const QUALITY_KEY = "mcsop.opponentQuality";

/** How tough the opponents are against each event's usual field: a link's ?quality= wins, then the Options screen. */
export function readQuality(): Quality {
  const fromUrl = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("quality")?.replace(/-/g, " ") ?? "";
  if ((QUALITIES as readonly string[]).includes(fromUrl)) return fromUrl as Quality;
  try {
    const saved = localStorage.getItem(QUALITY_KEY) ?? "";
    return (QUALITIES as readonly string[]).includes(saved) ? (saved as Quality) : "standard";
  } catch {
    return "standard";
  }
}

export function saveQuality(q: Quality): void {
  try {
    localStorage.setItem(QUALITY_KEY, q);
  } catch {
    /* this visit only */
  }
}

export const QUALITY_INFO: Record<Quality, string> = {
  "very soft": "Far more recreational players than the event really draws.",
  soft: "A few more recreational players.",
  standard: "Each event's real field: who really plays a $400 event, and who plays a $50,000 one.",
  tough: "More pros at every table.",
  "very tough": "Pros everywhere.",
};
