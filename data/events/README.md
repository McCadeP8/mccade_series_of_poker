# Event library: how to fill it in

Two spreadsheets (save as CSV, or send Excel and I'll convert):

- `events.csv`: one row per event, 100 rows.
- `structures.csv`: the blind/limit sheets, one row per level (plus breaks and day ends). Events that use the same sheet share it, so each sheet is typed once.

Leave a cell blank when you don't know it; I'll fill sensible defaults and list them for you. The example rows show the shape; replace them.

## events.csv

McCade's columns (November 21, 2026):

| Column | What to put | Example |
|---|---|---|
| `event` | Event number, 1 to 100 | `2` |
| `name` | Full event name as it should appear on screen | `#2 $5,000 8-Handed No-Limit Hold'em (1 Re-Entry)` |
| `game` | Game code (list below); it also says the betting (NLH no-limit, LHE limit, PLO pot-limit) | `NLH` |
| `buy_in` | Total buy-in in dollars, fee included | `5000` |
| `table_max` | Seats per table, 2 to 10 | `8` |
| `starting_stack` | Chips each entry starts with | `50000` |
| `prizes` | The real prize pool in dollars (with entries, this gives the fee: 2,622,000 ÷ 570 = $4,600 an entry, so a $400 fee) | `2622000` |
| `expected_entries` | The real number of entries | `570` |
| `places_paid` | The real number of places paid | `86` |
| `rebuys` | Re-entries allowed each person: `0` freezeout, `1`, `2`, ... or `unlimited` (per flight if the event has flights: say so in the name) | `1` |
| `days` | How each day ends, in order, separated by commas (or `/`): a number is that many levels; `F5` plays down to 5 players left; `5\|F9` is whichever comes first; the last day is `Winner`. The number of days is the number of entries. With flights, the first entry is each flight's Day 1 | `10,10,F5,Winner` |
| `late_reg_close_level` | Registration is open **through** this level and closes when it ends | `12` |
| `flights` | Starting flights (1 if none; 4 for Day 1A to 1D) | `1` |
| `day_start` | The date Day 1 starts; best with the year (`2025-05-26`), since Excel turns "26-May" into a date with a guessed year | `26-May` |

Still to settle: which structure sheet each event uses (a `structure` column, or name each sheet by its event number), a `format` column for turbo / bounty / mystery bounty / shootout / heads-up events, and `bounty` amounts for bounty events.

When a day ends at a number of players on one table (for example `F5` at the final table), the next day picks up at the same table with the same seats and button, as the WSOP does; when it ends on more than one table, everyone is redrawn.

### Game codes

Single games: `NLH` (Hold'em), `LHE` (Limit Hold'em), `PLO`, `PLO8` (Omaha Hi-Lo), `PLO5` (5-card), `BIGO`, `STUD`, `STUD8`, `RAZZ`, `27SD` (2-7 single draw), `27TD` (2-7 triple draw), `A5TD`, `BADUGI`, `SHORTDECK`.

Mixed: `HORSE`, `TORSE`, `8GAME`, `9GAME`, `DEALERS`, `MIXED-OMAHA`, `MIXED-TD`, `NLH-PLO`. If a mixed event isn't one of these, put `MIXED` and list the games in `notes` in rotation order.

## structures.csv

One row per level, in order. `row` says what the row is:

| `row` | Meaning | Fill in |
|---|---|---|
| `level` | A blind level | `level`, `minutes`, and the amounts below |
| `break` | A break | `minutes` |
| `dinner` | Dinner break | `minutes` |
| `end_of_day` | Optional: where a day ends, if you'd rather mark it on the sheet than in the `days` column | nothing else |

Amounts, depending on the game:

| Game type | Columns |
|---|---|
| No-limit / pot-limit (Hold'em, Omaha) | `small_blind`, `big_blind`, `ante` (the big blind ante; blank if none) |
| Limit flop games (Limit Hold'em, Omaha Hi-Lo) | `small_bet`, `big_bet` (blinds are half and all of the small bet unless you fill `small_blind` / `big_blind`) |
| Stud games (Stud, Stud 8, Razz) | `ante`, `bring_in`, `small_bet`, `big_bet` (in `structures.csv` today: `small_blind` = bring-in, `big_blind` = small bet, `ante` = ante; the big bet is twice the small bet) |
| Draw games | `small_blind`, `big_blind` for no-limit; `small_bet`, `big_bet` for limit |

Mixed events: give each level **one row per game** with the same level number, and the game's name in `game`, in rotation order (see the H.O.R.S.E. example). Leave `game` blank for single-game sheets.

Structure names are yours to choose; reuse one sheet across every event that plays it.

## What I'll do with it

Load both files into the event library, check them (every event's sheet exists, levels in order, late registration closes before the end of Day 1, flights only with days), and show you anything missing or odd before it goes in. Events in games that aren't built yet (everything except No-Limit Hold'em today) will load and show in the picker, marked "coming soon".
