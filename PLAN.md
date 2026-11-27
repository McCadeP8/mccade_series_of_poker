# McCade's Poker App — Plan

Planning board: https://claude.ai/artifact/9DFcua5Uu4nMKSQJMdBhc9

**Goal:** pick a WSOP event and a quality of opponent, then play that event out against bots.

A single-player game, played for fun, against AI opponents only. Runs locally first; may go public later.

## Decisions

| Topic | Decision | Status |
|---|---|---|
| Opponents | Bots only | Decided |
| Stakes | Play money, no real money | Decided |
| Runs | Locally; public later is a maybe | Decided |
| Language | TypeScript, running in the browser; Python for analysing hand logs | Decided |
| First version | Single-table No-Limit Hold'em | Assumed |
| Bot brain | Rule-based (hand strength and pot odds), bent by skills; not a trained model | Assumed |
| Career mode | One persistent player per profile plays the series; a bankroll pays buy-ins and collects prizes (built November 26, 2026) | Decided |
| Hover stats | Built from hands the player has observed, not the bot's true skills | Recommended |
| Field toughness | Each event has its own field character (e.g. a $10,000 Main Event leans tough, a $600 event leans soft); the opponent quality setting shifts that up or down | Decided |

One rule holds whatever the language: the engine and bots must run with no screen at all, so bot-only tests can run thousands of hands.

## Branches

1. Poker Variants
2. Game Structure
3. Event Library
4. Tournament Simulation
5. Opponent Tendencies
6. UX/UI

## 1. Poker Variants

Every game played at the WSOP. NL = No-Limit, PL = Pot-Limit. Split = Hi-Lo.

| Family | Game | Betting | Pot |
|---|---|---|---|
| Community | Hold'em | NL, PL, Limit | High |
| Community | Short Deck Hold'em | NL | High |
| Community | Omaha | PL | High |
| Community | Omaha Hi-Lo | PL, Limit | Split |
| Community | 5-Card Omaha | PL | High |
| Community | Big O | PL | Split |
| Stud | Seven Card Stud | Limit | High |
| Stud | Stud Hi-Lo 8 or Better | Limit | Split |
| Stud | Stud Hi-Lo Regular | Limit | Split |
| Stud | Razz | Limit | Low |
| Stud | 2-7 Razz | Limit | Low |
| Draw | 2-7 Single Draw | NL | Low |
| Draw | 2-7 Triple Draw | Limit, PL | Low |
| Draw | A-5 Triple Draw | Limit | Low |
| Draw | Badugi | Limit | Low |
| Draw | Badeucy | Limit | Split |
| Draw | Badacey | Limit | Split |
| Draw | Five Card Draw | NL | High |

Mixed events rotate these games: H.O.R.S.E., T.O.R.S.E., 8-Game, 9-Game, Dealer's Choice, Mixed Omaha, Mixed Triple Draw, NLH/PLO.

Not verified against the official Dealer's Choice list: 2-7 Razz, Stud Hi-Lo Regular, A-5 Triple Draw, Badeucy, Badacey, Five Card Draw. Razzdugi was left off as unconfirmed.

## 2–3. Game Structure and Event Library

What each of the 100 events needs:

| Field | What it sets |
|---|---|
| Table max | Seats per table |
| Buy-in | Entry cost and prize pool size |
| Payouts | Places paid and each share (a formula, since it depends on entries) |
| Expected players | Baseline to randomize entries from |

Decided: each event has a field character (how tough its players are), set by default from the buy-in so bigger buy-ins have tougher fields; the opponent quality setting shifts it. It goes into the event data at step 21.

Suggested, not yet agreed: game or rotation, starting stack, blind and ante levels with level length, format (freezeout, re-entry, bounty, mystery bounty, shootout, heads-up, turbo), re-entry and late registration rules, starting flights and days, rake, entry restrictions.

## 4. Tournament Simulation

| Stage | Job | What it does |
|---|---|---|
| Before | Entry count | Randomize from the event's expected players |
| Before | Field creation | Generate a bot with skills for every entry |
| Registration | Arrivals | Spread entries from the start to the end of late registration |
| Registration | Seating | Random seat draw; open new tables as entries arrive |
| Registration | Rebuys | Busted players re-enter by their rebuy skill until late registration closes |
| Registration | Prize pool | Lock entries, pool and payouts when registration closes |
| Play | Blind clock | Levels, antes and breaks |
| Play | Other tables | Simulate hands at tables the player is not sitting at |
| Play | Eliminations | Remove busted players and record finishing places |
| Play | Moving players | Balance tables so none is short by more than a seat |
| Play | Table breaks | Close a table and reseat its players as the field shrinks |
| Play | Day ends | Bag chips, merge starting flights, redraw seats |
| Endgame | Bubble | Hand-for-hand play as the money nears |
| Endgame | Payouts | Pay each finisher; split ties |
| Endgame | Final table | Redraw seats and play down to a winner |
| Throughout | Leaderboard | Chip counts, players left, average stack |
| Throughout | Save and resume | Stop mid-event and pick it up later |

### Clock

The tournament clock is not tied to real time. It is a number the simulation adds to.

| Event | Tournament time added | What the player sees |
|---|---|---|
| The player's decision | The real seconds taken | Clock ticks normally |
| A bot's decision | A sampled think time; short for easy folds, long for big decisions | Instant |
| Shuffle and deal | A fixed chunk per hand | Instant |
| Dealing a street, pushing a pot | A few seconds each | Instant |
| Break or end of day | The whole break | Skipped |

- When the player folds, the rest of the hand resolves at once and the clock jumps by the summed cost.
- Calibrate so a nine-handed table averages roughly 25–30 hands an hour.
- Every other table plays hands until its own time catches up with the player's table.
- A level change that lands mid-hand applies from the next deal.
- On the bubble, tables sync by hand count, not time.

## 5. Opponent Tendencies

A bot is: situation + its own cards + its skills → action. Skills are what make it unique.

How players are generated (planned for step 12):

- The event's field character, shifted by the quality setting, sets the mix of archetypes.
- Each skill is drawn from a bell curve round its archetype's value and kept within 0–100. It is not drawn uniformly.
- Linked skills move together through a few hidden traits: looseness, aggression and competence. For example, loose players call down more; good players are good at several things.
- Skills are tendencies. In play, each spot is a roll weighted by the skill, Accuracy adds noise, and Tilt shifts play for a while after a bad beat.
- Check: generated fields should show realistic tracking stats (VPIP, preflop raise and so on) for each archetype and for the field as a whole.

Do not randomize skills independently. Pick an archetype (tight-aggressive, loose-aggressive, calling station, rock, maniac), then vary each skill a little around it. The "quality of opponent" setting works through the archetype mix and the competence trait, which mostly drives the Skill group.

Bluffing (built in step 11): a bluff happens when a spot suits one (few players left in the hand, late position, a scary board, opponents who fold a lot) and a roll against the Bluff skill succeeds. Bluffs with a draw (semi-bluffs) come first. Continuation bet and Check-raise add their own bluffs, and Accuracy decides how well the spots are chosen.

Names (proposed, not yet agreed): bots get realistic first and last names, about 1,000 of each grouped by region so first and last names match, drawn with the game's seed. No name repeats within an event, and well-known real poker pros are blocked. Planned for step 12, or sooner to replace "Bot 1" to "Bot 8".

### Player skills, each 0–100

| Group | Skill | At 0 | At 100 |
|---|---|---|---|
| Preflop | Hands played | Very tight | Plays anything |
| Preflop | Raise vs call | Always limps | Always raises |
| Preflop | Re-raise frequency | Never re-raises | Re-raises constantly |
| Preflop | Fold to re-raise | Never folds | Always folds |
| Preflop | Steal attempts | Never steals | Steals every chance |
| Preflop | Blind defense | Gives up blinds | Always defends |
| Postflop | Continuation bet | Rarely follows up | Always bets again |
| Postflop | Fold to bets | Never folds | Folds to pressure |
| Postflop | Aggression | Checks and calls | Bets and raises |
| Postflop | Bluff frequency | Never bluffs | Bluffs constantly |
| Postflop | Check-raise | Never traps | Traps often |
| Postflop | Showdown tendency | Needs a strong hand | Calls down light |
| Postflop | Bet sizing | Small bets | Overbets |
| Tournament | Bubble tightness | Ignores the bubble | Folds into the money |
| Tournament | Short-stack shove point | Waits too long | Shoves early |
| Tournament | Bankroll share | Buy-in is nothing | Buy-in is everything |
| Tournament | Rebuy probability | Never re-enters | Always re-enters |
| Skill | Position awareness | Ignores seat | Plays by seat |
| Skill | Accuracy | Frequent mistakes | Rarely errs |
| Skill | Adaptability | Never adjusts | Adjusts fast |
| Skill | ICM awareness | Treats chips as cash | Weighs every pay jump |
| Mental | Tilt | Never tilts | Tilts easily |

Proposed 23rd skill, not yet agreed: Pace (how long a player takes to act).

### Bot input: what a bot sees when it acts

One wide row per decision, built at the moment of the decision. Counts are estimates for nine-handed Hold'em.

| Group | Inputs | Columns |
|---|---|---|
| My cards | Two hole cards, pair, suited, connected | 8 |
| My hand | Strength now, draws, chance to improve | 6 |
| Board | Five cards, street, texture | 16 |
| Table | Players dealt, still in, left to act, my position | 6 |
| Blinds | Small blind, big blind, big blind ante, level | 4 |
| My chips | Stack in chips and big blinds, chips already in | 3 |
| Each opponent | In hand, position, stack, bet this street, total in, last action, all-in | 8 x 7 = 56 |
| Price | Pot, to call, pot odds, min raise, SPR, effective stack | 6 |
| Action so far | Per street: bets, raises, last aggressor, my role | 4 x 4 = 16 |
| Tournament | Players left, places paid, bubble distance, next pay jump, average stack, my rank, chips on table, chips in play | 8 |
| Reads | Per opponent: looseness, aggression, folds to bets, hands seen, showdowns seen | 8 x 5 = 40 |
| My skills | The 22 skills above | 22 |
| Total | | About 190 |

A bot must never see other players' hole cards, showdown results it wasn't shown, or anything from the future of the hand.

### Hand log (storage)

Separate from the bot input. Three narrow tables:

| Table | One row per | Holds |
|---|---|---|
| Hands | Hand | Event, level, blinds, ante, button, board cards, final pot, tournament stage |
| Hand players | Player in a hand | Seat, position, starting stack, hole cards, result, chips won or lost, finishing place |
| Actions | Action | Street, player, action, amount, to call, pot before and after, stack before and after, SPR, hand strength |

## 6. UX/UI

| Area | Element | What it shows |
|---|---|---|
| Table | Table and seats | Up to nine seats, the player's at the bottom |
| Table | Cards | Hole cards, the board, opponents face down |
| Table | Chips | Stacks, bets in front of players, pot and side pots |
| Table | Buttons | Dealer, small blind and big blind markers |
| Table | Player plates | Name, flag, own colours, last action (built) |
| Table | Turn marker | Whose turn it is and time left to act |
| Your controls | Action buttons | Fold, check or call, bet or raise |
| Your controls | Bet sizing | Slider, typed amount, pot-share buttons, all-in (built) |
| Tournament | Event name | Always on screen |
| Tournament | Clock | Level, time left, current and next blinds, next break |
| Tournament | Status | Players left, places paid, average stack, your rank |
| Tournament | Structure sheet | Click to open: blind levels and payouts |
| Tournament | Leaderboard | Chip counts across every table |
| Player info | Player card | Click a plate: live stats and skills (built, See Stats / See Skill) |
| Feedback | Showdown | Hands revealed, winning hand named, pot awarded (built; slow all-in runout) |
| Feedback | Alerts | Level up, table move, bubble, in the money, bust-outs |
| Feedback | Hand history | Review past hands with every player's cards (built); replay not yet |
| Menus | Event picker | Choose the WSOP event and opponent quality |
| Menus | Speed controls | Skip ahead after a fold, fast-forward |
| Menus | Save and resume | Leave mid-event and come back |
| Menus | Settings | Four-colour deck, sound; big blinds and chips are built as BB Mode and Chip Mode |

### Table design (decided, built)

These were chosen by McCade. Do not change them without asking.

- **Name:** the game is "McCade's Series of Poker" (page title, header, title screen and table logo; renamed from "McCade Series of Poker" on November 23, 2026 at McCade's request). Your own name plate keeps your name.
- **Stakes:** stacks start at $1,000; blinds start at $5/$10 with a big blind ante equal to the big blind. Levels rise every 15 hands (McCade's call, November 20, 2026): 5/10, 10/20, 15/30, 20/40, 30/60, 40/80, 50/100, 80/160, 100/200, 150/300, 200/400, 300/600, 400/800, 500/1000.
- **Money:** amounts show as dollars by default; Chip Mode and BB Mode change that (see Game screen below).
- **Chip colours:** white $1, red $5, blue $10, green $25, black $100, yellow $1,000, orange $5,000, dark green $25,000, gray $100,000. Blue must stand out on the felt (royal blue with a white ring).
- **Chips are numbered:** one chip per colour, and the number on it is how many of that chip there are. A red chip marked 10 is $50.
- **Chip Mode stacks:** with Chip Mode on, a player's chips sit on the table in front of them with no amount shown, so the player has to add it up. Stacks use working chips: a bigger chip appears only once there are five of it ($1,000 is 10 black, not 1 yellow). With Chip Mode off (the default), stacks, bets and the pot are plain amounts instead of chips.
- **Bets and pot:** bets go just over the betting line, using the fewest chips (Chip Mode) or as an amount. The pot in the middle is what has been pulled in; bets still out are not added to it.
- **Buttons:** the dealer, small blind and big blind buttons are discs on the table, inside the betting line beside the player's bet: on the player's right, or the left if that side is taken by another bet or the middle of the table. At a crowded 8 or 9 seat table, where two bets at the top leave no room, they sit on the betting line just behind the bet.
- **Stacks round the ends:** where the table curves, the player area is narrow, so stacks there are at most two chips wide and wide bets move in just far enough to clear them.
- **Table colours:** dark blue felt inside a black betting line set 15% in from the edge; medium blue player area outside the line; a darker outer rail. Since November 21, 2026 (McCade's request) this blue is one of seven event colours, each a single colour throughout (felt, betting line, logo and print, player area, rail): blue, green, red, purple, yellow, white (ivory felt, dark print) and black (silver print). Each event has one (`tableColor` in the event options; until the event library sets it, picked from the seed; `?table=green` in the address overrides). Every final table is the championship gold instead (`table-theme-final`), the one table that is dressed up: the room dims under a warm spotlight; a black leather rail with gold piping inside and out and a band of light that travels round it; a satin gold player area; a deep bronze felt with a faint gold brocade, a sheen and a few twinkling sparkles; a gold betting line; the logo in gold foil with a shine that passes now and then; "✦ FINAL TABLE ✦" engraved above it; gold card slots; and a golden flash as the table is revealed. Motion stops for players who ask for reduced motion. Themes are CSS classes on the table area in `styles.css`. Your own plate is always the original blue, whatever the table (McCade's call).
- **Centre of the table:** a small "McCade / Series of Poker" logo at the top, five outlined card slots below it as part of the logo (board cards are dealt into them), and the pot below the cards.
- **Cards:** large ranks and suits; board cards and the human's hole cards are bigger than the bots' face-down cards.
- **Players and tables:** a game starts with 9 players by default (`?players=2` to `9` in the address changes it). There are four tables: 9 seats for 7–9 players, 6 seats for 5–6, 4 seats for 3–4 and 2 seats heads-up; fewer seats means a shorter table. Players are always spaced evenly round the table, with no empty seats. After any bust-out, everyone is redrawn to random chairs, at a smaller table if the field fits one, and the button is drawn again.
- **Layout code:** seats, chips, buttons and bets are placed by distance from the rail and the line (`src/ui/tableGeometry.ts`), so they hold their place at any window size.

### Game screen (decided, built)

Also chosen by McCade; ask before changing.

- **You:** McCade Pearson, United States. Your plate is in the table's blues.
- **Opponents:** 8 players drawn at random from the saved pool of 50,000 (the same ones for the same seed), each played by the skilled bot with their own skills. Each plate shows the name, then the country's flag, in the player's own two colours.
- **Display options** (top right, remembered between visits):
  - **See Skill** (on for now): click an opponent to see their style, overall and all 22 skills.
  - **See Stats** (on for now): click any player, you included, to see their live stats in this tournament, 15 tiles in three rows: VPIP, PFR, RFI, 3Bet, F3B / ATS, FTS, CBet, FCB (fold to c-bet), XR (check-raise) / FtB, Agg, WWSF (won when saw flop), WTSD, W$SD, each with its count.
  - **Chip Mode:** on shows chips on the table (stacks, bets, pot) with no amount labels, and plain chip counts elsewhere. Off (the default) shows no chips anywhere: stacks, bets and the pot are amounts ("$1,035").
  - **BB Mode:** every amount in big blinds to one decimal; blinds read "0.5 BB / 1 BB · Ante 1 BB". Your bets are entered in steps of 0.1 BB. With Chip Mode on too, each chip counts big blinds (a 100 BB stack is ten blue 10 BB chips) and anything under one big blind is in pink 0.1 BB chips.
  - With both See options off, plates show only name and flag.
- **Betting controls:** Fold, Check/Call, Bet/Raise; size buttons Min, 25%, 33% (a true third), 50%, 75%, 100% (of the pot after calling) and All-in; a slider and a typed amount. Enter in the amount box makes the bet. Under the status line: the pot (including bets still out) and, when you face a bet, "To call". No pot odds on screen: McCade wants to do that maths at the table.
- **Dealing:** no Deal button. A finished hand stays up for 2.5 seconds, then the next is dealt.
- **All-in before the river** (every all-in, not only yours): the hands are turned face up at once and the all-in players' plates glow red and pulse, with an ALL-IN badge. After 5 seconds the flop comes one card a second, the turn 5 seconds later and the river 8 seconds after that. Nothing gives the result away until the river is out: winners, stacks, "Out" plates, the players-left count and "You finished…" all wait.
- **Feed (hand log):** keeps every hand of the game, scrolling once full, newest at the bottom. Each hand is headed "Hand N"; each action names the position ("BB Santiago Vargas: Fold"). The result shows the board and, at a showdown, each hand's best five cards, winner first in green ("BTN Freya Wood won with K♠ K♣ Q♣ 10♦ 6♦ (Pair of kings)", then "over …"). Lines already written keep their units when Chip Mode or BB Mode is switched.
- **Leaderboard** (button top right): everyone still in, biggest stack first (top 20), with stack, VPIP/PFR and hands played, plus the average stack; below it the eliminated players by finishing place and the hand they went out on. Click any row to open that player's card, so eliminated players' stats can still be looked up. During an all-in runout it gives nothing away.
- **Player clocks (backgammon style, `src/game/clock.ts`):** every player, you and each bot, has a 10-minute time bank for the tournament. Each turn the first 10 seconds are free (a green bar on the acting plate); after that the bank runs (amber; red and pulsing under a minute). With **Fast Bots** on (the default) bots act on screen in 0.25–0.75 s; off, they really take their think time. Either way they are charged a realistic think time (`src/bots/thinkTime.ts`: quick easy folds, longer on later streets, for raises, and when a big share of the stack is at stake; a steady per-player tempo 0.7–1.4 from the player id; log-normal noise; about 6% of big decisions tank into the bank). A bot never times out; under a minute of bank it is rushed and its Accuracy, Position and ICM awareness fall toward 10% of normal. **You at zero:** you sit out, folding every hand, and the rest of the tournament is played out at once (you are blinded down); the finish screen says so. Each action in the feed shows how long the turn took. `?bank=<seconds>` in the address sets a shorter starting bank, for testing. Later idea: bonus bank time at certain levels.
- **Levels by the tournament clock (November 20, 2026):** 30-minute levels (`levelMs`). Tournament time is not wall time: each action adds its time (yours real, bots' sampled think time, scaled by `PACE` in `thinkTime.ts`), and each hand adds 35 s + 1 s per player dealt in (about 44 s at a full table) for awarding the pot, shuffling and dealing (`handOverhead`). On screen the clock keeps running between hands, through all-in runouts and the pause before the deal, up to that overhead. A level that runs out mid-hand starts at the next deal. The top bar and a big clock in the table's bottom-left corner show the time left. Measured (300 games): 20 hands an hour at a full table, 25 six-handed, 58 heads-up, 35 overall; median 106 hands and 188 minutes; median chips in play at the end 90 BB (43% end above 100 BB). `npm run sng-sim -- 300` uses the clock; `npm run sng-sim -- 300 15` the old 15-hand levels.
- **Knocked out:** the rest of the tournament is played out at once, bots only (stats still tracked), and the finish screen opens with the full final standings. The feed gets one line ("The last N hands were played out at once.").
- **Finish screen** (`src/ui/FinishScreen.tsx`): your place (gold when you win), prize and net units, the hand you went out on and to whom (click to open), hands dealt and won, knockouts, biggest stack, biggest pot won, your 15 stats, and the final standings. "Look at the table" closes it; a Result button reopens it.
- **Structure** (button next to Leaderboard, `src/ui/Structure.tsx`): buy-in, level length, the payouts (share of the pool, prize, and who won each paid place once decided), and every blind level, past ones dimmed and the current one highlighted with its time left. Payouts live here, not in the top bar or the leaderboard.
- **Animations** (CSS keyframes in `styles.css`, keyed elements in `App.tsx`): hole cards fly in from the middle one at a time from the small blind round (150 ms apart); folded cards slide toward the middle and vanish; a burn card goes face down left of the board before each street; board cards flip in (the flop's three 260 ms apart, after a 350 ms burn); bets slide out from the player's chips; at the end of a street the bets sweep into the pot; at the end of a hand the pot is pushed to each winner's chips; the acting plate glows gold and a winner's plate flashes green. Bots wait for the deal or a new street to land before acting. `prefers-reduced-motion` turns it all off.
- **Sounds** (`src/ui/sound.ts`, synthesised with Web Audio, no files; **Sound** option, on by default): card flicks for every dealt card and board card, a soft burn flick, check knocks, fold swish, chip clacks (more chips for bigger bets), an all-in thump with a chip shove, a chip cascade when the pot is pushed, a chime on your turn, a double beep when your bank starts, ticks in your last 10 seconds, a fanfare when the blinds go up, a falling tone on a bust, and a victory run if you win.
- **Showdown highlight:** after a showdown that reaches the river, the five cards that won the main pot (each winner's, if split) lift and glow gold; the winner's other cards and the unused board cards dim.
- **Sound test:** `?sounds` in the address shows a panel with a button for every sound. Chips are noise impulses through resonant filters (`clack`), grouped into uneven rattles (`rattle`) with a felt slide; no oscillators, which sounded like a boing.
- **4-Color** option: a four-colour deck (spades black, hearts red, diamonds blue, clubs green).
- **Stats format:** every stat shows as a percentage with two decimals ("23.53%").
- **Hand viewer:** click a finished "Hand N ›" heading to see every player's position, hole cards, outcome and result, and the full board (cards never dealt are dimmed).
- **Saved hand history** ("Save hand log"): three tables (hands, players, actions). It has every player's hole cards and a `fullBoard`: all five cards, including ones never dealt because the hand ended early.
- **Payouts and ICM:** the sit-and-go costs 1 unit and pays 5.5 / 2 / 1 units to the top three (8.5 of the 9 units entered; the other 0.5 acts as the house fee). The top bar shows "Pays 5.5 / 2 / 1" (hover for details); finishing shows your place and prize ("You finished 2nd of 9. You win 2 units."). The leaderboard shows each remaining player's ICM value in units and each eliminated player's prize. Bots are given the payouts (`tournamentInfo` in `session.ts`) and, for any call risking a sixth of their stack or more, work out the real ICM price with `icmCallNeed` (`src/engine/icm.ts`, Malmuth-Harville): the extra equity ICM demands over chip odds is added to what they need, scaled by ICM awareness. Bubble tightness still adds its own fear near the money. The bots don't yet keep reads on opponents or tilt between hands in the game.

## Build plan

A step is done only when its test passes. Engine first, then one playable table, then bots, then the tournament.

| Step | Stage | Build | Test before moving on |
|---|---|---|---|
| 1 | Engine | Cards, deck, shuffle, deal | 52 unique cards; shuffles come out random over many runs |
| 2 | Engine | Hold'em hand ranker: best five of seven | A set of known hands ranks in the right order; ties are caught |
| 3 | Engine | Betting: blinds, ante, legal actions, minimum raise, all-in | Scripted hands reach the expected pot and stacks |
| 4 | Engine | Side pots and showdown | Three-way all-ins split correctly; total chips never change |
| 5 | Engine | Hand log: hands, players, actions | Replaying a logged hand gives the same result |
| 6 | One table | Random bot that only makes legal moves | 10,000 bot-only hands with no crash and no lost chips |
| 7 | One table | Bare table screen: cards, chips, buttons, action controls | You can play a full hand against random bots |
| 8 | One table | Single-table tournament: blind levels, bust-outs, winner | You can play one table down to a winner |
| 9 | Bots | Bot input builder, about 190 columns | Inputs match the hand log; no hidden cards leak in |
| 10 | Bots | Rule-based bot using hand strength and pot odds | It beats random bots clearly over many games |
| 11 | Bots | The 22 skills bend the bot's rules | In bot-only games, each bot's stats match its skills |
| 12 | Bots | Player generator: archetype, variation, quality setting | Fields look varied; tough fields beat soft fields |
| 13 | Tournament | Tournament clock with a time cost per action | Pace lands near live speed; levels change on the next hand |
| 14 | Tournament | Many tables: seating, moving players, table breaks | A 500-player bot-only event finishes; tables stay balanced |
| 15 | Tournament | Random entries, late registration, rebuys | Entry counts land near expected; rebuys stop when registration closes |
| 16 | Tournament | Payout formula, bubble, hand-for-hand | Payouts add up to the prize pool at any field size |
| 17 | Tournament | Fast resolution for tables you can't see | A 5,000-player event runs quickly; results resemble the full simulation |
| 18 | Tournament | Save and resume | Save mid-event, reload, and the state is identical |
| 19 | Full game | Tournament screen: clock, event name, status, structure sheet, leaderboard, alerts | Every number on screen matches the simulation |
| 20 | Full game | Hover stats and hand history | Stats match what the hand log says you have seen |
| 21 | Full game | Event library: Main Event plus a few Hold'em events | Each event loads and runs bot-only to a winner |
| 22 | Full game | Event picker with opponent quality | You play one event from first hand to finish: the goal, met once |
| 23 | Expand | Formats: six-max, bounty, shootout, heads-up, starting flights | One bot-only event of each format finishes correctly |
| 24 | Expand | Variants one at a time: Omaha, Hi-Lo, stud, draw, then mixed rotations | Per variant: rules tests pass, then 10,000 bot hands |
| 25 | Expand | Enter all 100 events | Every event runs bot-only from start to finish |
| 26 | Finish | Tune bot difficulty and speed; add animation and sound | You play the Main Event start to finish and it feels right |

## Progress

| Step | Status | Where |
|---|---|---|
| 1 Cards, deck, shuffle, deal | Done | `src/engine/cards.ts`, `src/engine/rng.ts` |
| 2 Hold'em hand ranker | Done | `src/engine/handRank.ts` |
| 3 Betting | Done | `src/engine/betting.ts` |
| 4 Side pots and showdown | Done | `src/engine/pots.ts` |
| 5 Hand log | Done: three tables (hands, players, actions), replay from a log, CSV and JSON export. Hand strength per action added in step 9 | `src/engine/handLog.ts`, `src/engine/hand.ts` |
| 6 Random bot | Done | `src/bots/randomBot.ts` |
| 7 Bare table screen | Done (React + Vite), styled as described under "Table design" and "Game screen". A terminal version also exists: `npm run play` | `src/ui/App.tsx`, `src/ui/styles.css`, `src/ui/chips.ts`, `src/ui/tableGeometry.ts` |
| 8 Single-table tournament | Done: blind levels rise every 15 hands, players finish in bust order, play runs to a winner. Levels now run on the tournament clock (step 13); hand-counted levels remain as an option (`handsPerLevel` without `levelMs`) | `src/game/session.ts` |
| 9 Bot input builder | Done: 199 columns (opponents get 8 columns each: present, in hand, position, stack, bet, total in, last action, all-in). Bots only see a `BotView` (public state + own cards). Hand strength is now logged per action. Tournament, reads and skills columns take defaults until steps 11–19 fill them | `src/bots/botInput.ts`, `src/engine/handStrength.ts` |
| 10 Rule-based bot | Done: raises when equity is well above its fair share of the pot, calls when equity beats pot odds, otherwise checks or folds; no bluffs yet. Against five random bots it wins 69 of 120 sit-and-gos (58%, random would be 17%), average place 1.9. Nine-handed, two rule bots against seven random bots: one of the two won 228 of 300 (76%, random would be 22%), and they finished first and second in 30% | `src/bots/ruleBot.ts` |
| 11 Skills bend the bot | Done: the skilled bot uses all 22 skills as weighted rolls. In bot-only play (36 bots with random skills, 800 hands per table) each skill's stat rises with the skill: rank correlation 0.65 to 0.99 for the 14 table skills (the test requires 0.5). Shove point, Bubble tightness, ICM awareness, Bankroll share, Rebuy, Tilt, Accuracy and Adaptability have their own tests. Against five random bots an all-50 bot wins 38% of sit-and-gos, a tight-aggressive one 46% (random would be 17%). The game screen now uses it for every opponent | `src/bots/skilledBot.ts`, `src/bots/skillStats.ts` |
| 12 Player generator | Done: `createPlayer` gives a name, country, style, 22 skills and a display-only Overall. Talent is skewed low (about 44% of players under 40 overall, 3% at 80+); a style (tight-aggressive, loose-aggressive, nit, weak-tight, calling station, loose-passive, maniac) is picked by talent; skills are drawn around talent and style with personal looseness/aggression leanings and noise, so they correlate but every player is unique. Countries follow a WSOP-like mix (60% US). Each player also has a gender (about 7.6% women) and two personal colours for their name plate (pool version 2, 5.7 MB). 50,000 players are frozen in `public/players.json` (seed 20261120); `npm run make-players` regenerates it and changes every player, so only on purpose. Strong players (65+) beat weak ones (35 and under) by about 49 bb/100 six-handed. Used for the opponents in your game | `src/players/` |
| 12b Field quality setting | Done (November 21, 2026): each event has a field character, `fieldToughness` in the event options (0 is an ordinary field). `toughnessForBuyIn` sets it from the buy-in in dollars, for the event library: 0 at $1,500, +0.35 per doubling, kept within -1 to +1.25 ($600 about -0.46, $10,000 about +0.96). The opponent quality setting (very soft, soft, standard, tough, very tough) shifts it by -1, -0.5, 0, +0.5 or +1, kept within ±2. Players are drawn from the frozen pool without repeats, each weighted by exp(toughness × z), where z is how many standard deviations their overall is above the pool average. Field average overall: 20 at -2, 29 at -1, 44 at 0 (the pool), 62 at +1, 74 at +2. Players rated 35 or under make up 69% of a -1 field and 8% of a +1 field; tight-aggressive players go from 17% to 43%. Bot-only check (`npm run sng-sim -- 400 clock tough-vs-soft`, 4 or 5 players from a +1 field against the rest from a -1 field): tough side average place 4.71 and +0.057 units a game, soft side 5.30 and -0.173. In the game, `?quality=very-soft` (or `soft`, `tough`, `very-tough`) picks the setting until the event picker (step 22) does it on screen. Both presets are 0 for now. The same seed now gives different opponents than before 12b | `src/players/field.ts` |
| 13 Tournament clock | Done for one table: tournament time adds each action's time (yours real; bots' sampled from `thinkTime.ts`, never shown as a wait unless Fast Bots is off) plus 35 s + 1 s per player between hands; 30-minute levels change at the next deal, with overrun counting toward the new level. Pace about 20 hands an hour full, 25 six-handed, 58 heads-up, 35 overall. Backgammon player clocks (10 s free a turn, 10-minute bank). Still to do for step 14: other tables catching up to your table's time, bubble hand-for-hand sync | `src/game/session.ts`, `src/game/clock.ts`, `src/bots/thinkTime.ts` |
| 14 Many tables (first cut: 18 players, two tables) | Done for 18 players: `src/game/tournament.ts` seats players at random over tables of nine; each table plays on its own copy of the clock and the others catch up to yours (`advanceTables`). Between hands: a table two or more bigger gives up the player due the big blind next, who takes the empty chair where they'll post the big blind soonest; when the field fits on one fewer table, the smallest table breaks (all tables wait to finish their hands); at 9 left the final table is redrawn with a drawn button. Dead button rule (engine `deadSmallBlind`). Busts in one hand at one table: smaller starting stack places lower. Hand-for-hand (`handForHandAt`, default one more than paid, only with more than one table): every table plays one hand and waits, each hand costs exactly 2 minutes, and busts in the round are placed together by starting stack. Payouts 9 / 5 / 2 / 1. Game screen: your table via `tableView` (player ids as table seats); header shows the table; notices for moves, breaks and hand-for-hand; Final Table and In The Money popups; leaderboard has a table column and table summaries. Stats: "At your table" (hands you sat in) and "Whole tournament" (other tables counted from their hand logs, `trackFromLog`); final standings open any player's skills and whole tournament. `npm run mtt-sim -- 60` (60 events: median 193 hands across both tables, 272 minutes, final table at about 98 minutes, 1.9 moves an event, median 60 BB in play at the end); `--paid=12` exercises hand-for-hand (about 12 hands). Hands are named "table.hand" (1.14 is table 1's 14th hand) and logged with the tournament clock at the deal and the end (`label`, `startClockMs`, `endClockMs` in the hand log; the feed shows "Hand 1.14 · 0:42:10–0:43:55"). A table is shown as it was dealt until its next deal: players who moved away or busted keep their chairs, newcomers wait, and you switch tables when your next hand is dealt (at once if your new table deals you in first, or the old table deals on without you). The table on screen is driven by the game screen; the others catch up in the background, and the background never acts for you (a `Decider` returning null makes the table wait) unless you've run out of time. The felt shows "Table N" (or "Final Table") above the logo. The Final Table and In The Money popups hold the next deal until dismissed. Test options: `?autopilot` plays your hands as a bot; `?field=10` (10 to 18) plays a smaller two-table field to reach the final table quickly. Still to do for big fields: many tables at once, fast resolution off-screen (step 17), nothing else known | `src/game/tournament.ts`, `src/cli/mttSim.ts` |
| 15a Late registration (first cut) | Done: the standard event (`LATE_REG_EVENT`) starts 8 players on one table; late registration runs the first two levels (60 minutes). Each of the 50,000 pool players joins with a 1-in-5,000 chance, so the number of late entrants is Poisson (about 10; 100 events: average 17.9 entries, 14 to 22 for 80%, 11 to 27 seen). Two thirds arrive at random through the first 55 minutes (a Poisson process), a third in a rush in the last 5 (`entryPlan`). Each takes the seat where they'll post the big blind soonest, at the table with fewest players; when every table is full a new table opens and balancing fills it. If nobody can play while waiting for entrants, the clock runs on to the next arrival. Payouts follow the field (`payoutsFor`): pool = entries less a 1/18 house fee, about the top fifth paid, shares in proportion to 1/place^1.3 (18 entries: 9.4 / 3.8 / 2.3 / 1.5); shown as "projected" in Structure until registration closes. Money, hand-for-hand and the Final Table wait for registration to close (one table at the close is the final table). Screen: "Late reg 34:10 · 12 entries" in the top bar and on the level clock, notices for registrations, new tables and the close ("Registration closed: 16 entries, 15.1 units prize pool, 3 paid."). Re-entry: see 14g. `npm run mtt-sim` runs this event; `--fixed` the old fixed 18 | `src/game/tournament.ts` |
| 14b Big-field engine | Done (engine; the game screen still plays ~18-entry events): off-screen tables play a whole hand per step without rebuilding the tournament per action (`playHandAt`); players left, chips in play and seat lookups are constant time (seat index cached per tables array); a bot's rank uses a sorted stack table rebuilt about once per round of hands; logs can be capped per table (`historyPerTable`). Big fields (100+ entries) pay in tiers (`payoutsFor` / `payoutTiers`): 15% paid, min cash at least 1.5 buy-ins, final table place by place, then 10-12, 13-15, 16-18, 19-27 and growing bands; Structure groups tied places. Measured with real skilled bots (`npm run big-sim -- N`): 1,000 players 20 s, 3,000 players 61 s (about 300 µs per decision), 10,000 players (1,112 tables, 90,818 hands) 4.7 minutes (about 0.37 ms per decision; it was 25 minutes until open-table lists and seat counts were cached, since late in a big event nearly every table in the list is broken); chips all accounted for at every size, memory flat (75 MB at 10,000). Found and fixed an engine bug on the way: a walk with a dead small blind lost the big blind's ante | `src/game/tournament.ts`, `src/cli/bigSim.ts` |
| 14c Background worker | Done: the tables you aren't watching run in a web worker (`src/game/tourWorker.ts`, jobs in `offscreen.ts`, page side `tourRunner.ts`). During your hand only your table moves; while a result is on show the worker catches the other tables up to your clock, makes moves and breaks and gets your table ready to deal (the deal waits for it and for the usual pause). Once you're out (or out of time) the worker plays the event to the end, with a "Playing out the rest" card showing players left and a progress bar. Finished hands come back as logs for the whole-tournament stats; time banks go there and back. Without workers, or if one fails, the same jobs run on the page. Off-screen bots use 12 equity trials in fields over 200 (40 otherwise) | `src/game/offscreen.ts`, `src/game/tourWorker.ts`, `src/game/tourRunner.ts` |
| 14d 1,000-player event | Done: `?event=1000` plays `BIG_EVENT`: 200 at the start, late registration for 120 minutes (about 4.7 entries a minute for 110 minutes, then about 28 a minute in the last 10), about 1,000 entries. Leaderboard: the top 20 still in (and you), the best 20 finishers out, a search box, and an "Everyone I've played against" toggle. ICM over 12 players is sampled (Harville race) and smoothed across similar stacks (about 80 ms at 1,000), worked out only while the leaderboard is open | `src/game/tournament.ts`, `src/ui/Leaderboard.tsx`, `src/engine/icm.ts` |
| 14e Big-field records (November 21, 2026) | Done: the hand each player went out on is kept by the tournament (`outHands`, by player id), apart from the per-table history cap, so the leaderboard, player cards and hand viewer always find it. The winner's deciding hand is kept too (`winningHand`): the finish screen says "Won on hand 3.41, knocking out …" and the winner's card shows it. With `historyPerTable`, every hand you were dealt in is kept; only other hands are capped. `tableView` hands the screen the same merged history until a hand finishes (it was rebuilt and re-sorted on every action), and the leaderboard looks up "out on" hands directly instead of searching the history for each player | `src/game/tournament.ts` |
| 14f Tournament days (November 21, 2026) | Done: `dayLevels` in the event options gives each day's levels (`[10, 10]`: Days 1 and 2 play 10 levels each, Day 3 plays to a winner). When a day's last level ends each table finishes its hand and deals no more; once all have stopped the chips are bagged (stacks carry over), a `dayEnd` event fires, and everyone left is redrawn at random over as few tables as hold them (lowest table numbers kept, evenly, button drawn again). The clock carries on from the day's end. Late registration must close by the end of Day 1. Screen: "Day 2 · Level 11" in the top bar and on the level clock; a "Chips Bagged" popup (players left, your stack and chip rank, your Day 2 table and seat) holds the next deal. `BIG_EVENT` uses `[10, 10]` as a placeholder until the real structures. `?days=2,2` sets the days for testing. Checked in the browser: Day 1 ended, popup shown, Day 2 dealt at a redrawn table. Not built: starting flights (Day 1A/1B/1C merging into Day 2) | `src/game/tournament.ts`, `src/ui/App.tsx` |
| 14g Re-entry (November 21, 2026) | Done: a player who busts while late registration is open may buy in again as a new entry: a new player id (`TourPlayer.person` links entries of the same person, `entry` counts them), named "McCade Pearson #2", seated like a late entrant at the table with the fewest players (usually a different table). The WSOP seats re-entries by a fresh random draw; this keeps the existing late-registration seating. `reEntry` in the event options: `maxReEntries` (re-entries each: 0 freezeout, 1 one re-entry, Infinity unlimited; both events: 1), each bot's chance (its Rebuy skill as a share, filled in by the game) and a 1 to 5 minute trip to the cage (a bot that busts just before the close is still registered at the close: being in line counts). WSOP rule, checked: you must be registered or in line when late registration closes, with no exceptions, so a bust after the close can't re-enter even if the hand started before it. Places and the prize pool count entries. You: when you bust with re-entry open, a "You're Out" popup offers Re-enter or No thanks; the play-out and finish screen wait for your answer; your net on the finish screen counts every buy-in. Stats (At your table and Whole tournament) are kept by person, so they cover all of a player's entries; leaderboard rows are by entry (your first entry shows as eliminated, "#2" as still in). Each new entry gets a fresh 10-minute time bank. Checked in the browser: bots re-entered with "#2" names. Your own re-entry popup is covered by an engine test but wasn't reached in a browser run | `src/game/tournament.ts`, `src/ui/App.tsx`, `src/game/offscreen.ts` |
| 14h Gambling as re-entry closes (November 21, 2026) | Done: `TournamentInfo.reEntryLeftMs` tells a bot how long it has to re-enter (absent if it can't). Over the last 20 minutes (`GAMBLE_WINDOW_MS`) a bot gambles in proportion to closeness × its own chance of re-entering (`gambleFactor`; since 14j the chance comes from `reEntryChance`): it plays more hands, raises and re-raises more, folds less, calls down and shoves more, and calls all-ins needing up to 14 points less equity. Measured (`npm run reentry-sim -- 400` and `--no-gamble`, standard event to the close): in the last 20 minutes likely gamblers (Rebuy × (1 − Bankroll share) ≥ 0.3, a third of the pool) bust 343 times against 213 without gambling (+61%), everyone else 551 against 461; re-entries 7.8% of entries against 6.4%. Earlier windows are unchanged | `src/bots/skilledBot.ts`, `src/cli/reEntrySim.ts` |
| 14i Starting flights (November 21, 2026) | Done: `flights` (and `heroFlight`) in the event options. Each flight has `playerCount` starting players and its own late registration (its own arrival plan) and re-entries; tables, players and arrivals carry their `flight`. On Day 1 the flights never mix: registration, balancing and table breaks stay within a flight, and hand-for-hand, the money and the final table wait for the merge. At the end of Day 1 (needs `dayLevels`) every flight's survivors are bagged and redrawn together for Day 2. The flights play side by side on the clock rather than on separate days, which changes nothing in the play and lets the background worker run them as ordinary other tables. Places and the prize pool count every flight's entries. Screen: "Day 1B · Level 3"; table news from other flights is left out of your notices; the bag popup says "Day 1 is over in both flights". `?flights=3&flight=B` in the address (with `?days=` or a default of 10 + 10 levels). Checked in the browser: Day 1B played, Day 1 bagged in both flights, Day 2 dealt at a merged table. Not built: a person playing a second flight after busting one (WSOP allows it in some events) | `src/game/tournament.ts`, `src/ui/App.tsx` |
| 14j Re-entry decisions (November 21, 2026; recalibrated to real data the same day) | Done: a busted bot's chance to buy in again (`reEntryChance` in `skilledBot.ts`, dials in `RE_ENTRY`) is temperament × pro bonus × affordability × fresh-stack value × bullets fired. Temperament: 0.5 + 0.5 × Rebuy. Pro bonus: × (1 + 0.6 × (Accuracy − 40%)), since strong players fire bullets as routine. Affordability: the buy-in against 8 × their comfortable buy-in (1 / (1 + ratio^1.5)): the field draw has already chosen players who can afford to play, so once in they rarely balk at firing again. Comfortable buy-in from Bankroll share: 44 (the median) is comfortable at $1,500, ten times more for every 16 points lower. Fresh-stack value: full at 20 big blinds or more, never below 70%. Bullets: × 0.85 for each entry already used. Events carry `buyInDollars` (both presets $1,500). Fields weigh who can afford the buy-in (`drawField(..., buyInDollars)`: weight ÷ (1 + (buy-in ÷ comfortable)^2.5)); this also makes paid fields a bit stronger (average overall at $1,500: 49, was 44 by skill alone). Gambling near the close follows the same chance (`reEntryChance` × closeness × 0.6). Real data used (re-entries as a share of all entries): WSOP 2024 $500 Mystery Bounty 42% (3,462 entries, 2,005 unique); EPT Barcelona 2025 €5,300 Main 27% (2,045 / 1,490); EPT Barcelona €1,650 Open 55% (5,035, 2,750 re-entries); Triton ONE Main 56% (1,006 / 439); Triton Jeju $15K 30% (379 / 266), $25K 34% (262 / 173), $100K Main 37% (285 / 180); WSOP 2024 $250K Super High Roller about 25 to 32% (about 75 / 51 to 57). The WSOP Main Event is a freezeout. Read: with about 45 to 50% of entries busting before a full-length late registration closes, these mean roughly 65 to 95% of busted players buy in again, highest in high rollers, not lowest. Model now (`npm run reentry-odds`, first bullet, fresh stack 20 BB or more): $400 70%, $1,500 76%, $3,000 80%, $10,000 to $50,000 85%, $100,000 83%, $250,000 77% (the pool has few players rich enough for the very top); at 10 BB about 15% lower; third bullet about 85% of the second. Implied entries ÷ unique players with a real-length late registration: about 1.34 (26% re-entries) at $1,500 with one re-entry, about 1.44 with two, about 1.43 (30%) in a high roller: inside the real range. Played out (`npm run reentry-sim -- 300 --buyin=D`, 1-hour late registration, so few busts): 68% of busts before the close re-enter at $1,500, 83% at $25,000 (these include second entries, who can't come back with one re-entry allowed); re-entries are about 13% of entries, low only because the late registration is short | `src/bots/skilledBot.ts`, `src/players/field.ts`, `src/cli/reEntryOdds.ts`, `src/cli/reEntrySim.ts` |
| 14k Table max (November 21, 2026) | Done: `seatsPerTable` (2 to 10) is now an address option, `?max=6` (six-max), `?max=8` (high rollers), `?max=10`, `?max=2` (heads-up). The table screen lays out any of these (seats evenly round the table, a shorter table for fewer seats). Found and fixed on the way: hand-for-hand could wait forever on a heads-up table left with one player; hand-for-hand rounds now count only tables that can deal. Each size plays a 60-player event out to a winner in the tests. Not built: heads-up events as brackets (WSOP heads-up events are played as matches) | `src/game/tournament.ts`, `src/ui/tableGeometry.ts`, `src/ui/App.tsx` |
| 14l Days that end at a player count (November 21, 2026) | Done: `days` in the event options lists how each day before the last ends: `{ levels }`, `{ playersLeft }` or both (whichever first); `dayLevels` stays as a levels-only shorthand. `parseDays("10,10,F5,Winner")` reads McCade's event-sheet format (commas, `/` or `;`; `F5` = down to 5 left; `5\|F9` = whichever first; `Winner` last; days = entries). A players-left day stops dealing once the field is down to the target (hands under way finish, so it can end a player or two under). Levels are counted from the level the day started in (a day that resumes mid-level counts that level as its first; `dayStartMs` in the tournament). WSOP rule, checked with McCade: a day that ends on one table (for example F5 at the final table) carries on next day at the same table, same seats, same button; ending on several tables, everyone is redrawn, and if they now fit on one table that's the final table. The bag popup says which. `?days=2,F5` in the address (Winner added if missing). Event sheet guide in `data/events/README.md` follows McCade's columns | `src/game/tournament.ts`, `src/ui/App.tsx`, `data/events/` |
| 21a Event library, first event (November 21, 2026) | Started: McCade's sheets `data/events/events.csv` (one row per event: event, name, game, buy_in, table_max, starting_stack, prizes, expected_entries (re-entries included), places_paid, rebuys, days, late_reg_close_level, flights, day_start) and `data/events/structures.csv` (event, level, minutes, small_blind, big_blind, ante) load through `src/events/library.ts` (`readLibrary` lists every problem instead of guessing; `eventOptions` makes tournament options). Levels can now each have their own length (`BlindLevel.ms`; `levelStartMs` / `levelIndexAt` in `session.ts`). Payouts follow the real event: prize share = prizes ÷ (entries × buy-in) (event #2: $4,600 of $5,000), places paid share = places_paid ÷ entries. Late registration is open through the listed level and closes when it ends (McCade, November 21, 2026; it first closed at the start, an hour early), and may run on into Day 2 (the old "close by the end of Day 1" check is gone; WSOP rule: registered or in line by the close, whatever the day). The field starts with 55% of the unique players (entries × (1 − expected re-entry share), about 39% for event #2), the rest registering late. Play it: `?event=2` (event name in the header, money in dollars, Structure shows each level's length). `npm run event-sim -- 2 [runs]` plays it bot-only and compares with the real event. After the deep-stack fixes (step 11b) and retuning (re-entries are about 35% of entries in this event, registration running into Day 2; the field starts with entries × (1 − that) unique players), four runs of event #2 gave 529 to 612 entries (real 570), 80 to 92 paid (real 86), prize pool $2.43M to $2.82M (real $2.62M), finishing in levels 28 to 33 (real 32). Payouts now follow real WSOP prize lists (step 16b): min cash $10,000, 1st $514,022 for 595 entries (real $502,985 for 570). Also: in 8-handed layout the bottom-left plate overlaps the level clock | `src/events/`, `src/cli/eventSim.ts`, `src/game/session.ts`, `src/ui/App.tsx`, `src/ui/Structure.tsx` |
| 11b Realistic deep-stack play (November 21, 2026) | Done, at McCade's request ("nobody is that aggressive at the WSOP"). Measured first (`npm run bust-sim -- 2`: Day 1 of event #2 bot-only; how busts happen, where chips are lost, field style against live norms). Found: 75% of the field gone by the end of Day 1 (live: about 55 to 65%), 42.6% to showdown (live 25 to 30%), and nearly half of all chips lost at showdown with one or two pair. Fixes in `skilledBot.ts`: (1) the overshove bug: pot odds counted chips a player could never win (a 171 BB shove into a 40 BB stack), so bots called deep all-ins with 5-2 and 7-3; now only the winnable pot counts, preflop and after (`botInput.ts`, and the hand log's pot odds the same way); (2) players who have already called an all-in count as strong hands too; (3) re-raise wars: a 4-bet now needs about QQ+ / AK (`FOUR_BET_AT` 0.975) and a 5-bet about KK+ / AKs (`FIVE_BET_AT` 0.988); (4) barrels: each extra street a player bets makes their range stronger and less bluffy (`BARREL_MADE`, `BARREL_BLUFF`); (5) big pots need big hands: calls, raises and thin value bets ask for more equity as the pot grows past 25 BB, most at about 200 (`BIG_POT` 0.45; calling stations feel it least). Result: 38% left at the end of Day 1 (was 25%), showdown 31.7% (was 42.6%), won at showdown 50.4%, deep preflop busts 3.8% of busts (was 16%, now mostly real coolers: KK, AK, JJ). Sit-and-gos still fine: median 116 hands, first bust about hand 17 (was 10), players rated 80+ win 19.4% (chance 11%). Still below live norms: PFR 12.5% (live 14 to 18) and 3-bet 3.3% (live 5 to 8), left as they are since live WSOP fields are passive | `src/bots/skilledBot.ts`, `src/bots/botInput.ts`, `src/engine/handLog.ts`, `src/cli/bustSim.ts` |
| 16b WSOP payouts (November 21, 2026) | Done: fields of 30 or more pay the WSOP's way (`src/game/payouts.ts`), fitted to real prize lists (Card Player results: 2025 $5,000 8-max with 693 and 735 entries, 2025 $2,500 with 1,493; 2026 $5,000 8-max, McCade's event #2, with 570). 15% paid (or the event's own places paid); min cash twice the buy-in; places 1 to 9 one by one, each step keeping a little more (2nd about two thirds of 1st, `TOP_RATIOS`); then bands by table size (8-handed: 10-11, 12-15, then eights; 9-handed: 10-11, 12-13, 14-17, then nines; three tables at a time from about 11 tables down), each about 0.785 of the band above, creeping up 0.0115 a band; once a band would pay under the min cash, it and everything below get the min cash; 1st is whatever makes the total the pool. Fit: top 9 and bands to 39th within 1 to 3% for the 8-max events, event #2's 1st within 1.1%; weaker spots: the last band or two above the min cash run 3 to 8% low (real lists ease into the min cash), and in the 1,493-entry 9-handed event 1st is 6% high (bigger fields are flatter at the top; one event to fit). Small test events (under 30 entries) keep the old fifth-paid formula. Tests compare with the real lists | `src/game/payouts.ts`, `src/game/tournament.ts` |
| 11c Skill at deep stacks (November 21, 2026; fixed the same day) | Findings. Event results (who cashes, final tables) are too noisy to judge skill: bad players do get lucky, especially in big fields. Day 1 chip results are noisy too at 250 BB. So `npm run band-matches -- [tables] [hands] [buyIn] [stackBb]` measures it cleanly: 8-handed tables drawn from the $5,000 field at 250 BB (big blind ante, stacks reset each hand), each deal replayed 8 times with the players rotated round the seats (duplicate poker, card luck cancels); bb/100 by overall band with 95% ranges, and each skill's correlation with win rate. Result (100 tables, 80,000 hands): under 40 −20 ± 12 bb/100, 40-54 −7 ± 8, 55-69 +8 ± 5, 70+ +3 ± 5; correlation of overall with win rate only about 0.1. Weak players lose clearly, but above about 55 being better barely pays. Every skill points the right way (Accuracy, Position, Aggression help; Fold to bets and Tilt hurt). Tried and reverted: less bluffing and stabbing, an average player folding less (Fold to bets centre 75 to 62), a looser and less foldy good-play target, a stronger Accuracy pull (0.5 to 0.75). None improved the deep edge, and they flattened sit-and-gos (80+ players' wins fell from 19.4% to 9.7%). Likely cause: the good-play targets (`GOOD_PLAY`) and the overall formula (`overallOf`, which scores style skills by closeness to 50) were tuned for 100 BB sit-and-gos, not deep play. Fix: `npm run deep-peaks -- [tables] [hands] [skills]` sweeps each style skill at 250 BB: 8-handed, four seats from the $5,000 field and four copies of one strong pool player (overall 65 to 85) differing only in that skill, each result plotted against the value the bot actually plays. 120 tables × 2,000 hands per skill. Clear signals: Hands played best in the middle (the loosest quarter −12.5 bb/100), Fold to bets low (+6.0 falling to −3.5), Showdown high (−3.6 rising to +9.4), Aggression and Bluff high (top quarters +5.9, +5.1), smaller bets and more flatting (Bet sizing and Raise vs call low quarters +4.1, +7.1); Re-raise, Fold to re-raise, Steal, Blind defense, C-bet and Check-raise flat within noise. `GOOD_PLAY_DEEP` (Hands played 40, Raise vs call 55, Fold to bets 30, Aggression 85, Bluff 50, Showdown 65, Bet sizing 30; the rest as `GOOD_PLAY`) is the target at 180 BB and deeper; from 60 to 180 BB it blends from `GOOD_PLAY` (`depthWeight`, from the effective stack at the start of the hand). Result: band-matches under 40 −19.0, 40-54 −4.5, 55-69 +1.5, 70+ +7.7 bb/100 (now in order). Sit-and-gos unchanged within noise (80+ win 17.2%, 35 and under 9.0%, median 116 hands). Event #2: 520 to 589 entries, those who cash average about 2 overall above the field (was about 1), WTSD 30.8%, fold to bets 46.6%, W$SD 50%; finishes in levels 28 to 30 (real 32, slightly early). Still: Overall's formula only roughly tracks what wins (rank correlation with deep win rate about 0.12); basing it on measured win rate is a later idea | `src/cli/bandMatches.ts`, `src/cli/bustSim.ts` |
| 11d Event #2 day by day (November 21, 2026) | Real 2026 event #2 (PokerNews): Day 1 ended with 142 of 415 entries (34%; registration still open), Day 2 with 24, Day 3 with 5; ended in level 32. `npm run event-sim -- 2` now reports each day against it, hands an hour by table size, and the last 30 busts. Ours: Day 1 147 to 187 of 417 to 452 entries (35 to 41%), a close match; Day 2 ends with 12 to 20 (real 24); Day 3 reaches 5 around levels 24 to 26 (real about 29 to 30); finish in levels 27 to 33, average about 29.5 (real 32). Hands an hour: 8 players 25 (live about 30), 5 players 39, heads-up 56. Late busts are mostly 10 to 20 BB preflop shoves called by sensible hands (A8, AT, 77, 99, AA): realistic hand by hand, the late game just moves faster than this one real event. Tried and reverted: money pressure that builds again from the bubble to the final table (players blinded down and shoved sooner; Day 2 ended with 12 to 17). One real event is one sample: day-by-day counts for a few more events would show whether this is a real gap. Overall's formula (style skills scored by closeness to 50) only loosely tracks deep win rate, but the bands win in order; redefining it changes every player's rating and the field draws calibrated on it, so it waits for McCade | `src/cli/eventSim.ts` |
| 11e Overall by real strength; dealing pace (November 23, 2026) | Overall is re-ranked when the pool loads (`rerankOverall` in `pool.ts`): players are sorted by `strengthScore` (thinking skills by how high, Tilt by how low, style skills by how close the value they play sits to what wins, midway between `GOOD_PLAY` and `GOOD_PLAY_DEEP`) and handed the stored overalls in that order, so the spread of ratings (and every field draw and calibration on it) is unchanged. Ratings moved a median 4 points (90% within 8, at most 17). Sit-and-gos (600 games) now earn in order of overall: 80+ +0.19 units a game (16.4% wins), 65-79 +0.07 (was −0.06), 35 and under −0.22. Pace: hand overhead 55 s + 0.5 s a player (was 35 s + 1 s), thinking `PACE` 1.8 (was 2.4): hands an hour 8-handed 26, 5-handed 33 (was 39), heads-up 47 (was 56); event #2 finishes in levels 28 to 32, average about 30 (real 32) | `src/players/pool.ts`, `src/players/createPlayer.ts`, `src/bots/thinkTime.ts` |
| 22a Front end: title, players, events (November 23, 2026) | Done, at McCade's request: the game opens on a title screen (gold-foil McCade logo on a spotlit felt stage, cards and chips drifting; Play, or Enter). Choose your player (saved players as their name plates; delete with ×) or create one: first and last name, gender (Male/Female), nationality (75 countries with flags), primary and secondary plate colours (ten ready-made pairs plus colour pickers), with a live preview of the plate at the table. Then choose your event (cards with buy-in, table size, stack, days, re-entries and last year's entries, prize pool and places paid; only event #2 for now; games not built yet show "Coming soon"). Taking a seat starts the event as that player: your name, flag and plate colours (primary fill, secondary trim, dark text on light colours) at the table and everywhere else. A Menu button at the table goes back (after a confirm; the event is lost). Profiles are kept in this browser (localStorage). Test options in the address (?event=, ?field=, ?autopilot, ?seed= and the rest) skip the menu. Not built: save and resume, settings screen, more events | `src/ui/Menu.tsx`, `src/ui/profiles.ts`, `src/ui/App.tsx`, `src/ui/styles.css` |
| 22b Choosing when you enter (November 24–25, 2026) | Done, at McCade's request. After picking an event, "When do you register?" asks for a level (1 through the late-registration level) and then how far into it (Start, 5…55 min, a slider, or Last call). `heroEntryMs` in the event options leaves you out of the starting field and books your arrival like a late entrant (`heroEntersLate`). The `wait` job in `offscreen.ts` plays the event on, a minute at a time, until you're seated; the lobby (`Lobby` in `App.tsx`) shows a progress bar (`WaitBar`: share of the clock to your seat time, level, entries, players left, hands). Busting while registration is open, "You're Out" offers Re-enter now, Re-enter later (start of any later level or last call: `reEnter(t, person, atMs)`, the same wait and bar) or No thanks. Fixes the same day: your time bank was NaN when bots' re-entries took ids past yours (empty bank slots now start full), and news from before you sat down (Day 1 bagging) is no longer announced. Tests: `lateEntry.test.ts`. | `src/ui/Menu.tsx` (`EntryPicker`), `App.tsx` (`Lobby`, `WaitBar`), `src/game/offscreen.ts`, `tournament.ts` |
| 22c Starting bankroll (November 26, 2026) | Done: creating a player now chooses a starting bankroll: $10K Grinder, $25K Regular, $50K Pro (default), $100K Baller, $250K High roller (`BANKROLLS`). Saved on the profile (`bankroll`; older profiles count as $50K via `bankrollOf`) and shown in the player list. Nothing spends it yet: it is for career mode. | `src/ui/profiles.ts`, `Menu.tsx` |
| 18 Save and resume (November 26, 2026) | Done: at the end of every hand you play, the whole event is saved in this browser: the tournament (tables, players, arrivals still to come, clocks, events, bust hands), time banks, both stat trackers, the hand feed, who you've met and whether you turned down a re-entry. The title screen then offers **Continue** (player, event, day, level and players left), and the Menu button no longer loses the event. Starting a new event replaces the save; it is cleared once your event is over. JSON can't hold Infinity (unlimited re-entries), Maps, Sets or typed arrays, so `encode` tags them and `decode` restores them. Saves are gzipped (a big field keeps every bust hand: several MB of JSON, more than browser storage allows; gzip shrinks it about tenfold). Test: 90 minutes of event #2 played, saved, reloaded: identical, and both copies play the next 30 minutes to the same tournament. Test links (`?event=` and the like) don't save | `src/game/save.ts`, `App.tsx`, `Menu.tsx` |
| 27 Career state (November 26, 2026) | Done: each profile keeps a career (`Profile.career`, started from its starting bankroll the first time it's used): bankroll now, the event in progress (paid, not over), every event result (event, date, bullets fired, cost, place, field, prize, final table, bracelet, bankroll after), lifetime stats (your hands added up event by event), restarts. `summarize` gives events, cashes, winnings, money spent, profit, ROI (profit ÷ buy-ins), biggest score, final tables, bracelets; `bankrollHistory` the bankroll after each event. Final table = finishing within the table max | `src/career/career.ts`, `src/ui/profiles.ts` |
| 28 Money flows (November 26, 2026) | Done: registering pays the buy-in from your bankroll; each re-entry (now or booked for later) pays again, and is refused with the reason if you can't cover it. When your event is over (your place final: the rest is played out first, so a Day 1 bust gets its real place once late registration has closed) the prize goes in and the result is recorded once. Unaffordable events are greyed out with the reason ("Needs $5,000; your bankroll is $4,000"). Bankroll shown on the event screen, the table header, the re-entry card ("re-entering leaves $15,000") and the finish screen ("+$41,200 → bankroll $66,200"; "No prize → bankroll $20,000"). Starting a different event while you hold a seat gives that seat up (buy-in not refunded, recorded as "Left unfinished") after a warning. In career mode the finish screen's button is "Back to the schedule". Leaving with Menu keeps your seat: the event is saved as it stands (mid-hand too) and the schedule offers "In progress: continue →" | `App.tsx`, `FinishScreen.tsx`, `Menu.tsx` |
| 29 Series calendar (November 26, 2026) | Done: the event screen is now the schedule. The series runs on McCade's sheet dates (`day_start`, "26-May") in the current season's year (2026 first). Today's events can be entered; "Coming up" lists later days (dated, with "Coming soon" for games the engine can't play yet and "Can't afford" where it applies); "Played this series" lists your finishes and missed events; events with no date or details in the sheet are listed as coming soon. "Next day →" moves to the next day with an event; after the last one, "Series over: on to 2027 →" starts the next summer (same events, new dates, played list cleared; your career carries on). You can't move on while you hold a seat. Only event #2 has a date so far | `src/career/career.ts` (`buildSchedule`, `seriesDate`, `advanceDay`), `src/ui/Career.tsx` (`Schedule`) |
| 30 Career screen (November 26, 2026) | Done ("Career →" on the schedule): tiles for bankroll, profit, ROI, events (and entries), cashes (and cash rate), winnings, biggest score, final tables, bracelets; a bankroll graph (after each event, dashed line at the starting bankroll, dots green above it, red below); a bracelet case (a gold bracelet per event won, year and event number on the face); the results table (date, event, finish, paid with entries, won, bankroll after); lifetime stats: the 15 stats from See Stats over every hand you were dealt, added up event by event | `src/ui/Career.tsx` (`CareerScreen`) |
| 31 Busto (November 26, 2026) | Done: when no event is in progress and the bankroll is below the cheapest playable event's buy-in, the schedule becomes "Busto": what's left, what the cheapest event costs, the career in one line, and "Start a new career with $50,000" (the profile's starting bankroll; results and stats cleared, restarts counted) or "Look back at this career" | `career.ts` (`isBusto`), `Career.tsx` (`GameOver`) |
| 32 Analytics (November 26, 2026) | Done: the Career page is now an analytics page with three scopes: the whole career, one series (2026, 2027 …) or one event (from the menu, or click a results row). Money: bankroll, profit, ROI (shown as profit ÷ paid), events and entries, cashes "3 of 4", winnings, buy-ins paid, biggest score, final tables "2 of 4", bracelets; an event shows finish of field, prize, paid (entries × buy-in), profit, bankroll after. How you played: hands dealt, played (VPIP), won, saw the flop, showdowns, showdowns won, result in big blinds and BB per 100 hands, then all 15 stats each with "taken of chances" (FTS now shown the right way round). Starting hands: a 13 × 13 grid of the 169 hands (A top left, pairs on the diagonal, suited above, offsuit below) coloured by BB won, BB per hand, played %, won % or times dealt; click a hand for dealt (against the number expected: pairs 6, suited 4, offsuit 12 of 1,326), played, raised, won, showdowns won and result, each with its count. Each event result now keeps its own stats and grid (`EventResult.stats`, `.grid`; the save keeps the grid so far); results from before this have none. Net per hand is in that hand's big blinds so early and late levels compare | `src/career/analytics.ts`, `src/ui/Career.tsx` |
| 33 Situations and event review (November 26, 2026) | Done, at McCade's request. Every hand you're dealt now leaves a small record (`HandRow`: hand label, clock, level, day, entry, players dealt in, your position, starting hand and cards, big blind, your stack before and after, players left, average stack and your ICM value once the hand was over, played/raised, showdown and the hand you made, the pot, and who beat you). Records are kept with the save while you play, then stored per event apart from the profile, gzipped (about 30 bytes a hand instead of 400), and deleted with the player or a restarted career. **Situations** (career, series or event): filter by players at the table (2 to 10), position (54 table-size-and-position pairs from 2- to 10-handed; the list follows the table size), starting hands (groups: pairs, suited, offsuit, two broadway, any ace, suited connectors, premium; or typed, "AKs, QQ"; or "Show only AKs" from the grid), stack depth (a two-thumb slider in big blinds) and "only hands I played"; the counts, rates (each with "x of y"), result in BB, BB per 100 and the 13 × 13 grid all show only matching hands. **Tournament review** (one event): highlights (best hand made at showdown; worst beat = the strongest hand you lost a showdown with, and who beat you; biggest pot won and lost in BB; biggest stack against the average), then line charts by hand with a hover crosshair: your stack against the average stack, your stack in big blinds, players left, and your ICM value in dollars (projected prizes while registration is open; about 0.1 s per hand even with 600 left). Events played before this have totals only (no filters or review) | `src/career/handRows.ts`, `src/career/handStore.ts`, `src/ui/Situations.tsx`, `Career.tsx`, `App.tsx` |
| 33b Hand histories and better filters (November 26, 2026) | Done, at McCade's request. Each hand record now carries the full hand log, so clicking a square in the 13 × 13 grid lists your hands of that kind (hand, cards, position and table size, stack in BB, result) and any of them opens the full hand history; the review's highlights open theirs too. Positions are chips you can toggle (any combination; the counts show how many hands you played from each). Starting hands: the groups as buttons, typing, or "Pick on a grid": a 13 × 13 picker where you click hands or press and drag across them. Hand histories open over the whole page (inside the blurred menu panel a popup was trapped in the panel) | `Situations.tsx`, `Career.tsx`, `handRows.ts` |
| 34 Entries as their own results (November 26, 2026) | Done, at McCade's request: each entry in an event is now its own result (its place, its prize, its buy-in, its own stats, hands and starting-hand grid), shown as "entry 1 of 2" in the schedule, the results table and the event menu. An event still counts once in Events; cashes and final tables count per entry ("Cashes 1 of 3"). Your per-entry stats come from a third tracker keyed by entry (saved with the event). Older results that lumped entries together stay as they were | `career.ts` (`finishEvent` with `perEntry`, `eventKey`), `App.tsx`, `Career.tsx` |
| 35 Notes on opponents (November 26, 2026) | Done, at McCade's request: click any opponent (now always possible, whatever See Skill and See Stats say) and their card has a notes box, saved as you type. Notes are kept per player of yours and per opponent (the pool is the same every event, so they're there next time you meet). A ✎ on the name plate marks opponents you have notes on. Deleting a player deletes their notes | `src/ui/notes.ts`, `PlayerCard.tsx`, `App.tsx` |
| 36 Scouting report (November 26, 2026) | Done, at McCade's request: on the analytics page (career, series or event), the 22 skills and Overall the bots carry, estimated for you, each with an 80% range; an Overall level (Rookie under 40, Grinder 40, Regular 55, Pro 65, All-Star 75, Legend 85, Hall of Famer 92+) and an animal for your style (nearest of the seven bot styles: tight-aggressive is a Shark at Overall 65+, else a Wolf; loose-aggressive Lion; nit Turtle; weak-tight Mouse; calling station Fish; loose-passive Panda; maniac Bull). How: 14 skills show in a stat (the 13 style skills, and Position awareness through the late-versus-early VPIP gap). `npx tsx src/cli/calibrateSkills.ts 120 1500 > src/career/skillCalibration.ts` plays bots with random skills 8-handed at 100 BB and records the typical stat at each skill level (as played); your stat is read back through that curve. The uncertainty comes from your counts: 400 plausible true rates are drawn (Beta on taken and chances), each read back to skills, and the middle 80% is the range. The 8 skills no stat shows (Accuracy, Adaptability, ICM awareness, Tilt, Bubble tightness, Shove point, Buy-in vs bankroll, Rebuy) are drawn from real pool players in each draw, so they're shown as unknown and widen the Overall's range honestly. Overall is placed exactly as the bots': your strength score among the pool, given the Overall at that rank. Test: bots' style skills are read back from 3,000 hands, the truth inside the range (with a little slack) for most | `src/career/scouting.ts`, `src/career/skillCalibration.ts`, `src/cli/calibrateSkills.ts`, `src/ui/Scouting.tsx` |
| 22d BB Mode toned down (November 26, 2026) | At McCade's request: BB Mode now converts only live table amounts (stacks, bets, pots, the action log, bet entry, a hand's history in its own big blinds). Blinds and antes (top bar, clock panel), the structure sheet, the leaderboard, the finish screen (biggest pot, biggest stack) and the re-entry stack are shown in chips: a level in big blinds always reads "0.5 / 1", and amounts spanning many levels in today's big blind were misleading | `App.tsx` (`plain`) |
| 19 Tournament screen | Partly done for one table: big level clock, top bar, Structure (payouts + all levels), Leaderboard (ICM values, eliminated players), finish screen, instant play-out after you bust or time out. Missing: event name, multi-table status, alerts | `src/ui/App.tsx`, `Structure.tsx`, `Leaderboard.tsx`, `FinishScreen.tsx` |
| 20 Hover stats and hand history | Partly done: See Stats (15 live stats with formal definitions), See Skill, hand viewer from the feed, saved hand log, turn times in the feed. Not yet: stats limited to what you have actually seen | `src/ui/PlayerCard.tsx`, `src/ui/HandViewer.tsx` |
| 26 Animation and sound | Started early: dealing, burns, board flips, bets, sweeps, pot pushes, folds, showdown highlight; synthesised sounds with a `?sounds` test panel. Tuning the feel and difficulty is still the final step | `src/ui/sound.ts`, `src/ui/styles.css` |

### Step 11 tuning notes (measured November 2026)

Tools:
- `npm run skill-matches -- [hands] [block] [hu|six] [skills]`: for each skill, a 99 bot against a 1 bot, all other skills 50. Paired blocks replay the same cards with seats swapped, so luck mostly cancels. Six-handed mode seats the pair opposite each other among four all-50 bots and scores half the gap between them.
- `npm run skill-peaks -- [tables] [hands] [skills]`: six-handed tables where one skill varies (one bot per sixth of 1–99) and the rest are 50; a curve fit gives where the skill is best.
- Measure before tuning. Guess-and-test loops on position wasted time; the seat-value table (identical bots, bb/100 by seat) found the real answer fastest.

Results:
- Accuracy was worth nothing at first (−2 bb/100 over 100k hands). Reworked: Accuracy now pulls style skills up to 50% toward `GOOD_PLAY`, narrows opponent ranges by their actions, and cuts misreads and blunders. 99 beats 1 by +75 bb/100 heads-up and +102 six-handed. It is the main strength dial; opponent quality should mostly run through it.
- Adaptability +16 heads-up. Tilt 99 loses about 45 bb/100 six-handed.
- Peaks: only Shove point (best ~66–83), Raise vs call (~34–50) and Hands played (~17–34) peak in the middle. Most style skills are best at one end.
- Why: an all-50 bot is passive and calls too much ("50 isn't balanced"), so the field rewards extremes such as folding to bets and rarely bluffing. McCade chose to leave this as is for now. If the bots feel too easy, recentring the 50 baseline toward good play is the first fix to try.
- Position awareness works mechanically (opens ~10% UTG, ~23% CO, ~32% BTN, ~70% SB; 15% of hands early vs 33% late) but is worth only +5.6 ± 7.9 bb/100 over 300k six-handed hands. Identical bots: BTN +115, BB −180 bb/100 by seat. McCade considers position a huge edge for good players; the likely reason it isn't here yet is that the passive field doesn't punish position mistakes. Revisit after any recentring.
- All 149 tests pass. Raw run outputs were in a temp folder and are not kept.

Recentring (done November 20, 2026, at McCade's request): `CENTRE` in `skilledBot.ts` sets where a skill of 50 sits on the bot's internal scale (1 and 99 stay at the ends). For example, Hands played 25, Fold to bets 75, Aggression 68, Bluff 20, Showdown 32, Shove point 70. Two rounds of peak sweeps (60 tables × 2000 hands each):
- Spreads shrank from about ±50 bb/100 to about ±20, so extreme settings no longer exploit the field much.
- Now peak in the middle: Hands played (~28), Fold to bets (~76), Bluff (~18), Steal, Blind defense, Shove point, ICM awareness, Position awareness (~32, noisy).
- Still mildly best at an end: Aggression (high), Showdown and C-bet (low). The differences are within about 15 bb/100 and mostly inside the noise.
- Accuracy is still clearly best at the top (−27 to +29 bb/100), as intended.
- Position awareness still doesn't pay reliably. Next idea if it matters: make out-of-position play cost more (worse equity realization) rather than tuning opening ranges.
- Test changes: the position-gap stat is now relative to how many hands a player plays; the skill-correlation test uses 2500 hands per table; the bubble test uses looser bots so the effect is visible.

### Sit-and-go length (November 20, 2026)

`npm run sng-sim -- [games] [handsPerLevel] [random|one-strong|mixed]` plays bot-only nine-handed sit-and-gos with pool players and reports length, bust timing and wins by overall.
- Before: games lasted a median of 67 hands, and the first player busted around hand 5 with 100 big blinds. Causes: random blunders that called any all-in; preflop misreads as big as postflop ones; calls that ignored the raise size; re-raising half of all continuing hands; pot-sized bets on every street; and one-pair hands calling off whole stacks.
- Fixes in `skilledBot.ts`: blunders are now small (a cheap call or a small bet only); preflop misreads are a third of their postflop size; calling a raise needs a much better hand as the price rises (looser players stretch further); re-raises come from the top of the continuing range; bets run from a third of the pot to a full pot; and calls that risk much of the stack need more equity.
- Levels are now 15 hands (McCade's call). Result over 1,000 games: median 115 hands (10% 80, 90% 153), first bust around hand 9–11, 1.8 players out by hand 20, 3.6 by hand 40.
- Skill in sit-and-gos is still modest: 80+ players win 15.6% (chance is 11.1%), 35-and-under players 8.7%. Strong players crush weak ones in deep cash play, but the short-stacked late game evens things out.
- Stats: `StatTracker` in `skillStats.ts` tracks VPIP, PFR, RFI, 3-bet, fold to 3-bet, ATS, fold to steal, c-bet, fold to bet, aggression, WTSD and W$SD per player during real play (keyed by player id); `sng-sim` prints them by style, and See Stats shows them in the game.
- Second round of tuning: bots read a bet as a made hand even at low Accuracy, need more than pot odds on the flop and turn (more bets to come; draws exempt), stab at pots checked to them, and passive players sometimes limp in steal spots. Fold to bet rose from 26% to 35% and WTSD fell from 68% to 54% (sit-and-go WTSD counts preflop all-ins, so it runs above cash-game norms).
- After both rounds (1,000 games): median 121 hands; the first bust at hand 11–12 on average; chips in play at the end average 60 big blinds (median 45); 14% of games still end above 100 big blinds.
- Open: skill shows only weakly in sit-and-go results. Players rated 80+ win 10.8% and those rated 65–79 win 15.8%, against 11.1% by chance; players at 35 and under win 8.7%. The first bust is also still a little early.

### ICM (November 20, 2026)

- On the bubble (4 left, 3 paid, a 300-chip stack about to bust), facing a big stack's shove with 20 big blinds: a bot with ICM awareness 95 calls 2.3% of the time, 50 calls 3.2%, 5 calls 4.3% (the same as when told it's winner-take-all).
- Both figures were too tight, so big preflop calls were reworked (`bigPreflopCall` in `skilledBot.ts`): facing an all-in, or a raise that commits a third of the stack, a bot estimates the raiser's range from how deep they were (about half their hands at 8 big blinds, a quarter at 18, 3.5% at 50+; tighter for a re-raise; wider for a loose read), works out its equity against that range, and calls if it beats the price plus the ICM extra. Low Accuracy overestimates the range (up to three times). Results: chips only, bots call an 8 BB shove with 21% of hands and a 40 BB shove with 10%; on the bubble above, ICM awareness 95 calls 4.3%, 50 calls 9.8%, 5 calls 19.4%, winner-take-all 21%.
- Effect on sit-and-gos (1,000 games): median 111 hands (was 124), first bust about hand 10, median 56 BB in play at the end, but 23% of games now end above 100 BB (was 10%): short stacks who shove now get called as they should. ICM awareness 67-99 earns +0.10 units a game, 0-33 earns -0.17.
- 1,000 games with the payouts told vs 1,000 without (units won per game, buy-in 1): ICM awareness 67-99 earns +0.097 with ICM (+0.064 without), 0-33 earns -0.159 (-0.145). The gap widens with ICM, but the effect is small next to the noise. Players rated 80+ earned +0.31 units a game with ICM on.

### Running it

Run the game with `npm run dev` and open http://localhost:5173. Address options (combine with `&`):

- `?seed=42`: replay a game (same cards, same opponents).
- `?event=1000`: the big event (`BIG_EVENT`, about 1,000 entries). Default is `LATE_REG_EVENT` (8 start, about 18 by the end).
- `?field=10` to `18`: a fixed field, no late registration (quick way to reach the final table).
- `?autopilot`: you are played for automatically (for testing). Note: it plays with sound on, so close the tab after testing.
- `?bank=1`: a 1-second time bank (tests timing out / sitting out).
- `?days=2,2`: the days as in the event sheet (`2,2` = two 2-level days then play to a winner; `2,F5,Winner` ends Day 2 at 5 left; `3|F9` = whichever first).
- `?flights=3&flight=B`: Day 1 in three starting flights, you in 1B.
- `?max=6`: the table max (2 to 10 seats a table; default 9).
- `?table=green`: the table colour (blue, green, red, purple, yellow, white, black); final tables are always gold.
- `?event=2`: event #2 from the library (`data/events`); `?event=1000` is still the big test event.
- `?quality=very-soft`, `soft`, `tough` or `very-tough`: opponent quality (default standard).

Tests: `npm test` (263 tests, about 30 s; vitest). Type check: `npx tsc --noEmit -p .`. Tools: `npm run sng-sim`, `npm run mtt-sim`, `npm run big-sim -- 10000` (times a fixed big field), `npm run reentry-sim` (re-entry rates and gambling, `--buyin=D`), `npm run reentry-odds` (the re-entry model by buy-in), `npm run event-sim -- N` (a library event bot-only against the real numbers), `npm run bust-sim -- N` (how and where players bust, the field's style, results by overall band), `npm run band-matches` (skill at deep stacks, duplicate poker), `npm run deep-peaks` (best value of each style skill at 250 BB), `npm run skill-matches`, `npm run skill-peaks`, `npm run make-players` (rebuilds the 50,000-player pool; changes every player).

Work is committed on the `build` branch (`main` has no commits yet); steps 22b and 22c were not yet committed as of November 26, 2026. The git user is McCade Pearson; commit only when McCade asks, ending commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Where things are (for a fresh chat)

- `src/engine/`: cards, betting, pots, hand evaluation, ICM (`icm.ts`: exact up to 12 players, sampled and smoothed above), hand logs.
- `src/game/tournament.ts`: the multi-table engine. State is immutable; caches are WeakMaps keyed on state arrays. Presets: `EIGHTEEN_PLAYER`, `LATE_REG_EVENT`, `BIG_EVENT`. Off-screen tables play whole hands at a time (`playHandAt`).
- `src/game/offscreen.ts`, `tourWorker.ts`, `tourRunner.ts`: the tables you aren't watching run in a web worker (catch-up between your hands; play-out after you bust).
- `src/game/session.ts`: the single-table view the game screen draws (`tableView` turns the tournament into one).
- `src/bots/`: bot decisions (`skilledBot.ts`), think time, stats tracking.
- `src/career/career.ts`: career money, results, summary, the series calendar (pure, tested). `src/ui/Career.tsx`: schedule, career screen, busto. `src/game/save.ts`: save and resume.
- `src/ui/App.tsx`: the game screen (large). `Leaderboard.tsx`, `Structure.tsx`, `FinishScreen.tsx`: the popups.

### Working with McCade

- McCade will supply real WSOP blind structures: don't tune blind levels.
- Re-entry: built November 21, 2026, at McCade's request (step 14g).
- Keep explanations in plain language; McCade checks the maths and will push back on hand-waving.

## Known gaps

- **Blind structures:** don't tune the current sit-and-go levels further. Once multi-table tournaments are built, McCade will supply real WSOP structures to use instead.

- Dead button: built for multi-table play. Dealing in follows the TDA rule the WSOP uses: a player who has just sat down (moved, a new entry or a re-entry) is dealt in from any seat except between the small blind and the button, where they wait one hand (unless that would leave only two players dealt in). The single-table sit-and-go (`session.ts`) still redraws seats after each bust.
- A dead small blind can make the hand log's position labels off by one for that hand (positions are named from the button).
- Short big blind with a big blind ante: the blind is posted first, then whatever is left goes to the ante. This is the TDA rule and the WSOP's practice; the engine's default (`anteFirst` false) already did this.

- Where the 100 events' structure data comes from, and which year's schedule.
- Big fields: a 1,000-player event is playable (`?event=1000`) and was checked in the browser through its first hands and timed in Node at full size (catch-up between hands 0.1–0.3 s). Not yet played start to finish in the browser. Still rough: the leaderboard's tables grid lists every table (about 110 at the peak). The "out on" hands and the history rebuild were fixed in step 14e.
- Next steps (November 26, 2026): career mode is built (steps 18 and 27 to 31). It needs more events in the sheet (dates, buy-ins, structures) to make a real series; only event #2 is dated, so today a "series" is one event a summer. Possible next: several events on one day (the WSOP runs them side by side), multi-day events overlapping later days, a cap on how far back a bust can be continued.
- Career mode known limits: the series day doesn't move by itself (you press "Next day"); a seat left with no save to return to (for example a new event started on the same browser by another player) is closed as "Left unfinished"; lifetime stats count only hands you were dealt; a resumed hand that was saved mid-hand starts its stat flags over (it may miss one or two of that hand's stat chances).
- Blind levels run out at big fields: the last level repeats until the end (a 3,000-player event runs about 86 hours). WSOP structures from McCade will fix this.
- Special formats each change how a tournament runs, not only its numbers.
- "WSOP" is a trademark: fine for a personal project, matters if this goes public.
