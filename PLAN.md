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
| Community | Omaha | PL, Limit | High |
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

Checked against the WSOP Dealer's Choice list (PokerListings and CardPlayer, December 6, 2026): its 20 games are all here (NL, PL and Limit Hold'em; PLO, PLO8, Limit Omaha and Omaha Hi-Lo; Big O; Stud, Stud 8, Stud Hi-Lo Regular; Razz; NL 2-7 Single Draw; Limit and PL 2-7 Triple Draw; A-5 Triple Draw; Badugi, Badeucy, Badacey; NL Five Card Draw). CardPlayer says 2025 offered 21 without naming the extra one; 2-7 Razz is the guess. Razzdugi was left off as unconfirmed. Every game on this table except Short Deck is playable in Quick Game (row 42).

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
- **Options** (since December 6, 2026 one Options screen, on the main menu and as an overlay from the Options button at the table; remembered between visits; `src/ui/options.ts`, `OptionsPanel.tsx`). Table: Sort cards, Four-colour deck, Chips on the table, Big blind mode. Gameplay: Fast opponents, Scouting reports (was See Skill), Live stats (was See Stats), Opponents (quality: very soft to very tough). Audio: Sound. What each did when they sat top right:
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
| 35 Notes on opponents (November 26, 2026) | Done, at McCade's request: click any opponent (now always possible, whatever See Skill and See Stats say) and their card has a notes box, saved as you type. Notes belong to one career (your player plus when that career started: a new career after going broke starts with none) and stay with that opponent (the pool is the same every event). Hovering an opponent's name plate shows your notes in a popup (drawn over the page, so a folded seat's dimming doesn't fade it). A ✎ on the name plate marks opponents you have notes on. Deleting a player deletes their notes | `src/ui/notes.ts`, `PlayerCard.tsx`, `App.tsx` |
| 36 Scouting report (November 26, 2026) | Done, at McCade's request: on the analytics page (career, series or event), the 22 skills and Overall the bots carry, estimated for you, each with an 80% range; an Overall level (Rookie under 40, Grinder 40, Regular 55, Pro 65, All-Star 75, Legend 85, Hall of Famer 92+) and an animal for your style (nearest of the seven bot styles: tight-aggressive is a Shark at Overall 65+, else a Wolf; loose-aggressive Lion; nit Turtle; weak-tight Mouse; calling station Fish; loose-passive Panda; maniac Bull). How: 14 skills show in a stat (the 13 style skills, and Position awareness through the late-versus-early VPIP gap). `npx tsx src/cli/calibrateSkills.ts 120 1500 > src/career/skillCalibration.ts` plays bots with random skills 8-handed at 100 BB and records the typical stat at each skill level (as played); your stat is read back through that curve. The uncertainty comes from your counts: 400 plausible true rates are drawn (Beta on taken and chances), each read back to skills, and the middle 80% is the range. The 8 skills no stat shows (Accuracy, Adaptability, ICM awareness, Tilt, Bubble tightness, Shove point, Buy-in vs bankroll, Rebuy) are drawn from real pool players in each draw, so they're shown as unknown and widen the Overall's range honestly. Overall is placed exactly as the bots': your strength score among the pool, given the Overall at that rank. Test: bots' style skills are read back from 3,000 hands, the truth inside the range (with a little slack) for most | `src/career/scouting.ts`, `src/career/skillCalibration.ts`, `src/cli/calibrateSkills.ts`, `src/ui/Scouting.tsx` |
| 36b The hidden eight skills (November 26, 2026) | Done, at McCade's request ("best shot"). The 8 skills no stat shows are now read from your hand histories and career. In the bots (read before building): Accuracy sets how far off a bot's sense of its hand is and how often it blunders; Tilt how much a big loss (a quarter of the stack) loosens it for the next hands; Adaptability how much it bets into players who fold a lot; Bubble tightness how much it tightens near the money; ICM awareness how much tighter it calls big bets near the money; Shove point the stack (4 to 25 BB) below which it plays all-in or fold; Buy-in vs bankroll its comfortable buy-in; Rebuy its willingness to re-enter. Measures (`handMeasures.ts`), each a count so its uncertainty is known: Accuracy, facing a bet after the flop, how often the decision fits the hand (carry on with a pair or better, fold with no pair); Tilt, VPIP in the two hands after losing a quarter of your stack ÷ VPIP otherwise; Adaptability, weak-hand bets first in after the flop into players you've seen fold half the time or more minus into the others (20+ hands seen of each); Bubble tightness, VPIP near the bubble ÷ elsewhere (near = the bots' money pressure ≥ 0.5, from players left and places paid, now kept on each hand record); ICM awareness, calls of bets of a third of the stack or more near the bubble ÷ elsewhere; Shove point, all-ins among preflop raises at 25 BB or fewer. `npx tsx src/cli/calibrateHistory.ts 80 1200 > src/career/historyCalibration.ts` plays bots with random skills (deep with tilt and reads; 30 BB off and on the bubble; 8, 14, 20 BB) through `simulateTable` (new `onHand` hook building hand logs) and records each measure's typical value by skill and its rank correlation with the skill; a measure is used only if that correlation is at least 0.2 and you have 12+ chances. Measured (80 tables, 640 bots): Shove point 0.88, Bubble tightness −0.50, ICM awareness −0.33: used. Accuracy (decision fit) 0.11, win rate in BB a hand 0.15, Adaptability 0.11, Tilt 0.08: too weak, so those stay "unknown" rather than guessed Accuracy now has a third measure (November 26, 2026, at McCade's request), and the strongest that passes is used: every time you faced a bet (any street), your chance of winning against the cards the others actually held (from the hand log; everything still to come drawn 120 times; `equityVsKnown`) against your pot odds; close spots (within 8 points) are left out; the share of the rest where you continued when the chance beat the price, or folded when it didn't. A hindsight judge, so it rewards good reads, which is what Accuracy controls in the bots (how well they narrow ranges, how far off their sense of their hand is). Calibrated (640 bots): correlation 0.34, so Accuracy is now estimated from it (the other two Accuracy measures are ignored when this one applies). Buy-in vs bankroll: the bots' own `comfortableBuyIn` read backwards, taking your comfortable buy-in as a tenth of the bankroll you had before each event. Rebuy: your re-entry offers (now recorded: taken or declined, buy-in, fresh stack in BB, entries used) scored at every Rebuy level with the bots' own `reEntryChance`. All of it goes through the same 400 draws as before, so the ranges carry each measure's uncertainty into the Overall | `src/career/handMeasures.ts`, `src/career/historyCalibration.ts`, `src/cli/calibrateHistory.ts`, `scouting.ts`, `App.tsx`, `Career.tsx` |
| 22d BB Mode toned down (November 26, 2026) | At McCade's request: BB Mode now converts only live table amounts (stacks, bets, pots, the action log, bet entry, a hand's history in its own big blinds). Blinds and antes (top bar, clock panel), the structure sheet, the leaderboard, the finish screen (biggest pot, biggest stack) and the re-entry stack are shown in chips: a level in big blinds always reads "0.5 / 1", and amounts spanning many levels in today's big blind were misleading | `App.tsx` (`plain`) |
| 37 Main menu, Options, Quick Tournament, bankrolls (December 6, 2026) | Done, at McCade's request ("feel like a full fledged video game"). The game opens on Choose your profile (or create one); then the main menu, which shows that profile with a Change profile button: Continue (when a game is saved), Career Mode (that profile's schedule), Quick Tournament, Quick Game (greyed, "Coming soon") and Options; arrow keys, Enter, Esc goes back. Options: every setting on one screen (see 6. UX/UI), the same panel over the table. Quick Tournament: any playable event, outside any career (no buy-in from a bankroll, no result recorded, no world; re-entries work as in the real event, free): played as your profile, filter by game family (Hold'em, Omaha, Stud, Draw) and buy-in, search by name or number, then pick when you register. Its save says "Quick Tournament" on Continue. Starting money is far bigger: Grinder $250K, Regular $500K, Pro $1M (default), Baller $2.5M, High roller $10M (older profiles without one count as $1M). Every one of the 50,000 pool players now has a starting bankroll no one else has (`src/players/bankroll.ts`): 50 times the buy-in their Buy-in vs bankroll skill is comfortable with, a personal ±40% wobble by id, at least $2,500, whole dollars, ties pulled apart a dollar at a time. Spread: median about $70,600, 90th percentile $2.6M, top $66.8M; median $29K for players rated under 40, $652K for 80 and up. Each career is its own world: a finished event's `final.money` holds each person's net (payouts and bounties less buy-ins; Tag Team split with the partner), and `worldBankrolls` / `bankrollIn` add it to each player's starting bankroll in that world. Player cards show the bankroll (yours from your career; an opponent's in your world). Bankrolls don't yet change who enters events. Sort cards now works in every game (December 6): draw hands read high to low (aces high in 2-7, low in A-5 and Badugi) with the cards that hurt the hand (a pair's second card; in Badugi any card off the best hand) at the right and a little lower, re-sorted after each draw (clicking still throws the card you click); stud down cards sorted among the down cards' places (high first, Razz low first), up cards left as dealt (`sortDrawCards`, `sortStudCards` in `sortCards.ts`) | `src/ui/Menu.tsx`, `src/ui/options.ts`, `src/ui/OptionsPanel.tsx`, `src/players/bankroll.ts`, `src/series/world.ts`, `src/series/store.ts` |
| 38 Quick Game (December 6, 2026) | Done, at McCade's request: the main menu's Quick Game opens a setup screen. Pick any of the 15 single games the series deals (mixed games are tournaments only) (Hold'em: No-Limit, Limit; Omaha: PLO, PLO Hi-Lo, Limit O8, 5-Card PLO, Big O, PLO Double Board Bomb Pot; Stud: Stud, Stud Hi-Lo, Razz; Draw: 2-7 Single Draw, 2-7 Triple Draw, A-5 Triple Draw, Badugi), then the table: players (2 to the game's most: 10 Hold'em, 9 four-card Omaha, 8 five-card Omaha, bomb pot and stud, 7 single draw, 6 triple draw and Badugi), table colour (or random), opponents (very soft to very tough), stack every hand (50, 100 or 200 big blinds; 100 the default) and the ante (on or off, where the game has one). Remembered for next time. Blinds are each game's first tournament level. Sit down and it deals for ever: `cashGame` in the tournament options sets every player back to the chosen big blinds before each hand (as if cashing out or rebuying), nobody busts, and the game never ends (`isTournamentOver`, `isSessionOver`); the button and blinds move round as usual. On screen: "Quick Game" on the felt and in the header, the hand count on the level clock, no Final Table gold, leaderboard, structure, knockout sound or save; Menu just leaves | `src/events/quickGames.ts`, `src/game/tournament.ts`, `src/ui/Menu.tsx`, `src/ui/App.tsx` |
| 39 User Stats (December 6, 2026) | Done, at McCade's request: a User Stats item on the main menu shows every hand the profile has played in every mode, filterable to Everything, Career Mode, Quick Tournament or Quick Game (each with its hand count) or one session: hands and sessions, the scouting report, how you played (by game), the tournament review for one tournament, the situation filters and starting-hand grid, and a sessions list. Career Mode's events come from the career's results as before; Quick Tournaments and Quick Games are kept per profile in `userSessions.ts` (stats, starting hands, finish), their hands gzipped beside the career's under "q-" keys, saved every 5 hands, when a Quick Tournament ends, when you leave the table and when the page closes. Restarting a broke career clears only career hands now (`clearCareerHands`); deleting a profile clears everything. In a Quick Game the live stats on a player's card read "This session" | `src/ui/UserStats.tsx`, `src/career/userSessions.ts`, `src/ui/App.tsx` |
| 40 Limit A-5 Triple Draw in Quick Game; two-board hand history (December 6, 2026) | Done, at McCade's request. A-5 Triple Draw (code A5TD) is dealt alone in Quick Game: Limit, small bet before the first draw and after it, big bet after the second and third; ace-to-five low (aces low, straights and flushes don't count, a wheel is best). No sheet event deals it alone, so it uses the Triple Draw Mix's first level. Tests check the bet sizes on each betting round, the ranking and the bots' discards. Hand history for two-board hands (bomb pots) shows each player's hand on the top and bottom board on separate lines and ticks each board they won. A player who won only the bottom board, or only the low half in hi-lo, now counts as a winner (before, only top-board winners did). |
| 41 Analytics game by game; an all-games scouting report (December 6, 2026) | Done, at McCade's request (three hands of PLO Bomb Pot showed up on the Hold'em 13 × 13 grid from their first two cards). Every game now has its own analytics, on User Stats and on Career Mode's page: a game picker (All games, then each game played; a PLO bomb pot counts as its own game, PLO Bomb Pot, since nothing happens before its flop) that the scouting report, How you played and Situations all follow. Hold'em keeps the 169-hand grid. Omaha gets starting-hand groups (high: aces, big pair double-suited, rundown double-suited, big pair, rundown, suited ace, double-suited, small pair, other; hi-lo: A-2 with a low card, A-2, A-3 with a low card, aces, three low cards, ace and a low card, big cards, other); Stud and the draw games keep theirs; each game gets its own situation filters and units. Your stats in each game are counted from your hand logs (`heroStatsByGame`), with stats that mean nothing in a game hidden (a bomb pot's preflop; steals in Stud). All games shows each game side by side. Omaha hands saved before this are grouped again as they load (`upgradeRow`). The scouting report reads each game's stats through that game's own curves: `calibrateSkills.ts` now plays any game (`npx tsx src/cli/calibrateSkills.ts 60 600 omaha`, 36,000 hands a game, saved in data/calibration) and `gameCalibration.ts` keeps only the curves where a skill really shows in that game's stat. The readings are averaged by chances × game weight (Hold'em 1, every other game 0.5) × how clearly the game's stat shows the skill (slope against Hold'em's, squared). Overall and style follow from those skills as before. With only Hold'em it reads exactly as before; in tests, bots' skills read from Triple Draw and Omaha hands come out closer to the truth than reading those stats as Hold'em. Also fixed: bomb-pot hand logs didn't replay (`configFromLog` dropped the bomb pot and second board), and the simulator dealt No-Limit 2-7 as pot-limit. | `src/ui/GameAnalytics.tsx`, `src/career/scouting.ts`, `src/career/studStarts.ts`, `src/career/gameCalibration.ts`, `src/cli/calibrateSkills.ts`, `src/cli/gameCalibration.ts` |
| 42 Every Dealer's Choice game in Quick Game (December 6, 2026) | Done, at McCade's request: Quick Game deals all 20 games of the WSOP Dealer's Choice list, plus 2-7 Razz, 23 games in all. New: Pot-Limit Hold'em (PLH), Limit Omaha high (LO), Pot-Limit 2-7 Triple Draw (PL27TD), Stud Hi-Lo Regular (STUDHL: Stud Hi-Lo with no qualifier, any five unpaired cards make an A-5 low), 2-7 Razz (RAZZ27: Stud for the lowest deuce-to-seven hand, aces high, straights and flushes count against it, the highest up card brings it in), Pot-Limit Five-Card Double Draw High (5CD: two draws between three pot-limit betting rounds, best high hand; corrected December 6, 2026 from a no-limit single draw), Badeucy and Badacey (BADEUCY, BADACEY: Limit triple draw with five cards, the pot split between the best badugi from any four of them and the best low, 2-7 with aces high in Badeucy, A-5 with aces low in Badacey). No event in the sheet deals them alone, so each uses the first level of the event closest to it (NLH, O8, 27TD, STUD8, RAZZ, 27NL, BADUGI). They're in `GAME_RULES` and `PLAYABLE_GAMES`; the Dealer's Choice events themselves came in row 43. Bots: Stud bots play the two new Stud games (2-7 Razz with its own fast scorer); draw bots keep high pairs and draws in Five Card Draw and play both halves in Badeucy and Badacey. Each game has its own analytics groups, hand-log names and showdown text, and its own calibration curves for the scouting report. Tests: `src/engine/dealersChoice.test.ts` (rankings, bring-in, splits, one draw, pot-limit and limit sizes, every new game logged and replayed, bots playing each). Checked in the browser: all 23 games in the picker, a few hands of each new game. | `src/engine/games.ts`, `src/engine/stud.ts`, `src/engine/draw.ts`, `src/engine/pots.ts`, `src/engine/handLog.ts`, `src/bots/studBot.ts`, `src/bots/drawBot.ts`, `src/events/library.ts`, `src/events/quickGames.ts` |
| 43 Dealer's Choice and Pick Your PLO: all 100 events playable (December 10, 2026) | Done, at McCade's request. #20 $1,500 and #27 $10,000 Dealer's Choice deal the WSOP's 20-game list; #91 Pick Your PLO deals PLO, 5-card PLO, PLO Hi-Lo and Big O (double board came in row 44). Each orbit (a hand for each player dealt in) the player whose turn it is calls the game, and the call passes one seat to the left each orbit, whatever the button does (Stud doesn't move it); the first call at a table is the button's (PokerNews, PokerListings: the button picks from the approved list, played for an orbit). Structures: no 2026 sheet was found, so #20 uses #74's (the $1,500 Eight Game: same stack and days), #27 #80's ($10K Eight Game; its level 21, 10,000/20,000 big-bet and 40,000/80,000 limit, matches PokerNews' report from the 2026 $10K Dealer's Choice), #91 #21's ($1,500 PLO8). Bots: each has a fixed taste for each game (`gameAffinities`: an expert's specialty well above all else, feel for each family, weaker players leaning on the games they know, how often each game gets called, and a steady personal lean, so everyone has a favourite), then the situation in steps (`stepsOf`: short / middling / deep; short / average / big at the table; heads-up / short-handed / full; near the bubble): short stacks call no-limit games, deep stacks with an edge the big-bet games, the big stack bullies in big-bet games and wants quick hands near the bubble, a middling stack near the bubble calls limit and split games, a short one slow games (hand length), heads-up moves off Stud and the split games, a full table off the triple draws; and the table (a game the others are weak at counts more). No source counts which games get called, so the weights are a model. A bot calls the same game every time until a step changes. You call yours from "Your call" in the top bar (Auto: what a bot in your spot would). The felt shows who called the game and who calls next; the Structure lists the 20 games with the one being dealt. Also fixed: an event's Structure from the schedule showed one day too few (#21 said two days). Tests: `src/game/dealersChoice.test.ts`. Checked in the browser: #20 deals, your call, the Structure's list. | `src/game/dealersChoice.ts`, `src/game/tournament.ts`, `src/events/library.ts`, `data/events/structures.csv`, `src/ui/App.tsx`, `src/ui/Structure.tsx` |
| 44 Double-board PLO, 4- and 5-card (December 10, 2026) | Done, at McCade's request. Two new games, PLO DB and PLO5 DB: pot-limit, the usual blinds and preflop betting (not a bomb pot), two boards dealt card for card, each pot split half to the best hand on each board (the same showdown, bots, hand logs and felt as the Double Board Bomb Pot, which already keyed on the second board). A `doubleBoard` option deals them (`gameSetup`: two boards without the bomb pot); a hand takes about 5 seconds more for the dealer. In Quick Game (25 games now; PLO's and 5-card PLO's first level) and in #91 Pick Your PLO, which now deals the WSOP's whole list: four- or five-card PLO on one board or two, PLO Hi-Lo and Big O. For the bots' calls, two boards count as a split-pot game (fewer swings) and a slightly longer hand. Their hands count as Omaha / 5-card Omaha in the analytics (the preflop is the same). Also: Dealer's Choice and Pick Your PLO now sit under Mixed in Quick Tournament. Checked in the browser: a Quick Game hand of Double-Board 5-Card PLO to the river. | `src/game/session.ts`, `src/events/library.ts`, `src/events/quickGames.ts`, `src/game/mixed.ts`, `src/game/dealersChoice.ts`, `src/engine/games.ts` |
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

Tests: `npm test` (269 tests, about 30 s; vitest). Type check: `npx tsc --noEmit -p .`. Tools: `npm run sng-sim`, `npm run mtt-sim`, `npm run big-sim -- 10000` (times a fixed big field), `npm run reentry-sim` (re-entry rates and gambling, `--buyin=D`), `npm run reentry-odds` (the re-entry model by buy-in), `npm run event-sim -- N` (a library event bot-only against the real numbers), `npm run bust-sim -- N` (how and where players bust, the field's style, results by overall band), `npm run band-matches` (skill at deep stacks, duplicate poker), `npm run deep-peaks` (best value of each style skill at 250 BB), `npm run skill-matches`, `npm run skill-peaks`, `npm run make-players` (rebuilds the 50,000-player pool; changes every player).

Work is committed on the `build` branch (`main` has no commits yet); steps 22b and 22c were not yet committed as of November 26, 2026. The git user is McCade Pearson; commit only when McCade asks, ending commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Where things are (for a fresh chat)

- `src/engine/`: cards, betting, pots, hand evaluation, ICM (`icm.ts`: exact up to 12 players, sampled and smoothed above), hand logs.
- `src/game/tournament.ts`: the multi-table engine. State is immutable; caches are WeakMaps keyed on state arrays. Presets: `EIGHTEEN_PLAYER`, `LATE_REG_EVENT`, `BIG_EVENT`. Off-screen tables play whole hands at a time (`playHandAt`).
- `src/game/offscreen.ts`, `tourWorker.ts`, `tourRunner.ts`: the tables you aren't watching run in a web worker (catch-up between your hands; play-out after you bust).
- `src/game/session.ts`: the single-table view the game screen draws (`tableView` turns the tournament into one).
- `src/bots/`: bot decisions (`skilledBot.ts`), think time, stats tracking.
- `src/career/career.ts`: career money, results, summary, the series calendar (pure, tested). `src/ui/Career.tsx`: schedule, career screen, busto. `src/game/save.ts`: save and resume.
- `src/series/`: the live series: `timetable.ts` (dates), `world.ts` (fields, advancing an event, summaries), `store.ts` (saved world), `catcher.ts` (the world in memory and the background catch-up). `src/ui/Series.tsx`: the schedule screen.
- `data/events/events.csv`, `structures.csv`: the event sheets (read by `src/events/library.ts`).
- `data/events/heads_up.csv`: Event #7's bracket (event, round, players, day, starting_stack, level, minutes, small_blind, big_blind, ante; 10:1 scale). 128 entries, 7 rounds, every match starts fresh on its round's stack (15,000 doubling to 960,000 for the final) and its own 12-level, 20-minute ladder, no ante. Rounds 1-3 on Day 1 by flight, 4-5 on Day 2, semifinals and final on Day 3. Rounds 1-6 from the structure sheet; the final from PokerNews (9.6M each, 20,000/40,000 up, ended at 200,000/400,000; its last two levels are extrapolated). Read by `src/events/library.ts` into `EventDef.rounds`; played by the bracket mode in `src/game/tournament.ts` (`options.bracket`, `bracketStages`, `t.bracket`): each match a two-chair table on its own clock and its round's ladder from level 1 (`startMs` on the level clock), stacks reset each round, winners wait at their table for the next match in their section, losers placed by round, payouts modelled (1/place, the same within a round: the real 2026 split isn't on the sheet). In the game the Leaderboard button opens the bracket (`src/ui/Bracket.tsx`); the header and Structure show day, round and section. Tests: `src/game/bracket.test.ts` (December 4, 2026). **How the bracket works (McCade, December 4, 2026):** always exactly 128 players, 64 per flight. Day 1A plays its 64 down to 8; Day 1B is a fresh 64 (any of 1A's 56 eliminated may re-enter, plus new players) also down to 8. Day 2 takes those 16 down to 4; Day 3 plays the semifinals and final. Each day is split into sections of 8 that play down to one survivor (Day 1A sections 1-8, Day 1B sections 1-8). Day 2 has sections 1-4 of 4 players each, and Day 3 is one section of 4. The bracket is drawn at the start of each day, so Day 2 opponents aren't known until Day 2 starts. In this event the Leaderboard button opens the bracket, with a picker for Day 1A Section 1-8, Day 1B Section 1-8, Day 2 Section 1-4 and Day 3.
- `src/ui/App.tsx`: the game screen (large). `Leaderboard.tsx`, `Structure.tsx`, `FinishScreen.tsx`: the popups.

### Working with McCade

- McCade will supply real WSOP blind structures: don't tune blind levels.
- Re-entry: built November 21, 2026, at McCade's request (step 14g).
- Keep explanations in plain language; McCade checks the maths and will push back on hand-waving.

### Shot clock and time banks (November 27, 2026)

At McCade's request, a realistic clock in place of 10 seconds free plus a 10-minute bank for the whole event: **30 seconds free a turn** (the WSOP's shot clock), then a **2-minute time bank** (its four 30-second time-extension chips), **refilled at the start of every day**, and **2 minutes more for everyone at the final table**. Bots use the same clock with their usual think times (so the event's pace is unchanged); a bot counts as rushed (its Accuracy, Position and ICM awareness fade) under 30 seconds of bank instead of a minute. The refills happen in the background jobs (`withClockRules` in `offscreen.ts`), which is where days end and final tables form. `src/game/clock.ts`. Out of time in the live series: you sit out (check or fold) and the event plays on to the end of the day or until you're out, whichever comes first (job `sitOut`), then you're back at the table the next day with a full bank; there's no card left open that would let you act on zero time.

## Live series (planned November 27, 2026, at McCade's request)

The series becomes a live world: every event runs on one series clock whether you play it or not.

**Asked for**
1. Events overlap (event #2 runs Days 1–4 from May 26; #3 runs May 27–28). Nobody plays two events at once.
2. Later years keep the weekday, not the date: Tuesday May 26, 2026 becomes Tuesday May 25, 2027 (the same weekday of the same week of the series).
3. Every entry, re-entries included, is made from the event screen. Busting takes you back to it; the tile says "1 of 2 buy-ins left" while registration is open.
4. A series date and time in the corner, ticking second by second.
5. No "Next day" button: all 100 events on one screen, by date.
6. Past events: entries, prize pool, the winner (and the hand and stage it was won), your results. Events under way: players left of entries, level, average stack, places paid and the money. Events to come: projected entries, prize pool, start.

**Decisions (mine; easy to change)**
- Each day starts at 11:00 AM on the series clock unless the sheet gives a `start_time` column. Day N of an event starts on its start date + N − 1 days. Late-night days end when their levels do.
- The clock ticks 1 second a second while you look at the schedule. Registering for an event that hasn't started (or later in one) moves the clock to the time you sit down; while you play, the series clock is your event's tournament clock. Every other event catches up to the clock in the background worker.
- You can't register while you're still alive in another event (a stack, or a seat booked for later). Bots: an event's field is drawn from players not in any event whose days overlap it, so no bot plays two at once either.
- Background catch-up (November 29, 2026): one catcher (`src/series/catcher.ts`) plays every event you're not in toward the series clock on a worker of its own, an hour of series time at a time, furthest-behind event first, while you watch the schedule and while you play (it then chases your table's clock). Registering brings only your event to the moment you sit down (seconds, not the whole backlog); the skip buttons bring every event, with a progress popup. The world lives in memory there, so the schedule, the catcher and your table handing an event back each change only their own events; it is saved every 30 seconds and at key moments. Background events keep only your out-hands (`outHandsHeroOnly`), so big fields stay quick to save and copy. Tiles behind the clock say "catching up" (or "simulating…" for the one on the worker).
- An event's result reaches your career when the whole event is over (it plays on in the background after you bust), as now.
- The sheet's text is read as Windows-1252 when it isn't valid UTF-8 (event #3's "HOLD’EM" was saved that way).

**Stages (each tested and committed)**
- A. Dates: weekday-keeping years; event timetable (day start times, spans, overlaps); sheet encoding fix.
- B. The world (`src/series/`): each event's field (no overlaps), its tournament (you absent until you register), advancing it to a series time across its days, summaries for the tiles (live and finished), saved per event.
- C. The schedule screen: all events by date with past, live and future tiles; the ticking clock; registering moves the clock; the world catches up in the worker with progress shown.
- D. Playing: your event comes from the world (same field and state); busting returns you to the schedule; re-entering from the tile; results recorded when the event ends; the old in-game re-entry offer goes.

**Built (November 27, 2026): stages A to D.** `src/series/timetable.ts` (dates, day starts, overlaps), `src/series/world.ts` (fields, `startEvent`, `advanceEvent`, summaries), `src/series/store.ts` (saved per career, gzipped), worker job `series`, `src/ui/Series.tsx` (the screen). The career now keeps `pending`: every event paid into whose result isn't in yet. Skip-ahead buttons by the clock (+1 hour, next event, next day's play, end of the series) let time pass when you choose; otherwise it ticks a second a second. Checked in the browser: registered for #3 at its start (the world ran #2's Day 1 first, about 30 s), Menu showed the paused clock and #2 live on Day 2 with "You're still in another event", busted, back to the schedule with "Re-enter now (1 of 2 buy-ins left)", then "End of series": both events ran to winners in the background, #3's result reached the career (783rd of 788, its 25 hands and stats) and its tile. The engine gained `heroAbsent` and `registerLate`/`canRegister`. Not yet: the series clock in the table's header; the Career page's "season" now means a series year of the live world.

## State of play (November 29, 2026; updated December 3)

**Event sheets.** 49 events: #2 and #3 entered by McCade, plus 47 No-Limit Hold'em events pulled from the 2026 WSOP structure sheets PDF (#1, 10, 11, 13, 16, 18, 19, 24, 25, 26, 29, 31, 32, 34, 36, 39, 41, 43, 44, 46, 50, 51, 56, 59, 61–63, 65, 68, 72, 73, 78, 79, 81, 82, 84–86, 88–90, 93–95, 98–100). Chips and blinds at McCade's 10:1 scale (ante = big blind). From the PDF: buy-in, table size, re-entries, flights, first day, start time, late registration, each day's plan, level lengths by day. **Estimated (the PDF doesn't say): expected entries, prize pool (entries × buy-in less the PDF's house cut) and places paid (15%).** Left out (since added: Limit Hold'em, Heads-Up): Limit Hold'em (#30, #38), Heads-Up (#7), Tag Team (#66) and every non-Hold'em event. Simplified: bounty and mystery-bounty events play without bounties; events with a Day 2 per flight merge at Day 2; "down to 15% of the field" became a player count. `events.csv` is now UTF-8 with a `start_time` column.

**Speed (real field sizes, McCade's choice over a fast approximate model).** Fixed two costs that grew with the field: the end-of-day check read the clock once per late arrival, and re-entry counts were recounted on every bot decision. Bots no longer see their chip rank across the field (it fed no decision): they know the average stack and the distance to the money. Measured in Node: a 900-entry event start to finish about 17 s; the Colossus's first hour about 79 s. The browser is about 3× slower. With the background catcher (above) this matters only for the skip buttons on big days.

**Playtest fixes (November 29, 2026, from McCade's event #10 notes)**
- Leaderboard and Structure froze on big fields (thousands of players). The leaderboard is now a line about the field (players left, entries, re-entries, average stack, tables), the top 20 still in (and you), the best 20 finishers, and a search (up to 100 matches); only the rows shown are worked out in full, the ICM column only with 60 or fewer left, no per-table grid. Places come from the bust order once (they were searched for player by player, and "is it over?" recounted the field for every player). Opens in about 50 ms on a 4,455-player field.
- Table news: only what happens to you (you're moved, you re-enter), registration closing and hand-for-hand. Other tables' moves, breaks, new tables and arrivals at your table happen quietly.
- Leaving an event (or opening the schedule) brings every event up to the clock first, with the progress popup; "Keep going in the background" puts the popup away.
- Finished events have an "Event review" dashboard (`src/ui/EventDashboard.tsx`, data in `src/series/review.ts`): entries, players, re-entries, prize pool, first prize, hands; the winner and winning hand; how you did (each entry, net); milestones (registration closed, the bubble, the final table, each day's end); entries by level (first entries and re-entries); players left and the average stack (chips and big blinds) by level; bad beats (all in, the loser at least 70% to win when the money went in), biggest pots and best hands shown down (5 of each). Highlights are picked as hands are played (the background worker, the other tables while you play, and your own table) and kept per event; the timeline is read from the tournament's record when it ends. Events finished before this have only their summary. Then (December 1, 2026, McCade's notes): readable text and axes (the dashboard is drawn on the page, outside the game's colours); entries chart on a round scale with a hover readout (first entries, re-entries, entries so far); day ends name the last level played (a day's last hands run a few minutes into the next level); bad beats split into suck-outs (with the percentages) and coolers (the best hands that came second at showdown); every highlighted hand, and the final hand, opens in the hand viewer with all its action (highlights keep the whole hand); final standings: the top 20 and a search over every paid place (and yours). Events that finished between the first dashboard and these notes have the timeline but no standings, final hand or clickable hands, and say so; they can't be rebuilt by replaying, because each background stretch draws its own dice from where it stopped.

**Bounties and the series clock (December 3, 2026, at McCade's request)**
- `events.csv` has a `bounty` column: a dollar amount is a knockout bounty on every entry; "mystery" and an amount is that much of each buy-in into mystery bounties. `prizes` now leaves the bounty money out. From research (PokerNews, WSOP coverage): #31 $1,500 Super Turbo Bounty $500 a head; #44 $10,000 Super Turbo Bounty $3,000; #84 $5,000 Super Turbo Bounty $1,500 (**estimated**: 30%, the $10K's share; not published); #51 $10,000 Mystery Bounty $3,000 of each buy-in; #63 $1,000 Mystery Millions $300 (2026: $6.84M in bounties over 22,811 entries); #1 $550 Mini Mystery Millions $150 (**estimated**; not published).
- Rules (`src/game/bounty.ts`): a knockout bounty goes to whoever wins the busted player's last chips (the last pot they were in), split on a chop; the winner keeps their own. Mystery bounties start on Day 2 once registration has closed: envelopes are made then, one per player still in, from the pool (top about 13%, as the 2025 $10K's $250K of $1.85M; one 6%, two 3%, four 1.5%, a quarter at twice the floor, the rest the floor), each knockout draws one at random, the winner draws the last. Bounties are dollars (the 10:1 chip scale doesn't apply), paid into your bankroll with each entry's result and shown apart from prizes (career, event pages, review).
- Bots: a call against an all-in player they cover counts the bounty as extra pot (in chips: the bounty's dollars at the rate the prize money left buys the chips in play; mystery: the average envelope left, nothing on Day 1). Low Accuracy misjudges it a little.
- Screens: the table header shows the bounty (or mystery envelopes left and the top one) and what you've won; a notice when you collect one; schedule tiles say the bounty; the review has top bounty earners and (mystery) the biggest envelopes. `npm run event-sim -- 31` reports bounties paid.
- The series clock is in the table header (date and time at your table) in the live series.
- Checked: unit tests (knockout and mystery pools paid exactly), event-sim #31 ($606,000 = 1,212 × $500) and #51 ($1,476,000 over 75 envelopes, none on Day 1), the header and tiles in the browser. Not yet seen in the browser: the bounty notice and the review's bounty section (they need an event played to a knockout or the end).

**Getting back to your seat (December 4, 2026)**: the schedule tile of the event you're in has a "Back to your table →" button (besides the "You're still in" bar and Continue on the title screen). The big saves (your seat, the series, hand records) moved from localStorage (about 5 MB for the whole site, and a save that doesn't fit is silently refused: then there was no seat to return to) to IndexedDB (`src/game/bigStore.ts`); older saves move over when first read. Stepping away pauses the table: when the tab is hidden (another tab or site, minimised) nothing moves (no bot acts, no hand is dealt, your shot clock and bank stop, so the series clock stops too) until you press Carry on; the turn under way gets back the time spent away. The Structure lists where each day ends (days over at the level they really ended, the rest as planned, `dayEndsPlan`) and marks "End of Day N" under that level. With See Skill and See Stats both off, clicking an opponent still opens their card for your notes (nothing else shown).

**Flights on their own dates (December 4, 2026, McCade's Mini Mystery Millions sheet)**: `events.csv` has `flight_starts` (each flight's date and time), `flight_level_minutes` (a flight's own Day 1 level length) and `day_starts` (Day 2 on). #1: Day 1A May 26 12:00 pm, 1B–1E May 27–30 10:00 am, 1F May 30 6:00 pm on 20-minute levels (the rest 30); Day 2 May 31 1:00 pm, Day 3 June 1 (1:00 pm, a guess: TBD on the sheet). Each flight runs on its own clock from its own start; late registration is 10 levels on each flight's clock; registering (or re-entering) picks a flight that's still open; the series clock and "Live · Day 1X" follow the flight under way. Breaks and dinner breaks are left out (McCade's call). Checked: tests and type check; the #1 tile in the browser. Not yet clicked through in the browser: picking a flight (the test career was still in #2). Then (same day) every multi-flight Hold'em event got its flights' dates and later days from the WSOP structure PDF: #11, 18, 19, 34, 46, 50, 63 (now 6 flights, 1F at 6 pm on 20-minute levels), 72, 81, 82, 86, 88, 89, 93, 95. Simplified: events with a Day 2 per flight (#18, 34, 46, 50; the Main Event's 2ABC and 2D now play apart, below) play one combined Day 2 on the last Day 2 date; "Restart TBD" days use the event's usual restart time; #95's sheet says both 10 am and 12 pm (10 am fits its 5:00 pm late-registration close). Fixed: when late registration runs past the end of Day 1 (#19: 9 levels, Day 1 is 8), a flight that reached the day's end before its next entrant could hold Day 1 open forever (the event then stopped at level 9); now that entrant comes on Day 2.

**The Main Event's two Day 2s (December 4, 2026)**: `events.csv` has a `day2_groups` column (`ABC 6-Jul 11:00; D 7-Jul 11:00` for #82): flights grouped for a split Day 2, each group on its own date. Read by `src/events/library.ts` (`EventDef.day2Groups`; every flight must be in exactly one group, and a group may not start on or before the last flight's Day 1 date, else a problem is listed and Day 2 plays as one field). In the game a "lane" is a flight on Day 1 or a group on a split Day 2 (`laneCount`, `laneOf`, `laneName` in `src/game/tournament.ts`). At the end of Day 1 each group's survivors are redrawn on their own tables (`table.flight` = the group); on Day 2 the groups never mix: registration, balancing and breaks stay in the group, and a Day 2 entrant joins their flight's group. Each group runs on its own clock from its own date, and Day 3 (8 July) merges everyone. Screen: "Day 2ABC" / "Day 2D" in the header and on the series tile. Also fixed: while a lane waited for its date, its tables behind the furthest-on table played up to it and ran a hand past, so the lane crept forward a day early (Day 1D and Day 2D both did this); a lane's day no longer stays open for entrants who are due after its end. Not supported: #18 and #34, whose Day 2s start while later Day 1 flights are still playing (they keep one combined Day 2); registering on a Day 2 date from the series screen. Tests: `src/game/day2groups.test.ts`.

**Limit Hold'em (December 4, 2026)**: #30 ($1,500, 7-handed) and #38 ($10,000 Championship, 7-handed) are playable. Their structures come from the WSOP PDF into `structures.csv` (34 levels each, 10:1 scale, no ante; the PDF's limits are always big blind / two big blinds, so only the blinds are stored; #30 plays 40-minute levels on Day 1 and 60 after, #38 40/60/90 by level). The PDF repeats a few levels (#30: 500-1,000 twice; #38: 1,500-2,500 and 2,000-3,000 twice); they're kept as printed. Engine: `limit` in `HandSetup` (`src/engine/betting.ts`): every bet and raise is one fixed size, the small bet (the big blind) preflop and on the flop and the big bet (two big blinds) on the turn and river; a bet and three raises a street (the big blind counts as the bet), no cap when only two players are left in the hand; an all-in for half a bet or more counts as a full raise (it reopens the betting and the next raise goes a full bet over it), less doesn't (the next player completes it). `legalActions` gives the one raise size as both `minRaiseTo` and `maxRaiseTo`, so bots work unchanged (their limit skill isn't tuned). The game `LHE` in `events.csv` sets `limit` in the tournament options; hand logs say `LHE` and replay as Limit. Screen: one "Bet $60" / "Raise to $60" button (no slider), "Limits $30/$60" in the header and level clock, a Limits column in Structure. Saved series from before get the new events when loaded (`withNewEvents`). Checked in the browser (`?event=30`): raise to $60 preflop, bet $30 on the flop, $60 on the turn. Tests: `src/engine/limitBetting.test.ts`, `src/game/limit.test.ts`.

**Sort Cards (December 4, 2026, McCade)**: a display option, on by default. Hold'em: your higher card first once both are dealt (a short slide); from the turn, if only one of your cards is in your best five it goes first and the other drops a little; if neither (the board plays) both drop. A card that only matches the board doesn't count as playing (`src/ui/sortCards.ts`). Omaha: a 2x2 grid, the two cards your best high hand uses in front (before the flop, the best two-card holding), the other two behind and above with their rank and suit showing.

**Omaha (December 4, 2026)**: the 14 four-card Omaha events are playable: Pot-Limit Omaha #5, 15, 35, 47, 55, 57, 70, 76, 87 (mystery bounty), 96; Pot-Limit Omaha Hi-Lo #21, 33; Limit Omaha Hi-Lo #4, 9. Structures from the WSOP PDF (PLO and PLO8 with a big blind ante equal to the big blind; limit O8 with no ante). The PDF's text has no level table for #57, #70 and #87: they use #35's, #33's and #96's (similar stack and level length). Engine: `potLimit` in `HandSetup` (a raise up to the pot after calling; the big blind ante counts only after the flop, as the WSOP's "call or make it" amounts show), `game` in `HandConfig` (`src/engine/games.ts`: four hole cards, exactly two with three from the board, an 8-or-better low, `rankHole` for bots and reviews), hi-lo pots split high and low with the odd chip high and the high hand scooping when there's no low (`awardHiLo` in `pots.ts`). Hand logs name the game (PLO, PLO8, LO, O8). Screen: four overlapping cards a seat (rank and suit in the corner), the low on the name plate and in the hand log, both halves highlighted. Bots then played Omaha with Hold'em habits; see "Omaha bots, pace and specialists" below. Not built: Limit Omaha high on its own (only in Dealer's Choice). Checked in the browser: #5 (pot-limit raise sizes, the grid re-sorting on the flop) and #21 (split and quartered pots). Tests: `src/engine/omaha.test.ts`, `src/game/omahaEvents.test.ts`, `src/ui/sortCards.test.ts`.

**Big O and 5-card PLO (December 4, 2026)**: five hole cards, still exactly two of them in a hand (`omaha5`, high only; `bigO`, high-low 8 or better), pot limit. #22 and #42 (Big O) and #53 (5-card PLO) are playable; #22's level table isn't in the PDF's text, so it uses #53's (same 25k stack and 40-minute Day 1; Day 1 is 11 levels, from its dinner break after level 21 on Day 2). Sort Cards: before the flop the highest pair goes in front, else the two highest cards (McCade: K-T-T-2 shows T-T); five cards sort as the two in use in front, centred, and three behind. Four or five hole cards deal faster, so a deal takes as long as Hold'em's.

**Omaha bots, pace and specialists (December 4, 2026)**, McCade: "Make Omaha great and playable and realistic"; keep the Hold'em skills, apply them differently; "Hold'em expert" / "Omaha expert" badges, likelier with skill and bankroll, that make players enter and play their game better.
- Starting hands (`src/engine/omahaStrength.ts`): 20 features (best pair, aces, suits and the nut suit, straight windows and connectors, high cards, danglers, low cards, ace-deuce and protection), weighted per game by least squares on each hand's share of three-way all-in pots (`npx tsx src/cli/omahaFit.ts`; rank correlation 0.88 PLO, 0.87 five-card, 0.81 O8, 0.84 Big O), plus a small playability bonus (suits, rundowns; ace-deuce with protection in hi-lo) that all-ins miss. `preflopPercentile(hole, game)` places a hand among 6,000 sample deals.
- Equity is a pot share: hi-lo counts the low half (`lowScoreHole`, the same scores as `rankLow`, fast), and ranges deal four or five cards. Draws follow the two-card rule (one suited hole card draws to nothing; wraps count their real outs).
- The skills, applied to Omaha: players play more hands, tight ones most (`OMAHA_WIDEN`; it was ×1.35 for everyone, see Day 1 survival below), call raises wider, 4-bet the top 3%, open pot-sized; bettors' ranges need two pair, raisers a straight; Accuracy also reads the nuts (`beatenShare`: how many holdings beat mine now) to slow down with the second-best flush, bet the river nuts big, and raise only near the nuts; blocker bluffs with the nut-flush ace; big-pot caution at 55% of Hold'em's (stacks go in on the flop); hi-lo margins at 65% (shares bunch up). Misreads are 1.3 times bigger (1.45 in hi-lo), and low-Accuracy players judge four cards the Hold'em way (the best two-card hand inside: aces with junk look great, ace-deuce in hi-lo doesn't).
- Pace (`paceOf` in `games.ts`, used by `eventOptions` and `thinkTime`): extra hole cards cost a pitch each, pot-limit 2 s for counting, hi-lo 4 s for chopping; limit is quicker for the dealer; think time ×1.03 after the flop in PLO, ×1.10 five cards, +0.08 hi-lo, −0.3 limit. A full table plays about 21 hands an hour of PLO, 19 of Big O, 21 of O8 (25 of NLH and LHE).
- Against real end levels (one run each, `npm run event-sim`, which now also shows decisions per hand, short-handed pots, and the experts' results): #4 O8 34 (real 33), #5 PLO 34–37 (31), #21 PLO8 33–34 (31), #42 Big O 33 (31), #53 PLO5 33 (33), #96 6-max PLO 32 (29), #35 PLO 38 (34), #76 23–29 (24); #9 $10K O8 29–31 (25) is the outlier: its final table moves slowly with 225 big bets a stack and 9% of short-handed pots split. NLH is unchanged (#2: 30 and 32, real 32; Day 1 keeps 36%, real 34%). Before this work 86–91% of Omaha hands saw a flop (bots judged four cards by their top two) and tables ran 12–15 hands an hour; now 60–70%.
- Specialists (`src/players/expertise.ts`): from id, overall and Bankroll share, so nothing is stored: about 5% of the pool are Hold'em experts, 3.6% Omaha experts (Pot-Limit Omaha, 5-card PLO) and 2.3% Omaha Hi-Lo experts (O8, PLO8, Big O; McCade, December 4, 2026: two badges), half of those also Omaha experts; about half of those rated 85+ hold a Hold'em badge, a tenth of 60–75, almost nobody under 45 (`npx tsx src/cli/expertStats.ts`). An expert in one Omaha has a strong Omaha feel (0.85+) in the other and enters it a little more (×1.15). Experts enter their game more (`entryWeight` in `drawField`: Omaha experts ×1.6 in Omaha events, Hold'em experts ×1.4 in Hold'em and ×0.55 in Omaha), so about a quarter of a $5K PLO field and an eighth of a $1,500 one are Omaha experts. In their game `playSkills` raises Accuracy 14, Adaptability 10, Position awareness 8, ICM awareness 6 and lowers Tilt 10 (less near the top), and their leaks shrink: each style skill moves 40% of the way toward sound play (`GOOD_PLAY`), so a maniac expert is still loose, just less so. Everyone else has an Omaha feel (−1 to 1) that moves Accuracy ±9 in Omaha, so each player's Omaha game is their own. Badges (gold Hold'em, blue Omaha, purple Omaha Hi-Lo) show on the player card (always: it's reputation) and a ★ on the seat plate for an expert in the game being played. `npx tsx src/cli/expertMatches.ts [game]` measures them by duplicate poker (100 BB, the $1,500 field, BB/100 with 95% ranges): Hold'em experts +16.0 ±9.4 against +0.5 ±7.6 for non-experts rated 60–75; Omaha Hi-Lo experts +4.1 ±5.9 (rated 60–75: +6.3) against +1.1 ±3.6; Pot-Limit Omaha experts +3.7 ±6.0 against −0.6 ±4.5. (Before Omaha's own targets and the bet-size fix below; for the numbers since, see the next bullet.)
- Follow-up the same day (McCade: "Do those 3, go!"):
  - Bet-size bug, found by reading hands (`npx tsx src/cli/handsRead.ts [game] [hands] [stackBb] [seed] [big|all] [seats] [limit]`): bots worked out what they had already put in from `maxRaiseTo − stack`, which is only true in no-limit. In pot limit that made most flop bets the minimum. `skilledBot` and `ruleBot` now read `committed` from the betting state. Hold'em is unchanged (#2 ends in level 31, real 32).
  - Omaha's own sound-play targets (`GOOD_PLAY_OMAHA`, used by `effectiveSkills` and the experts' leak fix through `goodPlayTargets(game, deep)`): `npm run deep-peaks -- 100 500 all omaha 100 1500`. The curves are noisy, so only clear signals moved, part way: re-raise 60, steal 70, aggression 80, fold to bets 45, bluff 45, showdown 55, bet sizing 35. Skill now counts in PLO: by duplicate poker, non-experts by overall band −27, +20, 0, +62 BB/100, players with low Omaha feel −25 and high +16, and PLO experts +32 ±24.
  - Limit Omaha played too tight heads-up and short-handed (#9's slow final tables). The big blind folded to most raises, and bots folded flush draws and top pair to one small bet. Now, after one raise, a limit-Omaha player defends wider (the blinds more, and more again when three to five players are dealt in), and after the flop folds to a bet half as readily (the fold-to-bets and "more betting to come" terms are halved). Heads-up limit O8 now sees a flop in 78% of hands, and 37% reach showdown. Limit O8 experts +4.5 ±5.1 against about 0 (`expertMatches.ts omaha8 40 60 1500 100 limit`).
  - End levels since (one run each unless noted): #4 O8 37, 35, 33 (real 33); #9 O8 28 and 25 (real 25; was 29–31); #5 PLO 33 (31; was 34–37); #21 PLO8 29 (31); #2 NLH 31 (32). Not re-run: #35, #42, #53, #96.
  - Day 1 survival (McCade: "see how many should survive Day 1"). Real, from PokerNews: #4 limit O8 828 → 179 (22%; 2025: 910 → 224, 25%); #9 $10K O8 162 → 78 (48%); #5 $5K PLO 716 → 120 (17%; 2025: 757 → 128); #21 PLO8 1,093 → 173 (16%; 2025: 1,176 → 176, 15%); #33 $10K PLO8 268 → 105 (39%). The simulation: limit O8 is right (#4 19–20%, #9 46–54%), pot limit keeps about half the real share (#5 10–13%, #21 8–11%). `npm run event-sim` now also prints Day 1 busts by depth and by third of the day: two-thirds of pot-limit Day 1 busts come with under 20 BB, mostly in the middle of the day.
  - What drives it (one #21 run per test): giving every player the same style skills gives 20%, the same before-the-flop skills 18%, the same Hands played alone 15%; the same Accuracy (9%), the other non-style skills (11%), milder misreads, no Hold'em-style judging of four cards, short stacks playing tighter, and pulling everyone's style 25–40% toward sound play (8–10%) do not help. So it is how loose the field plays before the flop. Omaha used to widen every range ×1.35, so the loosest 3% played 72% of hands (Hold'em: 48%). Now `OMAHA_WIDEN` adds a tenth of the hands outside a range, weighted to tight players (15% → 22%, 50% → 52%): by player, the share of hands played runs 19 / 22 / 27 / 34 / 43 / 55% (10th to 97th percentile), against 19 / 21 / 28 / 39 / 55 / 72% before. Day 1 barely moved (#21 9%, #5 12%); no widening at all gave 11% and 13%, with Hold'em-like flop rates. PLO by overall band since: −17, +6, +11, +26 BB/100; experts +15 ±19.
  - Fixed (Dec 5), survival and the bubble. Four things, all measured with `npm run event-sim -- N 1 SEED` on seeds 5000 and 6000:
    - A bug: bots saw the prize list at every table all day (`tourInfo`), so they worked out final-table ICM from the eight stacks in front of them. Now the list comes only once the field is down to one table; before that, `icmCaution` (near the bubble) and the new `lifePremium` stand in.
    - Two bugs at the bubble. Hand-for-hand rounds weren't dealt together (each table started when the one before finished, so 14 tables spread 26 minutes), and a table that had stopped for the night could hold up a round the others had started, so the day never ended and the event froze. 2 of 8 runs froze; the game could have too. Also, the break to the final table switched hand-for-hand off with that round's busts still to place, which froze it as well. Now `handForHandStart` deals each round together, `handForHandDayOver` ends the day between rounds, and leftover busts are placed after the break. Test: "hand-for-hand across the end of a day".
    - Patience in a short field (`shortField`: 0 at a 65 BB average, 1 at 35). Real fast Day 1s end with survivors averaging 32–36 BB (#21, #26, #65), deep ones 66–82 BB (#2, #32, #33, #42, #70). Bots played every short stack as push-or-fold and called all-ins at chip odds, so they kept 10% where real fields keep 16%. In a short field they now go all-in-or-fold later, call short all-ins and committed raisers tighter, and protect their tournament life when covered (`PATIENCE`: Omaha's stronger, since its short stacks bust after the flop). High-only Omaha protects its stack even deep. Deep events didn't need any of it: applied everywhere it pushed #2 from 34% to 39–43%.
    - The pay ladder (`LADDER`): in the money, a covered call needs more as the final table nears. Day 2s used to end with about 60% of the real players left.
  - Late registration: the re-entry share now depends on how long registration is open (`reEntryShare`). With 6 hours (level 9 of a $1,500), entries came out 10–15% short. Now #26 952–976 against a real 968, #21 1,032–1,053 against 1,093, #13 1,909–1,917 against 1,840. #53 is 6–9% over, because PLO5 busts and re-enters the most.
  - Validation (final code, two seeds; Day 1 is left / entries so far):

    | Event | Day 1 real | Day 1 sim | Day 2 left, real | Day 2 left, sim | Last level, real | Last level, sim |
    |---|---|---|---|---|---|---|
    | #2 $5K NLH | 34% | 33–36% | 24 | 17–19 | 32 | 31–32 |
    | #13 $1,500 6-max | 7.3% | 8–9% | 9 | 6 | | 33 |
    | #26 $2,000 NLH | 16.5% | 16–18% | 12 | 13–15 | | 32–37 |
    | #32 $3,000 NLH | 30% | 27–28% | | | | 33–36 |
    | #65 $1,500 freezeout | 15.7% | 16–17% | | | | 36–38 |
    | #4 limit O8 | 22% | 21–23% | | | 33 | 34–35 |
    | #9 $10K limit O8 | 48% | 55–57% | | | 25 | 27–29 |
    | #5 $5K PLO | 17% | 17% | 6–7 | 8–9 | | 32 |
    | #21 PLO8 | 16% | 15.5% | | | | 28–33 |
    | #33 $10K PLO8 | 39% | 40–44% | | | | 27–31 |
    | #53 PLO5 | 5.8% | 5.6–6.7% | 7 | 0–6 | | 26–33 |
    | #96 6-max PLO | 18% | 14–16% | 18 | 7–12 | | 27–31 |
    | #70 $10K PLO | 37% | 33% | | | | 30–35 |
    | #42 $10K Big O | 36% | 40–43% | | | | 28–32 |

    The bubble bursts when it really did: on Day 2 for every event that bagged more players than it paid (#5, #21, #26 and #65 just barely), on Day 1 for #13 and #53, which bagged fewer. #96 is the exception: it bursts on Day 1 in half the runs. Still off: #9 (a field of 160, where seeds swing ±5 points) runs high; #96 and #70 (deep PLO) run 4 points low; 6-max PLO's Day 2 runs fast. #49 can't be run: `structures.csv` has no levels for it.
- Tests: `src/engine/omahaStrength.test.ts`, `src/players/expertise.test.ts`.

- Stud (Dec 5): Seven Card Stud (#6, #23), Stud Hi-Lo (#69, #75) and Razz (#40, #48) are playable, with bots tuned against real 2026 results (below).
  - Structures are from the 2026 WSOP PDF, stored as `small_blind` = bring-in, `big_blind` = small bet and `ante`. The big bet is twice the small bet. #69 uses #6's levels and #75 uses #23's, because the PDF text has none for them. #45 (mixed O8/Stud 8) isn't built.
  - Engine (`stud.ts`, `betting.ts`, `hand.ts`):
    - Antes come from everyone. Third street deals two cards down and one up; fourth to sixth one up each; seventh one down. When the deck can't give everyone a seventh card, one card goes face up in the middle for everyone.
    - The bring-in is the lowest up card (Razz: the highest, ace low), with suit breaking ties (clubs lowest, spades highest). That player brings it in or completes and can't fold. Completing counts as the street's bet, then up to three raises.
    - Bets are the small bet on third and fourth street and the big bet from fifth. In Stud High, an open pair on fourth street lets the first bet be small or big.
    - From fourth street, the best hand showing acts first (Razz: the lowest). Ties go to the first seat from the dealer's left.
    - Showdown: best five of seven; Stud Hi-Lo splits with an eight-or-better low; Razz uses an ace-to-five low with pairs counting against.
    - Hands log and replay exactly.
  - Bots (`studBot.ts`) weigh their chance of winning against the price, in their own style:
    - Equity: unseen cards are dealt at random. Better players remember more folded up cards as dead (25% to 100%) and put a player who completed or raised on a better start (`startQuality` in `stud.ts`) instead of any two down cards.
    - Third street: steals when nobody is in and no higher door card is behind; the bring-in defends against a lone steal; short stacks loosen; Stud Hi-Lo plays looser. Later streets charge for the bets still to come, bet and raise by strength, bluff on scary boards, and call down once committed.
    - Tournament pressure (bubble, pay jumps) tightens them by ICM awareness, as in Hold'em. Good-play targets: `GOOD_PLAY_STUD` in `skilledBot.ts`, each with its measured peak.
    - Field play (`npx tsx src/cli/studStats.ts stud 20 100`): VPIP 29–35%, about 16 decisions a hand, 15–24% of hands end on third street, 52–62% go to showdown (a bit high).
    - Skill bands (`npx tsx src/cli/expertMatches.ts stud ...`, small bets per 100): weak −5, overall 45–60 +1.6, 60–75 +4.2, experts +3 to +7. Razz and Stud Hi-Lo are similar, but noisier at the top.
  - Expert badges: ★ Stud, ★ Stud Hi-Lo and ★ Razz, about 2.2% of the pool each (4.3% hold any, 1.7% two or more, since a badge in one makes another likelier). Experts play their game better and enter its events more often (2.2×; 1.6× with a sister badge). Others carry a hidden "Stud feel" that nudges their accuracy and entry rate. Hold'em experts enter Stud events less. `npx tsx src/cli/expertStats.ts` prints the shares.
  - Career page: when you've played more than one game, chips under "How you played" pick a game. A Stud game shows its starting groups (`studStarts.ts`, e.g. Rolled up, Big pair, Three to a flush; Razz by its top card) in a table you can click into, and Situations filter by those groups, "Had the bring-in" and stack in small bets. Hand rows show Razz lows and hi-lo results. The hand viewer marks down cards and now lists the betting street by street.
  - Bluff and bet-size stats and the career scouting measures (`handMeasures.ts`) still skip Stud hands.
  - Table:
    - Each seat shows its cards in a row. Up cards stand higher, and your own down cards are shaded blue.
    - The board is gone, apart from the one community card when the deck runs short.
    - The bring-in has "Bring in" and "Complete to" and no Fold; an open pair offers two bet buttons.
    - The header, clock, Structure sheet and hand viewer show ante, bring-in and limits; the hand log drops Hold'em positions.
  - Pace: about 23 hands an hour at a full table for Stud and Razz, about 19 for Stud Hi-Lo (longer showdowns). No real figure found; an estimate.
  - Real (2026, PokerNews) against simulation (`npm run event-sim`, several seeds):

    | Event | Day 1 kept, real | sim | Day 2 left, real | sim | Last level, real | sim |
    |---|---|---|---|---|---|---|
    | #6 $1,500 Stud (359) | 17% | 17–20% | 6 | 6–8 | 30 | 29–30 |
    | #40 Razz (519) | 20% | 19–20% | 6 | 9–11 | 34 | 33–35 |
    | #69 Stud 8 (647) | 22.6% | 22% | 10 | 14–15 | 35 | 33–35 |
    | #23 $10K Stud (130) | 48% | 47–54% | 11 | 10–11 | 25 | 25–28 |
    | #48 $10K Razz (155) | ~46%? | 47–55% | | 10–12 | 27 | 29–32 |
    | #75 $10K Stud 8 (190) | 48% | 52–53% | 13 | 13–15 | 26 | 26–32 |

    Still off: $1,500 Day 2s end a few players high; $10K Day 1s run a little high; #48 runs long.

**The 35 "playable with a catch" events (December 5, 2026)**: simmed against real 2026 day-by-day counts (PokerNews) and fixed where the gap wasn't chance.
- Blind sheets ran out. 20 of the 2026 sheets stop before the level the real event ended in (#10 prints 39 levels and ended in 44; #72 prints 36 and ended in 48), and the last level repeated forever (sims finished in levels 58 to 113). `extendLevels` in `library.ts` now continues every sheet to 80 levels along the usual ladder (big blinds 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ, small blind or bring-in and ante scaled with it, the last level's length), marked `estimated` and shown "est." in the Structure sheet. Heads-up brackets keep their own ladders.
- Crammed fields (`CRAMMED`, `CRAMMED_AT` in `skilledBot.ts`): short-field patience fades when the average stack falls under 26 BB, gone at 10 BB. 22-level single Day 1s bagged averages near 10 BB and twice the real share, everyone folding to the next level.
- Shove point top 15 BB in Hold'em (`SHOVE_TOP`, was 21; Omaha keeps 21, `OMAHA_SHOVE_TOP`): 10-20 BB stacks in deep fields stopped jamming away. Calibrated events held (#2, #26, #65, #13, #59) and deep low buy-in Day 1s moved toward real.
- Deep-stack big-pot caution (`DEEP_POT` 1.5, high-only games): big pots need more the deeper the effective stack. Main Event Day 1 kept 63%, now about 68% (real 76%).
- Omaha: `OMAHA_BIG_POT` 0.55 → 0.8 (#70 $10K PLO 30-33% → 34-38%, real 37%); no Omaha widening with six or fewer dealt (`SHORT_HANDED`; #96 6-max PLO 14% → 18%, real 18%).
- `npm run event-sim -- N runs seed --scale=0.1` plays a smaller copy of a big field (entries, places paid and prizes scaled) in a minute: Day 1 shares match the full size. It also prints Day 2 busts by depth, and now loads `heads_up.csv` (#7 crashed before).
- Tried and dropped: a Hold'em tournament-life floor when deep, half-strength deep good-play targets, a separate huge-pot term (none moved deep Day 2s).
- Final check (two seeds; big fields at --scale, so their Day 2 counts are scaled up here and end levels aren't comparable):

  | Event | Day 1 real | Day 1 sim | Later real | Later sim | Last level real / sim |
  |---|---|---|---|---|---|
  | #10 $600 Deepstack | 5.0% | 6% | | | |
  | #25 $500 Freezeout | 4.0% | 4-5% | | | |
  | #43 $800 8-max | 5.9% | 6-7% | | | |
  | #81 $800 Summer Celebration | 5.0% | 5-6% | | | |
  | #93 $1,500 Closer | 11.3% | 13% | | | |
  | #95 $500 Summer Saver | 13.5% | 15% | | | |
  | #59 $500 Salute | 15% | 15% | Day 2: 35 | (scaled) | |
  | #78 $600 Deepstack Champ. | 10.7% | 12-13% | Day 3: 5 | 5 | |
  | #72 Mini Main | 7.4% | 8% | | | |
  | #86 Ultra Stack | 7.6% (1b) | 8-9% | | | |
  | #1 Mini Mystery Millions | 3.9% | 3-4% | | | |
  | #63 Mystery Millions | 5.4% | 6% | | | |
  | #89 $3K Mid-Stakes | 30% | 29-34% | Day 2: 135-167 | 120-140 | |
  | #34 Colossus | | 21-23% | Day 3 field 303 | about 235 | |
  | #50 Millionaire Maker | 26% | 21-23% | Day 3 field 424 | about 280 | |
  | #18 Monster Stack | about 30% | 35% | Day 3 field 660 | about 340 | |
  | #46 Seniors | | 17-20% | Day 3 field 239 | about 107 | |
  | #61 Super Seniors | 25% | 18-19% | Day 2: 103 | about 53 | |
  | #82 Main Event | 76% | 67-69% | after Day 2 36%, Day 3 15% | 22-23%, 7-8% | |
  | #5 $5K PLO | 17% | 16-18% | | | |
  | #21 PLO8 | 16% | 15% | | | |
  | #70 $10K PLO | 37% | 34-35% | | | |
  | #96 6-max PLO | 18% | 18% | Day 2: 18 | 7-9 | |
  | #33 $10K PLO8 | 39% | 40-41% | | | |
  | #4 limit O8 | 22% | 22-23% | | | |
  | #9 $10K limit O8 | 48% | 58-61% | | | 25 / 27-29 |
  | #42 $10K Big O | 36% | 42-43% | | | |
  | #31 $1,500 Super Turbo Bounty | | | | | 40 / 41 |
  | #44 $10K Super Turbo Bounty | | | | | 34 / 34-37 |
  | #84 $5K Super Turbo Bounty | | | | | 38 / 38-39 |
  | #51 $10K Mystery Bounty | | | | | 32 / 30-35 |
  | #87 $1K Mystery Bounty PLO | | | | | 41 / 41-42 |

  Calibrated events after all this: #2 35-36% (real 34), Day 2 20 (24); #26 17-18% (16.5), Day 2 12-13 (12); #65 16% (15.7); #13 7-8% (7.3); #32 29-31% (30).
- Then fixed the same day (the seven that still needed work; McCade: real 2026 may have run on the high end, so our average needn't match one sample exactly):
  - Diagnosis: a hand-by-hand dump of the Main's Day 2 busts. 41% are short stacks shoving, and most deep busts are one pair or two pair going in on the turn or river. A range read that makes big bets look stronger (more chips in, a bigger hand) barely moved anything. Pace did.
  - Event pace (`think_scale` in `events.csv`, `TournamentOptions.thinkScale`): multiplies every bot's think time in that event (sim, off-screen tables and the table you play at). 1.35 (about 20 hands an hour at a full table instead of 25) for the Main (no shot clock; Jason Mercier on a slow Main table: under 20 hands an hour), #18 Monster Stack, #50 Millionaire Maker, #46 Seniors and #61 Super Seniors. 0.7 for #9 and 0.8 for #42: the $10K hi-lo fields are pros, and those games were dealing only about 20 hands an hour, against the 24 to 26 the pace model aims for.
  - Day 2 late entries (`nextDayFromMs` / `nextDayRate` on late registration; `NEXT_DAY_RATE` 0.43 in `library.ts`): in a flighted event whose registration runs into Day 2, Day 2 arrivals come at 0.43 times the Day 1 rate. Arriving evenly put 21-23% of the Main's entries on Day 2; the real figure was 12% (1,131 of 9,208). Affects #18, #82 and #89; one-Day-1 events, high rollers above all, keep the even rate.
  - Results, real vs sim:

    | Event | Real | Sim |
    |---|---|---|
    | #82 Main Day 1 | 76% | 74-76% (was 67-69%) |
    | #82 Day 3 start | 36% | 26-27% (was 22-24%) |
    | #82 Day 3 end | 15% | 9% (was 7-8%) |
    | #61 Day 1 | 25% | 26-28% (was 18-19%) |
    | #61 Day 2 end | 103 | 88-108 (was about 53) |
    | #50 Day 1 | 26% | 27-31% (was 21-23%) |
    | #50 Day 3 field | 3.6% | 2-3% |
    | #18 Day 3 field | 5.5% | 4-6% (was about 3%) |
    | #46 Day 3 field | about 3.3% | 2-3% (was 1-2%) |
    | #9 Day 1, 12 runs | 48% | 52.5% (was 58-61%) |
    | #42 Day 1, 12 runs | 36% | 41% (was 42-43%) |

  - Controls unchanged: #2 35-36%, #26 17-20%, #89 28-33%.
  - Still off: the Main's Day 2 and 3 keep about three quarters of the real share. Pace past 1.35 barely moves Day 2. #9 and #42 still run a few points high; going faster would mean an implausible 27-28 hands an hour. Bounty notices and the review's bounty section are still unseen in the browser.

**Flights sized like the real ones (December 5, 2026)**: `events.csv` has `flight_entries`, each flight's real 2026 entries from PokerNews ("772;1038;1573;4694" for the Main). They're used as shares: a flight's starters (`TournamentOptions.flightStarters`) and its late entries follow its share. Before this, every flight was the same size, so the Main's Day 2ABC held three quarters of the field instead of about 42%, with 2D the bigger day.
  - Filled for all 21 flighted events (#7, the heads-up bracket, is left out): #1, 11, 18, 19, 22, 34, 35, 46, 47, 50, 57, 63, 72, 81, 82, 86, 87, 88, 89, 93, 95.
  - #1's 1E and 1F are reported only combined (10,262), so they're split 63/37 like #63's.
  - Where a flight's count includes Day 2 entries is unclear (#18, #89, #11, #19), the shares come from the Day 1 counts.
  - The engine uses the sizes only when there is one for each flight; a copy of the options that changes `flights` plays even flights.
  - A wrong count is listed as a problem.
  - Re-simmed: Day 1 and Day 2 shares stay where they were: Main 76-77% and 25-26%, #1 3-4%, #63 6%, #72 8-9%, #86 7-8%, #89 31-32%, #95 14%, #34 Day 3 field 1-2% (real 1.9%).
  - Seen in passing, and the same before this change:
    - The $10K-$25K high rollers #11, #19 and #47 keep 40-66% of entries so far at the end of Day 1, against about 32-50% real.
    - A scaled sim of #87 ends Day 1 at once, because its day ends at 715 players left, a count that `--scale` doesn't shrink.

**All 75 playable events against real Day 1s (December 5, 2026)**: every playable event simmed twice (big fields at `--scale`) against its real 2026 Day 1 survival from PokerNews: players bagged ÷ Day 1 entries, 67 events with a real figure.
  - High rollers and $10,000 championships kept too many players. Two causes:
    - They seat too many entries on Day 1. Real ones seat 58-75% (pros skip Day 1 and buy in as Day 2 starts); arriving evenly put 77-91% there, and fresh late stacks bag easily. Now every event whose registration runs into Day 2, except big flighted fields (2,000+ entries: the Main, #18, #89), takes Day 2 arrivals at three times the Day 1 rate (`LATE_NEXT_DAY_RATE`).
    - They bust faster than the usual pace allows: `think_scale` 0.7 (about 30 hands an hour, as a shot clock and pros give) for #11, 24, 38, 41, 47, 48, 55, 75; 0.9 for #19.
  - `--scale` now shrinks a day that ends at a player count (#87's "F715"), so a scaled #87 no longer ends Day 1 at once. #87 now lands at 15-17% (real 15%).
  - Result, real % / sim % (two seeds; * more than 3 points and 15% off):
    #1 3.9 / 3-4; #2 34 / 33-36; #3 15 / 16; #4 22 / 22-23; #5 17 / 16-18; #6 17.3 / 17-21; #9 48 / 50-53; #10 5 / 6; #11 50.4 / 56-57; #13 7.3 / 7-8; #15 4.4 / 3-4; #16 17.7 / 21-24 *; #19 31.6 / 34-42 *; #21 16 / 16-17; #22 13.7 / 10 *; #23 48.5 / 49-54; #24 27.1 / 28-29; #25 4 / 4-5; #26 16.5 / 17-18; #30 20.6 / 23-24; #32 30 / 28; #33 39 / 37-41; #34 19.1 / 23 *; #35 7.4 / 6; #36 46.3 / 41-47; #38 46 / 51-53; #39 36.8 / 32-34; #40 20 / 19-20; #41 55 / 58-60; #42 36 / 36-41; #43 5.9 / 7; #46 22.5 / 24-26; #47 33.4 / 43-44 *; #48 45.8 / 46-49; #50 26 / 30-31 *; #53 5.8 / 5-8; #55 37 / 40-42; #56 4.6 / 6; #57 5.7 / 3-5; #59 15 / 13-14; #61 25 / 25-28; #62 18 / 17; #63 5.4 / 6; #65 15.7 / 14-16; #68 22.8 / 20-21; #69 22.6 / 20-22; #70 37 / 34-36; #72 7.4 / 8-9; #73 34.2 / 34; #75 48.1 / 47; #76 38 / 40-45; #78 10.7 / 13-14; #79 12.6 / 13-14; #81 5 / 6; #82 76 / 76-77; #85 3.1 / 3-4; #86 7.5 / 7-8; #87 15 / 15-17; #88 3.4 / 3; #89 30 / 31-32; #90 38.9 / 33-37; #93 11.3 / 13-14; #94 36.4 / 33-39; #95 13.5 / 14; #96 18 / 18; #98 6.3 / 7-8; #99 8.1 / 11-12 *.
  - Matched within 3 points (or 15%): 60 of 67. Then the seven, re-simmed on three seeds:
    - #22 $1,500 Big O: now 13-16 (real 13.7). Its real Day 1 played into the money: 294 paid, 294 bagged. Days were `(F215,...)`; now `(F294,10,Winner)`.
    - #16 $1,700 Circuit Championship: 21-23 (real 17.7) on the sheet's 15-level Day 1. Briefly changed to 16 levels; put back (McCade, December 6: levels per day are always the real sheet's). Pace 0.85 gives 19-21, 0.7 gives 15-19. Now pace 0.8 (McCade's call): 18-20, about 19.
    - #19 $25K High Roller: now 26-34, about 30 on average (real 31.6). The real flights kept 31% and 32%. Pace changed from 0.9 to 0.8; it swings by seed in this small field.
    - #50 Millionaire Maker: now 22-28, about 25 on average (real 26). Pace changed from 1.35 to 1.2; the Day 2 end stays at 2-3% (real 3.6%).
    - #34 Colossus: now 21-22 (real 19.1), just over 3 points. All 15 levels are confirmed, and each real flight kept about 19%. Left as is.
    - #47 $25K PLO: 43-44 against 33. Left as sample spread: the real flights differed (1A 26%, 1B 37%), pace doesn't move it, and its PLO siblings match.
    - #99: 11-12 against 8.1. Left as sample spread: the chip math fits a 20-level Day 1.
    - Regression panel unchanged: #2 36-38, #13 7-8, #26 17-18, #32 27-30, #87 16-17.
  - No real Day 1 figure for #29, the bounty super turbos (#31, 44, 84, 100) or #51 (checked by end level before), or the heads-up bracket #7.

**#49 $2,500 Freezeout (December 6, 2026, McCade's blind sheet)**: the sheet was in the PDF without its # sign. 3,500 stack (35,000 real), 100-100 with a 100 ante to start (10-10 here). 40-minute levels on Day 1 and 60-minute levels after; late registration through level 12; days (15, 10, Winner).
  - Rule (McCade): levels per day, level lengths and blinds are always what the real sheet says, never changed to fit results. Tune with pace, arrivals or bot play instead.
  - Real Day 1: 275 bagged of 1,561 entries (17.6%; one PokerNews post says 274). The chip leader's 780,000 was shown as 130 big blinds (6,000, level 16's blind).
  - Sim on 15 levels: 20-23 (about 22) on eight seeds. Pace 0.85 gives 17-22, 0.7 gives 15-17. Now pace 0.8 (McCade's call): 16-20, about 18.
  - Real Day 2 chip leader: Faraz Jaka, 4,470,000.

**#66 $1,000 Tag Team (December 6, 2026)**: two players to an entry, one stack, one seat (`src/game/tagTeam.ts`, fields from `src/players/teams.ts`).
  - Real: 1,375 teams; 20,000 stack (2,000 here); 60-minute levels; late registration 8 levels; days (11, 11, Winner). Day 1 bagged 269 (19.6%); Day 2 ended with 27 teams after level 22. A player may tag in any time they aren't in a hand; each teammate must play a round of blinds before registration closes; buy-in and prize split evenly.
  - Teams: the field draws twice its entries, then pairs them the way real teams form: same country (45%), the strongest partner they can get (17%), someone like them (20%), a friend at random (18%). About 63% of teams share a country.
  - How bot teams switch (`teamPlan`, from the skill and shove-point gap): shifts (1 to 2.5 hours each), an ace who plays most of it (3 to 5 hours, the partner 30 to 60 minutes), a short-stack specialist (goes in under 14 to 22 big blinds, out once deep again), or a swap every orbit or two (25 to 50 minutes). Some wait for the blinds to pass first. A team with a clear star brings them in as closer on the bubble and at the final table. Everyone stays in until they have played their round of blinds, and the other goes in for theirs from 90 minutes before the close; no swaps in the last 10 minutes of a day.
  - Leaderboard: teams by last name, the one playing first, each with their flag ("Pearson / Black"). Click the plate of the teammate behind to open their own card.
  - You: pick your partner before you sit (`PartnerPicker`: your country, strong players, anyone, a name search, or Pick for me). You never get tagged out on your own; tag your partner in from the tag bar under the table (it takes effect at the next hand), and they play an hour to 90 minutes and then hand the seat back at the next big blind. While they play, the hands at your seat are theirs (your stats count only your own hands). Each seat shows two plates, the one in front playing, the partner's peeking out behind.
  - Pace 1.55 (tags and table talk slow every hand): Day 1 18 to 23%, about 20% (real 19.6%); Day 2 ends at 6 to 15 of about 690 at half scale, about 1.6% (real 2.0%). 1.3 gave 15 to 17%, 1.8 gave 23 to 26%.
  - `npx tsx src/cli/tagCheck.ts [seed] [scale]` plays Day 1 and reports tags by reason, team countries and who still owed blinds.

**#83 $1,500 Double Board Bomb Pot PLO, 8-handed (December 6, 2026)**: every hand is a bomb pot: everyone antes, no blinds, no betting before the flop; after the flop the smallest bet is the ante and the most the pot. Two boards, each pot split in half (the odd chip to board 1); one hand can scoop both.
  - Engine: `HandSetup.bombPot` (betting starts on the flop, left of the button), `HandConfig.boards: 2` (`Hand.board2`, dealt card for card with the first), `resolveHand(..., board2)` (`winners2`, `ranks2`). Bots weigh each board as half the pot (equity is the two boards' average, each with the other's cards dead); hand logs carry `board2`.
  - Structure (McCade's ante sheet; the PDF prints none): 2,500 stack (25,000 real); 35 levels of antes, 100 to start (10 here) up to 500,000 (50,000), the same steps as the standard ladder; 40-minute levels on Day 1 (15 levels), 60 after; Day 2 plays to five, Day 3 to a winner. Late registration 9 levels.
  - Simplified: Day 1 is "15 levels or down to 15% of the field, whichever is later"; we play 15 levels. The real Day 1 bagged 13.6%, so 15 levels was the later of the two.
  - Table: the second board sits under the first, a little smaller; the level line reads "Bomb pot · Ante X each · Two boards"; no blind buttons.
  - Bots in bomb pots size pots and stack depth against 2.5 antes (`BOMB_POT_UNIT`), so the 25,000 stack starts about 100 deep. Before, they measured in bare antes (and read every stack as infinitely deep, from a zero small blind): every pot looked like a deep-stack monster, and 8 of 334 Day 1 busts came in the first third of the day. Now about 35.
  - Sim, quarter scale (pace 1.0, as Omaha events play): Day 1 13 to 16%, about 15% (real 13.6%); Day 2 stops at 5, as the sheet says; about 14.5 hands an hour at a full table (16.5 decisions a hand, all after the flop).
  - Entries (fixed December 6): they ran about 14% short (361 against 418 at quarter scale), all from re-entries: the usual share for two re-entries over six hours is 38% of entries, but bomb pots rarely bust anyone early, so only about 29% of the sim's entries were re-entries and too few unique players were seated. Now `re_entry_share` 0.31 in `events.csv` sizes the unique field from the share this event really produces (re-entries come out at about 30.5% of entries). At 0.30, six seeds gave 403 to 475, about 435; 0.31 moves that down about 12, to about 423 (real 418; seeds 4 to 6 gave 383 to 431). Day 1 still 13 to 18% (real 13.6%).

**The six draw events (December 6, 2026)**: #8 $1,500 Badugi, #12 $1,500 NL 2-7 Single Draw, #17 $10K NL 2-7, #58 $1,500 Limit 2-7 Triple Draw, #67 $10K Limit 2-7 Triple Draw, #77 $2,500 Mixed Triple Draw (2-7, A-5, Badugi).
  - Engine (`src/engine/draw.ts`): five cards (Badugi four), no board. A draw is an action (`{ type: "draw", discard }`); the betting state holds who is still to draw, from the button's left, and a fold or check in a draw counts as standing pat. Triple draw bets small, small, big, big (rounds preflop/flop/turn/river in the code); single draw has two rounds. Players all in still draw. When the deck runs short, the discards (and folded hands) are reshuffled. Hands: 2-7 (aces high, straights and flushes count; 7-5-4-3-2 the nuts), A-5 (Razz's low), Badugi (most cards of different suits and ranks, then lowest). Lows go in `result.lows`; hand logs replay draws (variants 27SD, 27TD, A5TD, BADUGI).
  - Bots (`src/bots/drawBot.ts`): what to keep by game and draws left (pat with a 2-7 eight to ten, Badugi J to K; keep cards up to 7 or 8), equity by Monte Carlo against opponents shaped by how many cards they drew, snows by Bluff skill. No-Limit sizing: 2.5 big blinds to open, 3x re-raises, 55-80% pot after the draw, push or fold at 12 big blinds or less; No-Limit re-raises and raises after the draw come lighter than Limit's, so deep stacks do go broke.
  - Specialties: "2-7 Lowball" and "Badugi" badges (`expertise.ts`); a Stud badge makes either more likely. Experts cash about twice as often as the field in the sim.
  - #77 changes game every orbit (one hand per seat) at each table: 2-7, A-5, Badugi (`TournamentOptions.rotation`, `gameAt`). The level line names the game being played.
  - Table: no board; your cards side by side. In a draw, click the cards to throw away (they lift), then Draw N or Stand pat. A badge on each plate shows the cards drawn each time ("2 · 1 · pat"). New cards deal in from the middle. The hand log and viewer name the rounds "Before the draw", "First draw" and so on, and the viewer shows each hand after its draw.
  - Structures from the PDF at 10:1: #8 and #58 35 limit levels (20/30 blinds, limits 30/60, up), 40 minutes for 15 levels, 60 after; #12 35 levels with a big-blind ante; #17 33 levels, 60 minutes then 90; #67 the $10K limit sheet (as #9); #77 35 levels, 40 minutes for 6 levels, 60 after.
  - Real 2026 Day 1 (PokerNews), left of total entries: #8 84 of 554 (15.2%; one counter says 99); #12 96 of 626 (15.3%); #17 58 of 136 on Day 1, 198 in all (29.3%), Day 2 to 13; #58 125 of 657 (19.0%); #67 57 of 176 (32.4%), Day 2 to 11; #77 151 of 508 (29.7%).
  - Pace (think_scale) and sim (several seeds; 0.4 scale for the $1,500 and $2,500 events): #8 0.55, 16-18%, 39 hands an hour; #12 1.1, 15-17%; #17 0.7, 48% of Day 1 entrants (real 43%), Day 2 to 10-17; #58 0.85, 18-21%; #67 0.55, 32-43%, Day 2 to 12-13; #77 0.75, 27-30%.
  - #17's entries (fixed December 6): they ran about 20% short (150 to 160 against 198), because a $10,000 bullet puts players off re-entering: 38% of entries were re-entries against the usual 47% for two. `re_entry_share` 0.38 now gives 190 to 201 entries on four seeds; Day 1 keeps 66 to 78 of 150 to 159 entrants (47%; real 58 of 136, 43%: fewer of the sim's entrants wait for Day 2 than the real 31%), and Day 2 still ends at 10 to 14 (real 13).
  - Still off: #67's Day 1 varies a lot by seed and averages a little slow; its Day 2 is right.

**The 13 rotating mixed events (December 6, 2026)**: #14 Mixed Omaha, #28 $600 Deepstack NLH/PLO, #37 H.O.R.S.E., #45 O8/Stud 8, #52 Nine Game Mix, #54 $10K H.O.R.S.E., #60 $50K Poker Players Championship, #64 $25K PLO/NLH, #71 Mixed Big Bet, #74 Eight Game, #80 $10K Eight Game, #92 T.O.R.S.E., #97 $25K H.O.R.S.E.
  - Rules (2026 structure sheets and the Poker TDA): the games come in the sheet's order, each dealt for a set number of hands at each table, then the next. Hands per game: #14 and #28 8, #52 and #60 7, #71, #74 and #80 6; elsewhere a round (one hand per seat: 8 at an 8-handed table). A table opened later joins the rotation where the room is. Stud has no button: when the rotation reaches stud, the button moves on as if the next hand were a flop game and stays there through the stud games, and the next flop game deals from it.
  - Rotations (`MIXED_EVENTS` in `library.ts`):
    - H.O.R.S.E.: Limit Hold'em, Omaha Hi-Lo, Razz, Stud, Stud Hi-Lo.
    - T.O.R.S.E.: the same with 2-7 Triple Draw in place of Hold'em.
    - O8/Stud 8: Omaha Hi-Lo, Stud Hi-Lo.
    - Mixed Omaha: PLO8, O8, Big O.
    - #28: NLH then PLO.
    - #64: PLO then NLH.
    - Eight Game: NLH, Stud, O8, Razz, PLO, LHE, Stud 8, 2-7 Triple Draw.
    - Nine Game and the PPC: the Eight Game plus NL 2-7 Single Draw.
    - Mixed Big Bet: Big O, NLH, NL 2-7 Single Draw, PLO8, PL Five-Card Double Draw, PLO, PL 2-7 Triple Draw.
  - Structures: the sheet gives each level an amount for each kind of game, all now in `structures.csv` (a `kind` column; 1,038 rows at 10:1):
    - Limit flop and draw games: blinds and limits, no ante.
    - Stud games: an ante, a bring-in and limits.
    - Pot-limit: blinds and a big blind ante.
    - No-limit: the same blinds and an ante of about 1.5 big blinds.
    - Mixed Big Bet: a row for its big-bet draw games.
  - Code: `src/game/mixed.ts` (`kindOf`, `blindsFor`, `rotationGameAt`, `rotationNext`). Each hand in `dealAt` takes its game, betting and amounts from the rotation. A few PDF typos were fixed ("1,,800", "1,0000", "3OO"). The day plans and late registration match the sheets. #54's "4 day event" is a spare day: it plays 10 levels, 10 levels, then down to a winner.
  - Table:
    - The top bar and level clock name the game being dealt, with a badge for the next game ("Razz in 3 hands").
    - Limits, ante or bring-in show for the game being dealt.
    - The Structure screen lists the rotation and gives a column to each kind of game.
    - Quick Tournaments have a Mixed filter.
  - Fields are drawn for every game in the rotation; a specialist's pull is the geometric mean of their pull in each game.
  - Real Day 1 (bagged ÷ total entries, PokerNews 2025) against the sim, with each event's pace (`think_scale`):

    | Event | Real Day 1 | Sim Day 1 | Pace |
    |---|---|---|---|
    | #14 | 21.2% | 21% | 1.0 |
    | #28 | 4.0% | 5% | 1.0 |
    | #37 | 21.9% | 22% | 1.0 |
    | #45 | 34.8% | 36% | 1.0 |
    | #52 | 34.7% | 33–35% | 0.85 |
    | #54 | 36.5% | 37–38% | 0.75 |
    | #60 | 61.1% | 59–61% | 1.25 |
    | #64 | 28.0% | 28–30% | 0.6 |
    | #71 | 22.1% (2025: 101 of 458) | 21–24% | 1.6 |
    | #74 | 19.2% | 17% | 1.0 |
    | #80 | 36.7% | 34% | 1.0 |
    | #92 | 34.4% | 32–34% | 0.6 |
    | #97 | 43.2% | 40–50% | 0.7 |

    At a full table that is about 19 to 32 hands an hour. #97's spread is wide because its field is small (148).
  - Fixed along the way: the draw bot's equity estimate ran out of cards with seven players drawing twice (Mixed Big Bet's Five-Card Double Draw) and crashed. It now stands in a random unseen card, as a dealer reshuffles the discards.
  - Tests (`src/game/mixed.test.ts`): kinds and amounts, rows kept by `extendLevels`, every rotation order and hands per game, each hand's game, betting and amounts in a played PPC, the stud button freeze in H.O.R.S.E., and every mixed event played to a winner with no chips lost.
  - Checked in the browser: #37 (Limit Hold'em into Omaha Hi-Lo into Razz with the stud amounts; the Structure screen matches the sheet), #77 and #71.

**Set aside for now (McCade, December 6, 2026)**:
  - #20 $1,500 Dealer's Choice (7-handed; Wednesday, June 3, 2026 at 2 PM; 3 days) and #27 $10,000 Dealer's Choice Championship (7-handed). Each player in turn picks the game from this list:
    - No-Limit Hold'em; Limit Hold'em; Pot-Limit Hold'em.
    - Razz; 2-7 Razz.
    - Seven Card Stud; Seven Card Stud Hi-Lo 8 or Better; Seven Card Stud Hi-Lo Regular.
    - 4 Card Pot-Limit Omaha; Pot-Limit Omaha Hi-Lo 8 or Better; Big O; Limit Omaha High; Omaha Hi-Lo 8 or Better.
    - Pot-Limit 2-7 Lowball Triple Draw; Limit 2-7 Lowball Triple Draw; Ace to 5 Lowball Triple Draw; No-Limit 2-7 Lowball Draw.
    - Badugi; Badeucy; Badacy.
    - Pot-Limit Five-Card Double Draw High.

    All 21 already deal in Quick Game.
  - #91 $1,500 Pick Your PLO (8-handed; two re-entries; 3 days). Dealer's choice of: PLO; PLO-8; Five Card PLO Hi (single or double board); Big-O.

**McCade's notes, round 1 (December 7, 2026)**:
  - The nuts never folds on the river (`riverNuts` in `skilledBot.ts`); a real A-K on A-K-K-Q-A fold is a test. The live site only gets fixes once they're pushed to `build`.
  - Uncalled chips come back on screen as soon as betting closes (an all-in called for less): the covering stack's chips and stack show the refund and lose the ALL-IN badge before the runout. Side pots sit beside the board (right of it, the burn pile is left), each labelled; the main pot is labelled under the board.
  - A day that ends by levels starts the next day at the level boundary (`newDay`), so its first level has its full time; the last hands' few minutes past the end don't count. Split Day 1 flights keep the furthest table's clock.
  - Your own table change is a big popup ("Table Change", like the end of the day) and holds the next deal until you close it.
  - Event number in the top bar and the leaderboard (title, day, level, blinds); "Everyone I've played against" lists you too.
  - Your result goes into the career (bankroll, stats, hands) as soon as you're out for good: registration closed and none of your entries alive (`heroOutForGood`, `heroFinishes` in `world.ts`), not when the event ends.
  - Event review: a "Your tournament" section first when you played: finish and net, how far you got, peak stack, showdowns, your stack against the average in big blinds hand by hand, how you played (VPIP, PFR, 3-bet, steals, c-bet, aggression, showdown), and your key hands (where you went out, biggest pots won and lost, best hand shown down).
  - #7 heads-up: each Day 1 flight's last first-round match holds its seat open through level 1 (20 minutes, `bracketLateMs`), and the schedule keeps that flight open until then. Taking it starts that match when you sit down. Not your own match (yours starts on time).

**Readiness of the 100 events (December 6, 2026)**: ready to roll: 97 of 100 playable events, the 13 rotating mixed events included (the Main's Day 2 and 3 still run fast). Set aside: #20, #27, #91 (above).

## Players drawn as they come free, Player of the Year, the season sim, rules (December 11, 2026)

**One player, one event at a time** (`src/series/draw.ts`, `src/series/drive.ts`). Fields used to be planned up front, barring each player from every event whose dates overlapped one they were in, so nobody could bust an event and play the next that afternoon. Now each person in an event is drawn only when they're about to sit down (starting players when their flight starts, late registrants at their arrival time), from the players free at that moment, with the same weights as before (`fieldWeights`). The world keeps `busy` (player → the event they're in or booked into) and `freeAt` (when they came out of their last one, in series time). A player is out for good once busted with no re-entry booked, or when the event ends, and is free from their bust's time. A player bagging chips overnight stays busy. The engine holds a late registrant's seat until they're drawn (`drawLate`). The background catcher and skips play every event in step, an hour at a time, furthest behind first; your table's event draws a day ahead (`tableHorizon`). Series started before this (`World.drawn` unset) keep their planned fields.

**Player of the Year** (`src/series/poy.ts`, `src/ui/PlayerOfYear.tsx`): the WSOP's 2026 formula, checked against a published result (the WSOPE Main winner's 1,392 points; the formula gives 1,389):
- points = C × buy-in^(1/4.5) × |ln(place ÷ entries)|^1.7; C = 6 for the win, 4 at the final table, 2 for a cash, 1 otherwise;
- each player's best 15 results count, once per event (best entry);
- every event but the Tag Team (#66). The events open only to some at the real WSOP are open here, renamed (December 11, McCade's call): #3 $500 No-Limit Hold'em (was Industry Employees), #39 $5,000 High Roller NLH 8-handed (Seniors High Roller), #46 $1,000 NLH Championship (Seniors), #61 $1,000 NLH Classic (Super Seniors), #68 $1,000 NLH Showdown (Ladies); they count;
- in heads-up brackets, players out in the same round share the average of those places' points.
The series screen has a strip (the leader, your place) that opens the standings: the top 100, your row, search, each player's results with what counts, and how the points work. Finished events now keep every person's best place and the payouts (`FinalSummary.places`, `prizes`); events finished before this count only your own result. When the series is over, the race goes into the career (`Career.poy`), shown on the Career page. The event review shows your points from that event.
Real 2026 race for comparison (WSOPE and Las Vegas, before Paradise): Deeb 3,410, Kihara 3,388, Foxen 3,381, Liberto 2,827.

**The season sim** (`npm run season-sim -- [--scale=0.05] [--events=1-25] [--workers=N] [--out=file.json]`, `src/cli/seasonSim.ts`): plays the whole series as the game does (draws, releases, the hour-by-hour clock), events in play at the same hour side by side on several cores. Checks: every event finishes; nobody in two events at once (hourly snapshots and each player's stints); chips; bankrolls; entries, prize pools and the level each event ended in against the sheet; events per player; the Player of the Year top 25 against the real race. At scale 0.05 (events 1–25 and 2–25) every check passes, except that at small scale #1's tiny flights can't finish their day (real flights have 1,600+ players).

**How to play** (`src/ui/rulesText.ts`, `src/ui/Rules.tsx`): a page for every game (the basics, then Hold'em, the Omaha games, the Stud games, the draw games, mixed games and Dealer's Choice), written for how this game deals them. From the main menu (How to Play) and the table (Rules), where it opens on the game being dealt and marks the event's games.

**The ladder of celebrations (December 11, 2026, McCade: "getting in the money should feel good, the final table great, a win elite, and Player of the Year really, really rewarding")**. Each step is bigger than the one before, in looks and sound (all sounds synthesised in `sound.ts`; effects in `celebrate.tsx`, none with reduced motion):
- In the money: a green popup, the guaranteed amount counting up, notes and chips falling, a cash register's bell and coins (`sound.money`).
- The final table: a gold popup with a breathing glow, FINAL TABLE in gold foil, the seats arriving one by one, gold confetti from above and both sides, a brass call and a held chord over a cymbal (`sound.finalTable`).
- A win: the whole screen before the results (`ChampionScreen.tsx`): the event's bracelet drops in with your name engraved, CHAMPION in gold foil, the prize counting up, heavy confetti and cannons, a full fanfare with a crash and chips pouring in (`sound.champion`).
- Player of the Year (`PoyCeremony.tsx`), once, when the series ends, and again from the strip or the standings: the top ten counted down from tenth (third and second slower), a drum roll, then the winner with the Player of the Year bracelet (diamonds, blue enamel, the winner's name engraved; `PoyBracelet.tsx`), fireworks, confetti in waves and the grandest fanfare (`sound.playerOfTheYear`). If it's you: "That's you!", more fireworks, a longer finish, and the bracelet in your bracelet case (event bracelets are drawn the same way now, plainer).

## The Lab: deep stats for every game (December 11, 2026)

A new section on both stats pages (User Stats and My career), after "How you played", following the game picker. Everything is worked out from the hand logs already kept (each player's cards, every action with its street, hand strength, price and stack-to-pot), so nothing new is recorded at the table.

- **Results & variance** (any game, or all): running total with an all-in-adjusted line (each all-in with cards to come re-run 80 times from the cards left, worked out in slices in the background and kept); BB (Stud: SB) per 100 with its 95% interval, SD per 100, skew, excess kurtosis, hands needed for the interval to clear zero, all-in luck; a histogram of each hand's result; win rate with 95% intervals by stack depth, players dealt in, position, stage of the tournament and game (groups under 30 hands are left off the charts, kept in their tables).
- **Streets**: how far hands get (dealt, each street, showdown, won), where the chips go (folded or won unopposed on each street, showdowns won and lost), the action mix on each street.
- **Decisions**: the hand-strength spread behind each action on each street (small multiples, zoomed to the game's range), the price-against-strength scatter facing bets with the break-even line, and how often you carried on when well ahead of the price or let go when well behind.
- **Showdowns**: the made hand by the game's own scheme (high hands, lows from 5-low down with pairs, aces and 2-7 straights as "Paired or worse", Badugi grades, the high half of hi-lo) and how often each won.
- **Stud lab**: door card (result a hand, how often played), how live your cards were (opponents' door cards matching your ranks), the bring-in (completed instead, defended after posting, what bring-in hands cost).
- **Draw lab**: cards drawn at each draw, you against the table; results by the first draw.
- **Hi-lo lab** (Omaha Hi-Lo, Stud Hi-Lo, Badeucy, Badacey): scooped, one half, shared, lost.
- **Rivals**: the players you were in the most pots with, the showdowns between you and your result in those pots.

Every chart has hover details and a Table button with its numbers. Charts draw at their real width (readable on a phone and in half-width cards); colours are the dataviz skill's palette checked on the panel colour. Code: `src/career/deepStats.ts` (the sums, 34 tests on bot-played hands from `src/career/demoHands.ts`), `src/ui/charts.tsx`, `src/ui/Lab.tsx`.

- **Good-player markers** (`src/career/markers.ts`): 18 habits measured the same way for every player at your tables (every hand record has every player's actions), game by game: played the hand, raised the first round, opened when folded to, stole from late position, re-raised, folded to a re-raise, played into dead cards (Stud), followed through (continuation bet), folded to one, aggression after the first round, went to showdown, won at showdown, won after the first round, bet the strong hands / bets that were bluffs / calls with weak hands on the last round (by the game's own hand-strength quartiles, so they mean the same in Stud as in Hold'em), stood pat and cards drawn at the first draw. Opponents are rated by the pool's Overall (by name): **strong** is the top fifth of the opponents you've met, **weak** the bottom two fifths. Each marker shows you (95% Wilson interval), strong (with the middle half of strong players' own rates), weak, and where you sit (0 = strong, 1 = weak). "Where to improve" only flags a marker where strong and weak clearly differ (intervals apart) and you clearly differ from strong, at 0.5 or more of the way to weak; "worth a look" where you go past the strong players by 0.75 the other way. A row opens the marker by skill band (under 45 to 75 and up) with your rate across. 9 tests.

Speed: with 5,200 hands the stats page took over 40 seconds to open, nearly all in the scouting report's accuracy measure (each decision re-run against the known hands, 120 run-outs). That now goes to up to four Web Workers (`src/career/equityWorker.ts`) off the page, and every answer is saved (`src/career/equityCache.ts`, gzipped in the big store), so each decision is worked out once, ever, and every hand counts: 2,491 decisions took about 5 seconds the first time and the page stayed usable; the next visit had it ready in 0.7 s. A line under the scouting report shows progress while it runs.

## The full season, run once (December 11, 2026)

`seasonSim.ts` over all 100 events with the drawn-as-they-come-free rules: 374 minutes (it runs on about 1.4 of 16 cores; a faster simulator was offered and put off).

- Checks all pass: every event finished; nobody in two events at once (172,172 stints, 35,319 players); every event ends with one player holding every chip; no bankroll below zero; prize pools paid in full.
- Entries 238,915 against the sheet's 250,200 (95.5%), prize pools 96.8%. Lowest: the mixed events (#45 82%, #77 82%, #71 83%, #14 86%), #97 $25K H.O.R.S.E. 86%, #60 PPC 87%, Colossus 89%; highest 107% (#44, #76, #80, #84, #94).
- End level against the real end: median one level early, 85 of 98 within three levels; worst seven early.
- Players: 35,319 of 50,000 played; 19,016 played 5+, 1,523 played 10+, nobody 20+ (most: 17).
- Player of the Year: 1st 2,345 points (real 2026 race about 3,400: Deeb 3,410, Kihara 3,388, Foxen 3,381), 4th 1,992 (real 2,827, Liberto). The gap is volume: the real leaders play 40 to 60 events and nobody here played more than 17, so the leaders count 7 or 8 cashes, not 15. The next thing to tune is how many events the busiest pros enter (not the structure sheet).

## Who enters what: the pros play everything (December 11, 2026)

The real volume is lopsided. In 2025 Shaun Deeb won Player of the Year after entering 59 live bracelet events (about 111 entries with re-entries, $761,828 in buy-ins, 18 cashes). The rest of that top ten (Glaser, Mizrachi, Kabrhel, Bohlman, Vieira, Rast, Negreanu, Roiter, Zizka) were the same kind of player: high-stakes regulars who play every game. Most of the 250,000 entries come from people who play a handful of events. `src/players/appetite.ts` models this:

- **Tiers by standing.** Standing is 60% Overall, 40% bankroll, plus a little personal leaning.
  - Chasers, the top 100: want 45–65 events.
  - Tour pros, the next 900: 22–40.
  - Grinders, the next 4,000: 10–20.
  - Regulars, the next 15,000: 4–9.
  - Everyone else: 1–3.
- **Appetite pulls players into seats.** When a seat is drawn, a free player's weight (skill, bankroll, game; unchanged) is multiplied by (events wanted − events played)², so a chaser who is free is all but sure to sit down. The world keeps `played` per player.
- **Pros choose events.** They lean to championships, mixed games and $1,500–$10,000 buy-ins, where Player of the Year points come easiest, and mostly skip the $300–$600 mega-fields. This works through `chaseAppeal`; casual players and regulars take events as they come.
- **Field sizes still come from the sheet.** Appetite only changes who fills the seats.

`npx tsx src/cli/volumeSim.ts` checks this in about a minute. It uses the real timetable and the real draw weights, with a model of finishing places in place of the poker. Results:

- Chasers played 46 events on average (10th to 90th percentile 41–52; most 55). Tour pros played 29, grinders 14, regulars 6.
- 1,000 players played 20+, 93 played 40+. The full season run before this change: nobody played more than 17.
- Field makeup:
  - Main Event: all 100 chasers and 900 tour pros.
  - Poker Players Championship: 97 of 108 are chasers or tour pros.
  - Colossus: 18 chasers among 12,515.
  - $300 Gladiators: 8 chasers.
- Player of the Year (model): 1st about 5,000–6,000, 4th about 4,000, 10th about 3,700, 100th about 2,400. All of the top 100 are chasers, tour pros or grinders (about 40 / 57 / 3). Real 2025: 4,194 at the top, 3,639 4th, 2,808 10th.
  - The model runs a little hot because it gives the best players a somewhat higher cash rate than real pros (about 30%).
  - Only a full season run will say where it lands with real poker.
  - The real totals include online events, WSOP Europe and Paradise (the Bahamas), which this game doesn't have yet. A Las Vegas-only race should finish somewhat below the real numbers. The events-played targets don't change: Deeb's 59 were all live Las Vegas bracelet events.

### The full season with appetite (December 12, 2026)

**Speed.** The run took 155 minutes; the one before took 374.
- The cause was in `organise`: it rechecked the waiting entrants after every hand. On a split Day 1, each check rescanned every table's clock, once per waiting entrant. That was about 85% of the Mystery Millions' time.
- Each lane's clock is now worked out once per check. One hour of a flight went from about 40 s to about 8 s. Most of what's left is the bots' real decisions.

**Volume.** Events played per player, and per tier:
- 938 players played 20+ events and 42 played 40+ (before: nobody above 17). The most was 46.

| Tier | Wanted | Played (average) | 10th–90th percentile |
|---|---|---|---|
| Chasers (top 100) | 55.5 | 36.9 | 32–43 |
| Tour pros | 30.9 | 25.1 | |
| Grinders | 15.0 | 12.3 | |
| Regulars | 6.5 | 5.0 | |
| Casual | 1.7 | 0.7 | |

- The chasers fall short because of time, not appetite. Deep runs hold a player for days, and nobody may be in two events at once.
- Real pros reach 50–60 events partly by playing two events at once and by entering late. Here a seat goes to whoever is free when it is drawn.

**Player of the Year.**
- Points: 1st 2,463, 4th 2,150, 10th 1,805, 100th 1,103 (before: 2,345 / 1,992 / 1,399 / 814).
- The leaders played 30–40 events and cashed in 6–12 of them, about 20%. Deeb cashed in 18 of 59 events, about 30%.
- The gap left is the pros' edge (cashes per event), not volume.

**Two bugs the run found, both fixed with tests.**
- **#51 never finished.**
  - A hand-for-hand round took the field to the day's target ("play down to 75") partway through. The tables still owed that round were then not allowed to deal, because the day was "done".
  - But the round's knockouts are placed only once every table has played it, and the day can't end before that, so nothing could move.
  - It hit 3 seeds in 16 for that event. It could have happened in the game too.
  - Now tables finish the round first (`canDeal`).
- **The Main Event paid 1st $49.3 million of an $85.7 million pool (2nd $1.7 million).**
  - Each band's step ratio creeps up by 0.0115 and passed 1 after about 20 bands, so deep bands paid more than the ones above them. The search for 1st's size then jumped past the pool, and 1st took the shortfall.
  - This hit every field big enough for that many bands at a high buy-in (about 6,000 entries at $10,000).
  - The step is now capped at 0.95 (`BAND_RATIO_MAX`), fitted to the real 2025 Main Event. Real: 1st $10M, 2nd $6M, about 450 places at the min cash. Now: $9.1M, $6.1M and 434.

### The chasers, sharpened (December 12, 2026)

McCade asked for one more pass at the top of the race: pre-select the 100, have them late-register and shove wide before late registration closes, and make them better.

- **Who.** Standing is now 85% Overall and 15% bankroll (`SKILL_WEIGHT`). The chasers' median Overall went from 90 to 94.
  - Each tier needs a bankroll that pays for its pace (`minBankroll`): chasers $300,000, tour pros $150,000, grinders $50,000, regulars $15,000.
  - A strong player who is short drops to the next tier they can afford. With skill alone deciding, 13 players went broke in the season run.
- **Re-entry.** Chasers fire again whenever re-entry is open, whatever the buy-in (`chaserReEntrySkills`).
  - Measured, they fired 1.63 buy-ins a re-entry event against about 1.5 for everyone else. Re-entry closing before they bust is the limit, not willingness.
- **Shoving before the close.** A player almost certain to fire again (above 95%: the chasers, and about 4% of the pool) gambles up to twice as hard in the last 20 minutes (`GAMBLE_FIRER`). Everyone else is unchanged, so the other events keep their calibration.
- **Late registration.** Chasers lean to late seats (`lateRegPull`), gently: a strong pull left them idle waiting (38 events against 46 in the model).

**Full season run (before the bankroll requirement):** every event finished, nobody was in two events at once, and the chips were right.

| | Before this pass | After |
|---|---|---|
| Chasers: events | 32.8 | 37.1 |
| Chasers: events cashed | 18.8% | 20.7% |
| POY 1st | 2,463 | 2,924 |
| POY 4th | | 2,018 |
| POY 10th | | 1,756 |
| POY 100th | | 1,124 |

- Real 2026 (with WSOP Europe): about 3,400 at the top, 2,827 4th.
- 1st is now near a Las Vegas-only race. The places below still run low: the best bots cash about 19–21% of their events, against about 30% for the real leaders. Closing that gap would need a bigger edge in the bots' play, not more volume.

## To do (December 7, 2026)

**Soon**
1. The last three events: the Dealer's Choice events (#20, #27, #91, above).
2. More fun visuals.
3. ~~Simulate a whole season and check that everything works, including that no player plays two events at the same time.~~ Built (December 11; above). The full-size run's results to go here.
4. ~~A season-long Player of the Year race.~~ Built (December 11).
5. ~~Rules for every game.~~ Built (December 11).

**Long term**
6. More party games and small side tournaments.
7. New formats, such as bracket play with more than two players at a table.
8. Satellites and other new formats.
9. An achievements list.

**Still open from before**
- McCade checks the estimated entries, prize pools and places paid in `events.csv`, and spot-checks a few structures against the PDF.
- An event-sheet checker command; McCade checks the bounty figures (above), especially the two estimated ones.
- Mobile layout; renaming before anything is public.

## Known gaps

- **Blind structures:** don't tune the current sit-and-go levels further. Once multi-table tournaments are built, McCade will supply real WSOP structures to use instead.

- Dead button: built for multi-table play. Dealing in follows the TDA rule the WSOP uses: a player who has just sat down (moved, a new entry or a re-entry) is dealt in from any seat except between the small blind and the button, where they wait one hand (unless that would leave only two players dealt in). The single-table sit-and-go (`session.ts`) still redraws seats after each bust.
- A dead small blind can make the hand log's position labels off by one for that hand (positions are named from the button).
- Short big blind with a big blind ante: the blind is posted first, then whatever is left goes to the ante. This is the TDA rule and the WSOP's practice; the engine's default (`anteFirst` false) already did this.

- Big fields: a 1,000-player event is playable (`?event=1000`) and was checked in the browser through its first hands and timed in Node at full size (catch-up between hands 0.1–0.3 s). Not yet played start to finish in the browser. The "out on" hands and the history rebuild were fixed in step 14e.
- Career mode known limits: a seat left with no save to return to (for example a new event started on the same browser by another player) is closed as "Left unfinished"; lifetime stats count only hands you were dealt; a resumed hand that was saved mid-hand starts its stat flags over (it may miss one or two of that hand's stat chances).
- Blind levels past the printed sheet are extrapolated (`extendLevels`, marked "est."), not real WSOP levels.
- Special formats each change how a tournament runs, not only its numbers. Not built: heads-up brackets, tag team, shootouts, and a person playing a second flight after busting one.
- Big skips: skipping a whole day while a 10,000+ field is on Day 1 takes many minutes in the browser (the popup shows progress).
- "WSOP" is a trademark: fine for a personal project, matters if this goes public.
