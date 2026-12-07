/**
 * Tag Team fields: everyone who plays, two to an entry. The event draws twice
 * its entries from the pool (weighted as any field is: toughness, buy-in, the
 * game), then pairs them the way real teams form (`pairUp`: their own country,
 * the strongest they can get, someone like them, or a friend).
 *
 * People come back in person order: the entries' own players first (person 0
 * to entries − 1), then each one's partner (person entries + p is p's partner),
 * as `TournamentOptions.tagTeam` reads them.
 */
import type { GameKind } from "../engine/games";
import type { TagMember } from "../game/tagTeam";
import { pairUp } from "../game/tagTeam";
import type { Player } from "./createPlayer";
import { drawField } from "./field";

/**
 * The people of a Tag Team event, by person. `you`: you play (person 0, not a
 * pool player), with the partner you chose (`partner`, person `entries`), who
 * is kept out of everyone else's draw. Without `you` the field is all bots.
 * Returns `entries × 2` people (or one fewer with you: you aren't in the list,
 * so index i is person i + 1).
 */
export function drawTeams(
  pool: readonly Player[],
  entries: number,
  seed: number,
  toughness: number,
  buyInDollars: number | undefined,
  game: GameKind | readonly GameKind[],
  you?: { readonly country: string; readonly partner: Player },
): Player[] {
  const others = you ? pool.filter((p) => p.id !== you.partner.id) : pool;
  const captainsWanted = you ? entries - 1 : entries;
  const drawn = drawField(others, captainsWanted + captainsWanted, seed, toughness, buyInDollars, game);
  const captains = drawn.slice(0, captainsWanted);
  const rest = drawn.slice(captainsWanted);
  const picks = pairUp(captains, rest, seed);
  // Anyone left without a partner (a tiny pool) gets whoever is free.
  const used = new Set(picks.filter((i) => i >= 0));
  const spare = rest.map((_, i) => i).filter((i) => !used.has(i));
  const partners = picks.map((i) => rest[i >= 0 ? i : (spare.shift() ?? 0)]!);
  return you ? [...captains, you.partner, ...partners] : [...captains, ...partners];
}

/** A player as a team's plan sees them. */
export const memberOf = (p: Player): TagMember => ({ overall: p.overall, shovePoint: p.skills.shovePoint, tilt: p.skills.tilt });
