/**
 * Player profiles: who you play as. Kept in this browser (localStorage), so
 * they're there next time on this computer; nothing leaves the machine.
 */

export interface Profile {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly gender: "M" | "F";
  /** Country name, as in `NATIONALITIES`. */
  readonly country: string;
  /** Name plate colours: primary fills it, secondary trims it. */
  readonly primary: string;
  readonly secondary: string;
  /** Money to start a career with (career mode); older profiles have none and get `bankrollOf`'s default. */
  readonly bankroll?: number;
  /** Career mode: bankroll now, results, lifetime stats. Started on first use (`careerOf`). */
  readonly career?: Career;
  readonly created: number;
}

/** Starting bankrolls to choose from when creating a player. */
export const BANKROLLS: readonly { readonly amount: number; readonly label: string; readonly note: string }[] = [
  { amount: 250_000, label: "Grinder", note: "A full summer of $1,500s, and a few big shots" },
  { amount: 500_000, label: "Regular", note: "Every bracelet event you want, and re-entries" },
  { amount: 1_000_000, label: "Pro", note: "The whole schedule, the $10,000 championships included" },
  { amount: 2_500_000, label: "Baller", note: "High rollers and the $50,000 Players Championship" },
  { amount: 10_000_000, label: "High roller", note: "Fire every bullet in every event" },
];
export const DEFAULT_BANKROLL = 1_000_000;
export const bankrollOf = (p: Pick<Profile, "bankroll">) => p.bankroll ?? DEFAULT_BANKROLL;

export { NATIONALITIES } from "../players/names";
import { newCareer, type Career } from "../career/career";
import { clearProfileHands } from "../career/handStore";
import { deleteSessions } from "../career/userSessions";
import { deleteNotes } from "./notes";

/** A profile's career, or a fresh one from its starting bankroll. */
export const careerOf = (p: Profile): Career => p.career ?? newCareer(bankrollOf(p));
import { NATIONALITIES } from "../players/names";

export const nationalityCode = (country: string) => NATIONALITIES.find((n) => n.name === country)?.code;

/** The original you: the table's blues. */
export const DEFAULT_PROFILE: Profile = {
  id: "default",
  firstName: "McCade",
  lastName: "Pearson",
  gender: "M",
  country: "United States",
  primary: "#3f86e0",
  secondary: "#6fa6ee",
  bankroll: DEFAULT_BANKROLL,
  created: 0,
};

export const fullName = (p: Pick<Profile, "firstName" | "lastName">) => `${p.firstName} ${p.lastName}`.trim();

const KEY = "mcsop.profiles.v1";
const LAST = "mcsop.lastProfile";

/** Saved profiles, newest first. Empty (never an error) if storage is blocked or unreadable. */
export function loadProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Profile[]) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.firstName === "string").sort((a, b) => b.created - a.created) : [];
  } catch {
    return [];
  }
}

function save(list: readonly Profile[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage blocked: profiles last for this visit only.
  }
}

export function addProfile(p: Omit<Profile, "id" | "created">): Profile {
  const profile: Profile = { ...p, id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, created: Date.now() };
  save([profile, ...loadProfiles()]);
  return profile;
}

/** The saved profile with this id, as it is now (the default profile if it isn't saved). */
export function profileById(id: string): Profile | null {
  return loadProfiles().find((p) => p.id === id) ?? (id === DEFAULT_PROFILE.id ? DEFAULT_PROFILE : null);
}

/** Changes a profile's career and saves it; returns the updated profile. */
export function updateCareer(id: string, change: (c: Career) => Career): Profile | null {
  const list = loadProfiles();
  const at = list.findIndex((p) => p.id === id);
  if (at < 0) return null;
  const updated = { ...list[at]!, career: change(careerOf(list[at]!)) };
  list[at] = updated;
  save(list);
  return updated;
}

export function deleteProfile(id: string): void {
  clearProfileHands(id);
  deleteSessions(id);
  deleteNotes(id);
  save(loadProfiles().filter((p) => p.id !== id));
}

export function rememberLast(id: string): void {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    /* fine */
  }
}

export function lastProfileId(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

/** Text that reads on a plate of this colour: dark on light colours (white, yellow), white otherwise. */
export function plateText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.45 ? "#14171d" : "#ffffff";
}

/** The CSS variables that colour your name plate. */
export const plateStyle = (p: Pick<Profile, "primary" | "secondary">) =>
  ({ "--hero-main": p.primary, "--hero-trim": p.secondary, "--hero-text": plateText(p.primary) }) as Record<string, string>;
