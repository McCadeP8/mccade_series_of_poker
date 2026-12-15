/**
 * A Blackjack player's card, opened from their plate: the poker table's
 * player card itself (their colours, expert badges, your notes on them, their
 * skills when Scouting reports is on), with their Blackjack numbers from
 * while you've sat with them in the poker stats' place.
 */
import { useState } from "react";
import type { SeatStats } from "../blackjack/seatStats";
import type { Player } from "../players/createPlayer";
import { noteOn, saveNote } from "./notes";
import { readOption } from "./options";
import { PlayerCard } from "./PlayerCard";

const pct = (n: number, of: number) => (of > 0 ? `${((n / of) * 100).toFixed(1)}%` : "–");

export function BjPlayerCard({
  name,
  country,
  colors,
  player,
  notesKey,
  lines,
  stats: s,
  scope,
  amount,
  onClose,
}: {
  name: string;
  country: string;
  colors: { readonly main: string; readonly accent: string };
  /** The pool player (absent for you). */
  player?: Player;
  /** Where your notes on players are kept (the career's). */
  notesKey: string;
  /** How they play Blackjack, a line each. */
  lines: readonly string[];
  stats: SeatStats;
  /** What the stats cover ("This sitting", "Round 3"). */
  scope: string;
  amount: (n: number) => string;
  onClose: () => void;
}) {
  const [, redraw] = useState(0);
  const decided = s.won + s.lost + s.pushed;
  const tiles = [
    { label: "Net", value: `${s.net > 0 ? "+" : ""}${amount(s.net)}`, count: `${s.hands} ${s.hands === 1 ? "hand" : "hands"}` },
    { label: "Won", value: pct(s.won, decided), count: `${s.won} of ${decided}` },
    { label: "Lost", value: pct(s.lost, decided), count: `${s.lost} of ${decided}` },
    { label: "Pushed", value: pct(s.pushed, decided), count: `${s.pushed} of ${decided}` },
    { label: "Blackjacks", value: pct(s.blackjacks, s.hands), count: `${s.blackjacks} of ${s.hands}` },
    { label: "Busts", value: pct(s.busts, decided), count: `${s.busts} of ${decided}` },
    { label: "Doubles", value: pct(s.doubles, s.hands), count: `${s.doubles} of ${s.hands}` },
    { label: "Splits", value: pct(s.splits, s.hands), count: `${s.splits} of ${s.hands}` },
    { label: "Surrenders", value: String(s.surrenders), count: "hands given up" },
    { label: "Insurance", value: String(s.insured), count: "times taken" },
    { label: "Average bet", value: s.hands ? amount(Math.round(s.bet / s.hands)) : "–", count: "before doubles" },
    { label: "Biggest bet", value: s.hands ? amount(s.biggest) : "–", count: "" },
  ];
  return (
    <PlayerCard
      profile={{ name, country, colors, player }}
      stats={null}
      showSkills={readOption("seeSkill")}
      onClose={onClose}
      note={
        player
          ? {
              text: noteOn(notesKey, player.id),
              onChange: (text) => {
                saveNote(notesKey, player.id, text);
                redraw((n) => n + 1);
              },
            }
          : undefined
      }
      extra={{ title: `Blackjack · ${scope}`, sub: s.hands === 0 ? "no hands yet" : undefined, lines, tiles }}
    />
  );
}
