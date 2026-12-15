/**
 * How to play every game the series deals: the basics (hand rankings, the
 * kinds of low, the three betting structures), then a page for each game, as
 * this game deals and bets them (`engine/` and `game/mixed.ts`). Cards are
 * written as "As Kh" (shown as A♠ K♥); `Rules.tsx` draws them.
 */
import type { GameKind } from "../engine/games";

export type RuleFamily = "Basics" | "Hold'em" | "Omaha" | "Stud" | "Draw" | "Mixed" | "Fun" | "Casino";

export interface RuleSection {
  readonly title: string;
  /** Paragraphs; a line starting "- " is a bullet. Cards in [brackets] are drawn as cards. */
  readonly text: readonly string[];
}

export interface RuleTopic {
  readonly id: string;
  readonly name: string;
  readonly family: RuleFamily;
  /** One line: what the game is. */
  readonly short: string;
  readonly sections: readonly RuleSection[];
  /** The best possible hand, as cards. */
  readonly nuts?: string;
}

const HIGH_RANKS = "Hands rank as in Hold'em (see Hand rankings): straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, one pair, high card.";
const LIMIT_BETS = "Limit: every bet and raise is a fixed size, the small bet on the early rounds and the big bet (twice the small) on the later ones, with at most a bet and three raises a round (no cap once only two players are left).";

export const RULES: readonly RuleTopic[] = [
  // ------------------------------------------------------------------ basics
  {
    id: "rankings",
    name: "Hand rankings",
    family: "Basics",
    short: "Which five-card hand beats which, in every game won by the highest hand.",
    sections: [
      {
        title: "From best to worst",
        text: [
          "- Straight flush: five in a row of one suit. The best is the royal flush. [As Ks Qs Js Ts]",
          "- Four of a kind: four cards of one rank. [9c 9d 9h 9s Kd]",
          "- Full house: three of a kind and a pair. [Qh Qd Qc 7s 7h]",
          "- Flush: five of one suit, not in a row. [Ad Jd 8d 6d 2d]",
          "- Straight: five in a row, of mixed suits. The ace can be high (A-K-Q-J-T) or low (5-4-3-2-A, the wheel), but a straight can't go round the corner (Q-K-A-2-3 is not one). [8s 7h 6c 5d 4s]",
          "- Three of a kind. [7c 7d 7s Kh 2c]",
          "- Two pair. [Jh Jc 4d 4s Ac]",
          "- One pair. [Th Ts Ad 8c 3h]",
          "- High card: none of the above. [Ah Qc 9d 6s 3c]",
        ],
      },
      {
        title: "Ties",
        text: [
          "Hands of the same kind are compared by their cards, highest first: a pair of kings beats a pair of queens, and two hands with the same pair are decided by their other cards (the kickers).",
          "Only five cards play, so a sixth or seventh card never breaks a tie. Suits never rank: two hands exactly alike split the pot.",
        ],
      },
    ],
  },
  {
    id: "lows",
    name: "Low hands",
    family: "Basics",
    short: "The games won by the lowest hand, and the low half of the split games.",
    sections: [
      {
        title: "Ace-to-five (Razz, A-5 Triple Draw, the low half of Hi-Lo games)",
        text: [
          "The ace is the lowest card, and straights and flushes don't count against you. The best hand is the wheel. [5h 4c 3d 2s Ac]",
          "Compare two lows from their highest card down: 7-5-4-3-2 beats 8-4-3-2-A (its top card, the 7, is lower), and 8-5-4-3-2 beats 8-6-3-2-A. Pairs are bad: any hand without a pair beats any hand with one.",
          "A hand is named by its top card or two: \"an eight low\", \"a seven-five\".",
        ],
      },
      {
        title: "Eight or better",
        text: [
          "In Omaha Hi-Lo, Big O and Stud Hi-Lo the low half of the pot only goes to an ace-to-five low with five different ranks, all eight or lower (\"8 or better\"). If nobody has one, the best high hand wins the whole pot (it scoops).",
          "Stud Hi-Lo Regular has no qualifier: the best ace-to-five low of any five cards always wins half, even a pair.",
        ],
      },
      {
        title: "Deuce-to-seven (2-7 Single and Triple Draw, 2-7 Razz)",
        text: [
          "The ace is always high, and straights and flushes count against you (as in high poker, a straight or flush is a strong hand, which makes it a bad low). The best hand is 7-5-4-3-2 of mixed suits, \"number one\". [7h 5c 4d 3s 2c]",
          "So 8-6-5-4-3 is fine but 7-6-5-4-3 is a straight, and A-5-4-3-2 is just ace high, a poor hand.",
        ],
      },
      {
        title: "Badugi",
        text: [
          "Four cards. A badugi is four cards of four different suits and four different ranks, and every badugi beats every hand that isn't one. The best is 4-3-2-A of four suits. [4s 3h 2d Ac]",
          "A hand with a pair or two cards of a suit doesn't count all its cards: you keep the most cards that are all different (a three-card hand, then two cards, then one) and the lowest of those. So any badugi beats any three-card hand, and any three-card hand beats any two-card hand.",
          "Badugis (or three-card hands) of the same size compare from the highest card down, as in ace-to-five: 7-4-3-2 beats 7-5-2-A.",
        ],
      },
    ],
  },
  {
    id: "betting",
    name: "Betting",
    family: "Basics",
    short: "No-limit, pot-limit and limit, blinds, antes and side pots.",
    sections: [
      {
        title: "Each round",
        text: [
          "The player to act can fold (give up the hand), check (bet nothing, if nobody has bet), call (match the bet), bet, or raise. A round ends when everyone still in has put in the same amount or is all in.",
          "If everyone but one player folds, that player wins the pot and shows nothing. Otherwise the hand goes to a showdown.",
        ],
      },
      {
        title: "No-limit, pot-limit, limit",
        text: [
          "- No-limit: bet or raise any amount from the minimum (the big blind, or the size of the last raise) up to everything you have in front of you.",
          "- Pot-limit: the most you can raise to is what you'd call plus the pot after your call. A pot-size raise of a bet B into a pot P is to B + (P + 2B) = P + 3B.",
          "- " + LIMIT_BETS,
          "A raise that's at least half a bet in limit, or a full raise in big-bet games, reopens the betting; a short all-in doesn't let those who already acted raise again.",
        ],
      },
      {
        title: "Blinds, antes and the bring-in",
        text: [
          "Flop and draw games have two blinds: the small blind and big blind, posted by the two players left of the button before the cards are dealt. The button moves one seat left each hand.",
          "Most no-limit and pot-limit events add a big blind ante: one ante, paid by the big blind for the whole table. Stud games have no blinds: everyone antes and the lowest card showing (the highest in Razz) brings it in.",
        ],
      },
      {
        title: "All in and side pots",
        text: [
          "You can never be forced out of a hand for lack of chips: put the rest in and you're all in. You can only win from each other player as much as you put in; anything bet beyond that goes into a side pot that only the players who matched it can win.",
          "In a tournament, a player who runs out of chips is out, unless the event allows re-entry and registration is still open.",
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ hold'em
  {
    id: "holdem",
    name: "Texas Hold'em",
    family: "Hold'em",
    short: "Two cards each, five shared on the board: the best five of seven wins.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "The deal",
        text: [
          "Each player gets two cards face down. Then come five face-up cards in the middle, shared by everyone: three at once (the flop), then one (the turn), then one more (the river).",
          "There's a round of betting after the hole cards (pre-flop, starting left of the big blind), after the flop, after the turn and after the river (each starting with the first player still in left of the button).",
        ],
      },
      {
        title: "Winning",
        text: [
          "At the showdown each player makes the best five-card hand from their two cards and the five on the board, using both, one or none of their own. " + HIGH_RANKS,
          "If the board itself is the best hand (\"playing the board\"), everyone still in splits the pot.",
        ],
      },
      {
        title: "Betting",
        text: [
          "No-Limit Hold'em is the series' main game. Pot-Limit Hold'em caps each raise at the size of the pot. In Limit Hold'em the bets are the small bet pre-flop and on the flop, and the big bet on the turn and river.",
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ omaha
  {
    id: "omaha",
    name: "Pot-Limit Omaha",
    family: "Omaha",
    short: "Hold'em with four hole cards, of which you must use exactly two.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "The deal",
        text: ["As Hold'em: blinds, a flop, a turn and a river, and the same four betting rounds, but each player gets four hole cards."],
      },
      {
        title: "Exactly two",
        text: [
          "Your hand must use exactly two of your four hole cards and exactly three of the five board cards. This is the rule that catches new players out:",
          "- Four hearts on the board and one heart in your hand is no flush. You need two hearts of your own.",
          "- With [Ah Ad Ac Ks] and a board of [As 9c 7d 4h 2s], you hold only three aces (two from your hand), not four.",
          "- A board of four to a straight isn't a straight for you unless two of your cards finish it together with three from the board.",
          HIGH_RANKS,
        ],
      },
      {
        title: "Betting",
        text: ["Usually pot-limit (PLO). Limit Omaha, in Dealer's Choice, bets as Limit Hold'em."],
      },
    ],
  },
  {
    id: "omaha5",
    name: "5-Card PLO",
    family: "Omaha",
    short: "Pot-Limit Omaha with five hole cards: still exactly two of them play.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "How it differs",
        text: [
          "Everything is as in Pot-Limit Omaha (exactly two of your cards and three of the board), but each player gets five hole cards, so there are ten ways to choose your two. Hands run bigger: the winning hand is a straight or better far more often.",
        ],
      },
    ],
  },
  {
    id: "omaha8",
    name: "Omaha Hi-Lo",
    family: "Omaha",
    short: "Omaha with the pot split between the best high hand and the best 8-or-better low.",
    sections: [
      {
        title: "Split pots",
        text: [
          "Dealt and bet as Omaha (four hole cards). At the showdown, half the pot goes to the best high hand and half to the best ace-to-five low with five different ranks of eight or lower (see Low hands). If nobody has a qualifying low, the high hand takes it all.",
          "Both hands use exactly two hole cards and three board cards, but they can be different twos: [Ah 2h Kc Kd] can use A-2 for its low and K-K or A-2 for its high.",
          "A low is only possible when the board has three different cards of eight or lower.",
          "Winning both halves is a scoop, the aim of the game. Halves split again when tied: two players with the same low each get a quarter (\"quartered\").",
        ],
      },
      {
        title: "Betting",
        text: [
          "Omaha Hi-Lo (O8) is limit, as Limit Hold'em; Pot-Limit Omaha Hi-Lo (PLO8) is pot-limit.",
          "The best low is the wheel, 5-4-3-2-A, which is also a straight for high.",
        ],
      },
    ],
  },
  {
    id: "bigO",
    name: "Big O",
    family: "Omaha",
    short: "Pot-Limit Omaha Hi-Lo with five hole cards.",
    sections: [
      {
        title: "How it differs",
        text: [
          "Omaha Hi-Lo, pot-limit, with five hole cards. As always in Omaha, both the high and the low hand use exactly two hole cards and three from the board.",
          "Lows come far more often than in four-card Hi-Lo, and with five cards to choose from, a hand that's good both ways is common: scoops win the big pots.",
        ],
      },
    ],
  },
  {
    id: "doubleBoard",
    name: "Double-board PLO",
    family: "Omaha",
    short: "Two boards, each pot split in half: one half for each board.",
    sections: [
      {
        title: "Two boards",
        text: [
          "Two separate boards are dealt (two flops, turns and rivers) and the betting goes as one hand. At the showdown each pot is split in half: one half to the best hand on the top board, one to the best on the bottom.",
          "Your hand on each board is made separately, with exactly two of your hole cards each time (they can be different twos). Win both boards and you scoop.",
          "It comes in four-card and five-card PLO.",
        ],
      },
    ],
  },
  {
    id: "bombPot",
    name: "PLO Double Board Bomb Pot",
    family: "Omaha",
    short: "Every hand: everyone antes, no betting before the flop, two boards.",
    sections: [
      {
        title: "How a hand goes",
        text: [
          "There are no blinds. Every player puts in the ante, and the hand starts on the flop with no pre-flop betting: everyone sees two flops.",
          "Then it's Double-board PLO: betting on the flop, the turn and the river, starting left of the button, and each pot split in half between the best hand on each board, exactly two hole cards for each.",
          "The ante is the smallest bet, and the pot limit applies as usual.",
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ stud
  {
    id: "stud",
    name: "Seven Card Stud",
    family: "Stud",
    short: "Seven cards each, three down and four up, no board: the best five win.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "The deal",
        text: [
          "Everyone antes. Each player gets two cards down and one up (third street). Then one more up card on fourth, fifth and sixth street, and a last card down on seventh (the river). There's a round of betting on each street.",
          "At most eight play at a table. If the deck can't give everyone left a seventh card, one card goes face up in the middle and everyone shares it.",
        ],
      },
      {
        title: "Who acts first",
        text: [
          "On third street the lowest up card must bring it in (a small forced bet), ties going by suit: clubs lowest, then diamonds, hearts, spades. The bring-in can complete to a full small bet instead.",
          "On every later street the best hand showing acts first (pairs and trips count; straights and flushes don't), and can check.",
        ],
      },
      {
        title: "Betting",
        text: [
          "Limit: the small bet on third and fourth street, the big bet on fifth, sixth and seventh. When a player shows a pair on fourth street, anyone may bet the big bet there instead (once someone does, the street's bets are big).",
          "There's no button: position comes from the cards showing, so it changes from street to street.",
        ],
      },
      {
        title: "Winning",
        text: ["The best five of your seven cards wins. " + HIGH_RANKS],
      },
    ],
  },
  {
    id: "stud8",
    name: "Stud Hi-Lo",
    family: "Stud",
    short: "Seven Card Stud with the pot split high and 8-or-better low.",
    sections: [
      {
        title: "How it differs",
        text: [
          "Dealt and bet as Seven Card Stud (the lowest up card brings it in, aces high for that). At the showdown, half the pot to the best high hand of five of your seven cards, half to the best ace-to-five low of five different ranks, eight or lower. No low, and high takes it all.",
          "Your high and low hands can use different cards from your seven.",
          "There's no open-pair rule on fourth street.",
        ],
      },
    ],
  },
  {
    id: "studHL",
    name: "Stud Hi-Lo Regular",
    family: "Stud",
    short: "Stud Hi-Lo with no qualifier: there is always a low half.",
    sections: [
      {
        title: "How it differs",
        text: [
          "As Stud Hi-Lo, but the low half has no eight-or-better rule: the best ace-to-five low of any five of your cards wins half the pot, whatever its cards and even if it has a pair. Every pot is split unless one hand wins both ways.",
        ],
      },
    ],
  },
  {
    id: "razz",
    name: "Razz",
    family: "Stud",
    short: "Seven Card Stud where the lowest hand wins, ace-to-five.",
    nuts: "5h 4c 3d 2s Ac",
    sections: [
      {
        title: "How it differs",
        text: [
          "Dealt and bet as Seven Card Stud, but the best ace-to-five low of five of your seven cards wins the whole pot (see Low hands): aces low, straights and flushes don't count, pairs are bad.",
          "The highest up card brings it in (a king, as the ace is low; ties by suit, spades bringing in first). On later streets the lowest hand showing acts first.",
          "There's no open-pair rule.",
        ],
      },
    ],
  },
  {
    id: "razz27",
    name: "2-7 Razz",
    family: "Stud",
    short: "Razz with deuce-to-seven lows: aces high, straights and flushes count.",
    nuts: "7h 5c 4d 3s 2c",
    sections: [
      {
        title: "How it differs",
        text: [
          "As Razz, but hands are deuce-to-seven lows (see Low hands): the ace is high and straights and flushes count against you. The best hand is 7-5-4-3-2 of mixed suits.",
          "An ace showing is the worst up card, so it brings it in.",
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ draw
  {
    id: "draw27",
    name: "No-Limit 2-7 Single Draw",
    family: "Draw",
    short: "Five cards, one draw, the lowest hand (deuce-to-seven) wins.",
    nuts: "7h 5c 4d 3s 2c",
    sections: [
      {
        title: "The deal",
        text: [
          "Blinds as in Hold'em. Each player gets five cards face down; there's no board. After a round of betting, each player still in throws away any of their cards (or none, \"standing pat\") and is dealt that many new ones, in turn from the left of the button. Then a last round of betting.",
        ],
      },
      {
        title: "Winning",
        text: [
          "The best deuce-to-seven low wins (see Low hands): aces high, straights and flushes count against you. 7-5-4-3-2 of mixed suits is the best hand; any eight or nine low is strong.",
          "How many cards someone draws tells you a lot: a player standing pat has five cards they like (or is bluffing).",
        ],
      },
      {
        title: "Betting",
        text: ["No-limit, as No-Limit Hold'em. The Mixed Big Bet event also has Pot-Limit 2-7 Triple Draw."],
      },
    ],
  },
  {
    id: "triple27",
    name: "2-7 Triple Draw",
    family: "Draw",
    short: "Five cards, three draws, the lowest deuce-to-seven hand wins.",
    nuts: "7h 5c 4d 3s 2c",
    sections: [
      {
        title: "The deal",
        text: [
          "As 2-7 Single Draw, but there are three draws, with a round of betting before the first draw and after each one: four rounds in all.",
          "If the deck runs out during a draw, the cards thrown away earlier are shuffled and dealt from.",
        ],
      },
      {
        title: "Betting",
        text: [
          "Usually limit: the small bet on the first two rounds, the big bet on the last two. The pot-limit version, in Mixed Big Bet, caps each raise at the pot.",
          "The best hand is 7-5-4-3-2 of mixed suits; aces are high and straights and flushes count against you.",
        ],
      },
    ],
  },
  {
    id: "tripleA5",
    name: "A-5 Triple Draw",
    family: "Draw",
    short: "Triple draw lowball with ace-to-five lows: the wheel is the best hand.",
    nuts: "5h 4c 3d 2s Ac",
    sections: [
      {
        title: "How it differs",
        text: [
          "Dealt and bet as 2-7 Triple Draw (limit, three draws), but hands are ace-to-five lows, as in Razz: aces low, straights and flushes don't count. The best hand is the wheel, 5-4-3-2-A.",
        ],
      },
    ],
  },
  {
    id: "badugi",
    name: "Badugi",
    family: "Draw",
    short: "Four cards, three draws: the lowest hand of four different suits and ranks wins.",
    nuts: "4s 3h 2d Ac",
    sections: [
      {
        title: "The deal",
        text: [
          "Blinds as in Hold'em; each player gets four cards. Three draws, with a round of betting before the first and after each one. Limit: the small bet on the first two rounds, the big bet on the last two.",
        ],
      },
      {
        title: "Winning",
        text: [
          "The best Badugi hand wins (see Low hands): four cards of four different suits and four different ranks, aces low, the lower the better. Any badugi beats any three-card hand, which beats any two-card hand.",
          "With [Kh 4c 3c 2d] you have a three-card hand, 4-2 and the king, or 3-2 and the king: the lower of the clubs, the 3, plays, so it's K-3-2.",
        ],
      },
    ],
  },
  {
    id: "badeucy",
    name: "Badeucy",
    family: "Draw",
    short: "Five cards, three draws, the pot split: 2-7 low and Badugi.",
    sections: [
      {
        title: "How it goes",
        text: [
          "Dealt and bet as 2-7 Triple Draw: five cards, three draws, limit. At the showdown the pot is split in half: one half to the best deuce-to-seven low of your five cards, the other to the best Badugi hand of four of them.",
          "Aces are high in both halves, so the deuce is the best card. The best hand both ways is 7-5-4-3-2 of mixed suits with a four-suit badugi in it, such as [7s 5h 4d 3c 2s], whose 5-4-3-2 is a badugi.",
          "Each half has no qualifier: every pot is split unless one hand wins both.",
        ],
      },
    ],
  },
  {
    id: "badacey",
    name: "Badacey",
    family: "Draw",
    short: "Five cards, three draws, the pot split: A-5 low and Badugi.",
    sections: [
      {
        title: "How it goes",
        text: [
          "As Badeucy, but the low half is an ace-to-five low and aces are low in both halves. The best hand for both is the wheel with four suits among the A-2-3-4, such as [5c 4s 3h 2d Ac].",
        ],
      },
    ],
  },
  {
    id: "draw5",
    name: "Five-Card Double Draw",
    family: "Draw",
    short: "Five-card draw for the high hand, with two draws, pot-limit.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "How it goes",
        text: [
          "Blinds as in Hold'em; five cards each, face down. A round of betting, a draw, a round of betting, a second draw, and a last round. The best high hand wins. " + HIGH_RANKS,
          "Pot-limit.",
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ mixed and formats
  {
    id: "mixed",
    name: "Mixed games",
    family: "Mixed",
    short: "H.O.R.S.E., the Eight and Nine Game, the PPC, Mixed Big Bet and more: games in turn.",
    sections: [
      {
        title: "The rotation",
        text: [
          "The games are played in a fixed order, each for a set number of hands at your table (the event's \"games change every 6 / 7 / 8 hands\", or one round of the table), then the next. The Game and Hand tiles on the felt show the game being dealt and how many hands of it are left.",
          "Each level has its own amounts for each kind of game: blinds and limits for the limit flop and draw games, an ante, bring-in and limits for Stud, blinds and a big blind ante for the pot-limit and no-limit games.",
          "Stud has no button. When the rotation goes from a flop or draw game to Stud, the button moves on as for the next hand, waits there through the Stud games, and the next flop game starts from it.",
        ],
      },
      {
        title: "The mixes",
        text: [
          "- H.O.R.S.E.: Limit Hold'em, Omaha Hi-Lo, Razz, Seven Card Stud, Stud Hi-Lo.",
          "- T.O.R.S.E.: 2-7 Triple Draw in Hold'em's place.",
          "- Mixed O.E.: Omaha Hi-Lo and Stud Hi-Lo.",
          "- Mixed Omaha: PLO Hi-Lo, Limit Omaha Hi-Lo, Big O.",
          "- Mixed Triple Draw: 2-7 Triple Draw, A-5 Triple Draw, Badugi.",
          "- Eight Game: No-Limit Hold'em, Stud, Omaha Hi-Lo, Razz, PLO, Limit Hold'em, Stud Hi-Lo, 2-7 Triple Draw.",
          "- Nine Game and the Poker Players Championship: the Eight Game plus No-Limit 2-7 Single Draw.",
          "- Mixed Big Bet: Big O, No-Limit Hold'em, No-Limit 2-7 Single Draw, PLO Hi-Lo, Five-Card Double Draw, PLO, Pot-Limit 2-7 Triple Draw.",
          "- NLH / PLO: No-Limit Hold'em and Pot-Limit Omaha.",
        ],
      },
    ],
  },
  {
    id: "dealersChoice",
    name: "Dealer's Choice",
    family: "Mixed",
    short: "Each player in turn calls the game for an orbit, from a list of twenty.",
    sections: [
      {
        title: "Calling the game",
        text: [
          "The player whose turn it is picks a game from the event's list, and it's played for an orbit: one hand for each player dealt in. Then the choice passes one seat to the left. The DC disc on a player's plate shows who called the game being played.",
          "The list: No-Limit, Pot-Limit and Limit Hold'em; PLO, PLO Hi-Lo, Limit Omaha, Omaha Hi-Lo, Big O; Stud, Stud Hi-Lo, Stud Hi-Lo Regular, Razz; No-Limit 2-7 Single Draw, 2-7 Triple Draw, Pot-Limit 2-7 Triple Draw, A-5 Triple Draw, Badugi, Badeucy, Badacey and Five-Card Double Draw.",
          "Players call the games they play best and their opponents play worst, and change with their stack: short stacks call no-limit games, where an all-in can win the pot.",
        ],
      },
      {
        title: "Pick Your PLO",
        text: ["The same, with PLO games only: four- or five-card PLO on one board or two, PLO Hi-Lo and Big O."],
      },
    ],
  },

  // ------------------------------------------------------------------ fun (Quick Game only)
  {
    id: "shortDeck",
    name: "Short Deck Hold'em",
    family: "Fun",
    short: "Hold'em with the 2s to 5s taken out: 36 cards, antes and a button blind.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "The deck and the deal",
        text: [
          "Every 2, 3, 4 and 5 is out of the deck, leaving 36 cards: six to ace in each suit. The deal is Hold'em's: two cards each, then the flop, the turn and the river.",
        ],
      },
      {
        title: "Antes and the button blind",
        text: [
          "Every player puts in an ante, and only the player on the button posts a blind. There's no small or big blind.",
          "Before the flop the action starts with the player on the button's left, and the button acts last (with the option to raise, like a big blind). After the flop it goes as in Hold'em, starting left of the button.",
        ],
      },
      {
        title: "Hand rankings",
        text: [
          "- A flush beats a full house. With only nine cards of each suit, flushes are harder to make. [Ah Jh 9h 7h 6h] beats [Kc Kd Ks 9c 9d]",
          "- A-6-7-8-9 is a straight, the lowest one (the ace plays low, filling in for the missing 5). A-K-Q-J-T is still the highest. [9s 8h 7c 6d As]",
          "- Everything else ranks as in Hold'em.",
        ],
      },
    ],
  },
  {
    id: "pineapple",
    name: "Crazy Pineapple",
    family: "Fun",
    short: "Hold'em with three hole cards: throw one away after the flop's betting.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "How a hand goes",
        text: [
          "Each player gets three cards face down, and there's a round of betting as in Hold'em. Then the flop comes and there's another round of betting.",
          "Once the flop's betting is over, everyone still in throws one of their three cards away, in turn from the button's left. Nothing comes back: from the turn on it's Hold'em with two cards each.",
          "If players are all-in early, the discard still happens once the flop is out, before the turn is dealt.",
        ],
      },
      {
        title: "Winning",
        text: ["As in Hold'em: the best five of your two cards and the five on the board. " + HIGH_RANKS],
      },
    ],
  },
  {
    id: "watermelon",
    name: "Watermelon",
    family: "Fun",
    short: "Fusion backwards: start with four hole cards, throw one away after the flop's betting and one after the turn's.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "How a hand goes",
        text: [
          "Each player gets four cards face down. There's a round of betting before the flop and another on the flop, as in Hold'em.",
          "Once the flop's betting is over, everyone still in throws one card away (nothing comes back), leaving three. The turn comes, there's a round of betting, and everyone throws another one away, leaving two.",
          "The river is plain Hold'em: two cards each, five on the board.",
        ],
      },
      {
        title: "Winning",
        text: ["The best five of your two cards and the board, using both, one or none of your own, as in Hold'em. " + HIGH_RANKS],
      },
    ],
  },
  {
    id: "fusion",
    name: "Pot-Limit Fusion",
    family: "Fun",
    short: "Starts as Hold'em, finishes as Omaha: a third hole card after the flop, a fourth after the turn.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "How a hand goes",
        text: [
          "Each player gets two cards, and the pre-flop and flop betting go as in Hold'em.",
          "Once the flop's betting is over, everyone still in gets a third hole card with the turn. Once the turn's betting is over, they get a fourth with the river. By the river it's Omaha.",
          "All the betting is pot-limit.",
        ],
      },
      {
        title: "Winning",
        text: ["At the showdown it's Omaha's rule: your best five cards use exactly two of your four hole cards and exactly three from the board. " + HIGH_RANKS],
      },
    ],
  },
  {
    id: "swap",
    name: "Swap Hold'em",
    family: "Fun",
    short: "Hold'em where you can swap either hole card for a new one, once each per hand.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "Swapping",
        text: [
          "It's No-Limit Hold'em, except that on your turn, on any street (pre-flop, flop, turn or river), you can throw your left card away for a new one from the deck, your right card, or both.",
          "Each of the two places can be swapped once a hand. A swap doesn't use your turn: you still check, bet, call, raise or fold after it. Everyone sees that you swapped, but not what you threw away or what you got.",
        ],
      },
      {
        title: "Winning",
        text: ["As in Hold'em: the best five of your two cards and the five on the board. " + HIGH_RANKS],
      },
    ],
  },
  {
    id: "showtime",
    name: "Showtime Hold'em",
    family: "Fun",
    short: "Hold'em where folded hands go face up, for everyone still in to see.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "Folding face up",
        text: [
          "It's No-Limit Hold'em, except that a folded hand isn't mucked: it's turned face up in front of the player, so everyone still in the hand can see those cards are gone.",
          "Everything else (the deal, the betting, the showdown) is Hold'em's.",
        ],
      },
    ],
  },
  {
    id: "holdemDoubleBoard",
    name: "Double Board Hold'em",
    family: "Fun",
    short: "No-Limit Hold'em on two boards, each pot split in half: one half for each board.",
    nuts: "As Ks Qs Js Ts",
    sections: [
      {
        title: "Two boards",
        text: [
          "Two separate boards are dealt (two flops, turns and rivers), and the betting goes as one hand of No-Limit Hold'em.",
          "At the showdown each pot is split in half: one half to the best hand on the top board, one to the best on the bottom. Your hand on each board is the best five of your two cards and that board. Win both and you scoop.",
        ],
      },
    ],
  },
  // ------------------------------------------------------------------ casino
  {
    id: "blackjack",
    name: "Blackjack",
    family: "Casino",
    short: "Beat the dealer: get closer to 21 than the dealer without going over. One deck, and the rules are the player's friends.",
    nuts: "As Kh",
    sections: [
      {
        title: "The table",
        text: [
          "Up to seven players play against the house; the dealer deals and plays the house's hand, and never sits in a seat. In Quick Game everyone sits with 100 bets before every round and bets exactly one.",
          "One deck, shuffled again when fewer than 20 cards are left. The 1st button moves one player to the left each round, and that player is dealt to and acts first.",
        ],
      },
      {
        title: "Counting a hand",
        text: [
          "Cards 2 to 10 count their number, jacks, queens and kings count 10, and an ace counts 11 or 1, whichever is better. A hand with an ace counted as 11 is soft (ace-6 is soft 17); one without is hard.",
          "An ace and a ten-card as your first two cards is a blackjack, and beats any other 21.",
        ],
      },
      {
        title: "The deal",
        text: [
          "Everyone gets two cards face up; the dealer gets one face up and one face down (the hole card).",
          "If the dealer shows an ace, each player may take insurance first: a side bet of up to half the bet that the hole card is a ten. It pays 2 to 1. With a blackjack of your own it's even money: take it and you're paid 1 to 1 whatever the dealer has.",
          "If the dealer shows an ace or a ten, the dealer checks the hole card. With a blackjack, the dealer turns it over at once and the round is over: everyone loses one bet, except a player with a blackjack too (a push).",
        ],
      },
      {
        title: "Your play",
        text: [
          "Hit: take another card. Stand: keep what you have. Go over 21 and you bust and lose at once, even if the dealer busts afterwards.",
          "Double down: on any first two cards (and after splitting), double your bet and take exactly one more card.",
          "Split: two cards of the same value (any two tens count) become two hands, a second bet on the new one, each drawing its own second card. Split again as often as you like, aces included, and play each hand out (split aces can be hit too).",
          "Surrender: on your first two cards, give up half your bet and keep the other half (after the dealer has checked for blackjack).",
          "5-card Charlie: five cards without busting wins at once, paid 1 to 1.",
        ],
      },
      {
        title: "The dealer and the payouts",
        text: [
          "When everyone has played, the dealer turns over the hole card and draws to 16 and stands on every 17, soft 17 included. The dealer has no choices.",
          "Beat the dealer's total (or stand while the dealer busts) and you win 1 to 1. A tie is a push: your bet comes back. A blackjack pays 3 to 2 (a hand made after a split is just 21).",
        ],
      },
      {
        title: "The book",
        text: [
          "For every hand against every dealer up card there is one best play: basic strategy, the book. With these rules the book loses only a few cents per $100 bet. The computer players play it, and now and then slip on the close calls (16 against a 10, soft 18 against a 9, a pair of 9s against a 7). Turn on Show the book play to see it as you play, and your Blackjack stats show every time you left it.",
          "The book never takes insurance: it is a losing bet unless you count cards.",
        ],
      },
      {
        title: "The Blackjack Tournament",
        text: [
          "A Quick Tournament: 10,122 players at $100 each, ten rounds at tables of seven. Every round you start again with the round's chips (1,000 in round 1, up to 10,000 at the final table) and bet any multiple of the round's minimum, up to all your chips: there's no max.",
          "A round is 29 hands. The 1st button moves a seat every hand, so in a full table everyone bets first four times in the first 28. On those hands the bets go down in order from the button, everyone seeing the bets before theirs; then the hand is dealt and played out, player by player in the same order, and the dealer plays and settles before the next hand.",
          "Hand 29 is played in the dark: everyone bets and plays without seeing anyone else's bet or cards, and it's all shown once the dealer is done.",
          "You're out of the round when you can't make the minimum bet. The top three at each table go on (or the last three with chips, if a table gets down to three), plus a few wildcards so the next round's tables fill: the 4th places with the most chips.",
          "Ties for 3rd place, for the last wildcard, or for any place at the final table are settled by sudden death: the tied players play one more hand, each starting from the tied chips, with blind bets and in the dark. Most chips after it wins; level again, they play again.",
          "Everyone knocked out from round 3 on is paid, more each round, and the final table plays for 1st to 7th. You don't need to win your table, just finish in the top three: late in a round, bet for the standings, not the cards.",
        ],
      },
    ],
  },
];

export const RULE_FAMILIES: readonly RuleFamily[] = ["Basics", "Hold'em", "Omaha", "Stud", "Draw", "Mixed", "Fun", "Casino"];

/** The page for the game being dealt (one of the rule topic ids). */
export function ruleIdFor(g: { game?: GameKind; doubleBoard?: boolean; bombPot?: boolean } | null | undefined): string {
  if (!g) return "holdem";
  if (g.bombPot) return "bombPot";
  if (g.doubleBoard) return (g.game ?? "holdem") === "holdem" ? "holdemDoubleBoard" : "doubleBoard";
  const game = g.game ?? "holdem";
  return RULES.some((r) => r.id === game) ? game : "holdem";
}
