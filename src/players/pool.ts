/**
 * The saved player pool: 50,000 players generated once and frozen, so a
 * player keeps the same name and skills from event to event.
 *
 * Stored compactly in `public/players.json`: lists of countries and styles,
 * then one row per player:
 *   [firstName, lastName, countryIndex, styleIndex, overall, gender (0 man, 1 woman),
 *    main colour, accent colour, ...22 skills in SKILL_NAMES order]
 * The id is the row number + 1.
 */
import { SKILL_NAMES, type SkillName, type Skills } from "../bots/botInput";
import { STYLES, strengthScore, type Player, type Style } from "./createPlayer";
import { startingBankrolls } from "./bankroll";

export const POOL_SEED = 20261120;
export const POOL_SIZE = 50_000;
export const POOL_VERSION = 2;

export interface StoredPool {
  readonly version: number;
  readonly seed: number;
  readonly skills: readonly string[];
  readonly countries: readonly string[];
  readonly styles: readonly string[];
  readonly players: readonly (readonly (string | number)[])[];
}

export function encodePool(players: readonly Player[], seed = POOL_SEED): StoredPool {
  const countries = [...new Set(players.map((p) => p.country))];
  const index = new Map(countries.map((c, i) => [c, i]));
  return {
    version: POOL_VERSION,
    seed,
    skills: [...SKILL_NAMES],
    countries,
    styles: [...STYLES],
    players: players.map((p) => [p.firstName, p.lastName, index.get(p.country)!, STYLES.indexOf(p.style), p.overall, p.gender === "woman" ? 1 : 0, p.colors.main, p.colors.accent, ...SKILL_NAMES.map((s) => p.skills[s])]),
  };
}

/**
 * Overall, re-ranked by real strength (`strengthScore`) but keeping the pool's
 * spread: the players are sorted by strength and handed the stored overalls in
 * order, so a 60 is exactly as common as before (the field draws and every
 * calibration built on them still hold), but the players who play best have
 * the highest numbers. Display, and the field draws that use it.
 */
export function rerankOverall(players: Player[]): Player[] {
  const byStrength = players.map((p, i) => ({ i, s: strengthScore(p.skills) })).sort((a, b) => a.s - b.s || a.i - b.i);
  const overalls = players.map((p) => p.overall).sort((a, b) => a - b);
  const out = players.slice();
  byStrength.forEach(({ i }, rank) => (out[i] = { ...players[i]!, overall: overalls[rank]! }));
  return out;
}

export function decodePool(stored: StoredPool): Player[] {
  const players = rerankOverall(decodeRows(stored));
  const rolls = startingBankrolls(players);
  return players.map((p) => ({ ...p, bankroll: rolls.get(p.id)! }));
}

function decodeRows(stored: StoredPool): Player[] {
  if (stored.version !== POOL_VERSION) throw new Error(`Player pool version ${stored.version}, expected ${POOL_VERSION}`);
  return stored.players.map((row, i) => {
    const skills = {} as Record<SkillName, number>;
    stored.skills.forEach((name, k) => (skills[name as SkillName] = row[8 + k] as number));
    return {
      id: i + 1,
      firstName: row[0] as string,
      lastName: row[1] as string,
      gender: row[5] === 1 ? "woman" : "man",
      country: stored.countries[row[2] as number]!,
      colors: { main: row[6] as string, accent: row[7] as string },
      style: stored.styles[row[3] as number] as Style,
      overall: row[4] as number,
      skills: skills as Skills,
    };
  });
}

/** Load the saved pool in the browser. */
export async function loadPlayerPool(url = `${import.meta.env?.BASE_URL ?? "/"}players.json`): Promise<Player[]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load the player pool: ${response.status}`);
  return decodePool((await response.json()) as StoredPool);
}
