# Game Night Pack

(Shown as "Family Game Night", "Christmas Family Game Night" or "New Year’s Family Game Night", depending on the theme the host picks.)

A party pack for game night. A laptop on the TV hosts, and up to 18 players (plus an audience) join on
their phones and play. The games borrow familiar tabletop *mechanics*, but every name, rule wording, word
list, card and piece of art here is original.

Served at **https://michaelsturrup.com/party-pack/**:

| Page | What it is |
| --- | --- |
| `/party-pack/` | The TV: room code, QR code, lobby, game picker, the games, scores |
| `/party-pack/join/` | The phone controller (the QR code opens it with the room filled in) |

## Themes

The **Theme** drop-down in the lobby (on the TV and on the host's phone) switches the whole evening between **Normal**,
**Christmas** and **New Year's**. The TV remembers it, and a new laptop starts in Normal.

- **Questions, clues and topics** change in the main games, Jeopardy, Family Feud and Wheel of Fortune, and in Pictionary. Each has a
  `normal.json`, `christmas.json` and `newyear.json`. New Year's plays a best-of list of everyday questions in the three main games, and
  New Year's topics in Pictionary.
- **The look** changes everywhere except the ten oldest games: colours, scenery, player icons, team names and game names. The four other newer
  games (Odd One In, Most Likely To, Same Brain, Two-Team Feud) keep their questions.
- **The ending.** Normal and New Year's crown a winner (`src/ui/crown.ts`). Christmas ends with the white elephant picking order.
- **Points** are kept for each theme separately, so switching back finds them again. The family list and drafted teams carry over.

**Type** is in `src/styles/fonts.css`: Alfa Slab One for titles, Barlow for questions and Barlow Semi Condensed for numbers, in every theme.

The theme itself is `src/core/theme.ts`; the looks are `src/styles/themes.css` (Normal, New Year's), `src/styles/festive.css`
(Christmas), `src/ui/festive.ts` and `src/ui/looks.ts`.

## Games

| Game | Mechanic | Players | State |
| --- | --- | --- | --- |
| 🕵️ **Mole Hunt**: everyone gets the same secret place except the mole. Ask questions out loud, accuse (it takes everyone to agree), or as the mole, name the place. | Hidden-role deduction | 3–8 | ✅ |
| 🔊 **Echo Chamber**: everyone but the guesser writes a one-word clue for a secret word; matching clues cancel out. 13 words; get 7 right as a team to win, scored on a "how smart are we" scale. | Co-op word clues | 3–8 | ✅ |
| 🎛️ **Dial In**: the reader gives a clue for a hidden spot on a spectrum; everyone drags a dial on their phone. Ten rounds, or first to 3500 points. | Spectrum guessing | 2–8 | ✅ |
| 🎨 **Swatch Watch**: the cue-giver picks one of four secret colours and clues it in one word, then two. Everyone marks the 32×18 grid (576 colours) on their phone (tap the grid, fine-tune in the zoom). On it 300, next to it 200, two away 100; the cue-giver gets 100 per mark within one cell. Everyone gives the cues twice, in turn. | Colour-grid clues | 3–8 | ✅ |
| 🗂️ **Cover Story**: two teams, 25 words. Code-givers see the key on their phone and give a word + number; their team votes on phones, and most of the team agreeing reveals a word. Find all yours first; the 🔥 Burn word loses on the spot. Winners 1000, plus 50 per word your team found. | Team word association | 4–8 | ✅ |
| 🌶️ **Hot Sauce**: everyone owns 3 mild cups and 1 hot. Stack them face down on your turn, or bid how many cups you can taste. Bids go round until all but one pass. The taster drinks their own stack first, then picks others' top cups. Make it for a win (500; two wins takes the game for +1000). Hit a hot one and lose a cup for good. | Bluff and bid | 3–8 | ✅ |
| 🍱 **Snack Swap**: everyone secretly keeps one snack from their hand and passes the rest, three rounds. 🍕 4 slices = 12, 🌮 most tacos +4, 🍟 tripled by 🥣 dip, 🥨 worth your variety, 🌶️ only pays off at 3+, 🍪 saved for the end. Snack points ×50 go to the scoreboard. Cards and rules live in `src/games/snack/content.json`. | Simultaneous drafting | 3–8 | ✅ |
| ✏️ **Doodle Relay**: everyone gets a secret prompt and draws it on their phone. Books pass along: guess the drawing, draw the guess, and so on (up to 6 steps). Then each book replays on the TV. A guess that matches what was being drawn scores 100 for guesser and drawer; a book that ends back on its prompt scores 100 for everyone in it. Prompts live in `src/games/doodle/content.json`. | Draw-and-guess chain | 3–8 | ✅ |
| 🎲 **Tumble Steps**: everyone gets 4 dice and turns go around one die at a time until everyone is out; flick from your phone (drag back to aim and set power, let go). Dice re-roll every time they tumble down a step and knock each other around. Dice are 3D and really roll: the face they land on comes from how they rolled. The ×4 step is three pockets with holes between them; drop in a hole and the die is out. Dice only ever go down a level: knocks and bounces can't push them back up a step. Once all dice are thrown each die scores face × its step (×1 to ×4); off the end or stuck on the launch pad scores nothing. Board points ×25 to the scoreboard. | Dexterity / physics | 2–8 | ✅ |
| 🧦 **Family Feud** (changes with the theme): three teams and a host. Five stockings (or tiles, or balloons) hide five popular answers. One player from each team faces off. The host reads the question and opens the buzzers, any phone on a team can buzz for whoever is up, and the first right answer wins the stockings for their team, which guesses out loud until it has three strikes (lumps of coal at Christmas). Then each of the other teams gets one guess to steal the pot. Two teams with five players or fewer, or if the host prefers. The teams from Jeopardy carry over. The first question to start after 19 minutes is the last, for double points. | Survey guessing with a host | 2–15 + host | ✅ |
| 🧺 **Wheel of Fortune** (changes with the theme): the wind has blown a phrase off the washing line. Two to four teams (eight people are four pairs) and a host. On your turn, spin the wheel (24 spaces) and call a consonant to fill your pot, or buy a vowel for 200, and keep going until you miss. Solving banks your pot, or 1,000 if that's more, and the other pots are gone. A gust empties your pot, a tangle ends your turn, the magpie raids the biggest other pot, a double doubles yours, and a tailwind forgives a miss. Any other team can **jump in** and solve once a phrase, for −500 if they're wrong. Every third phrase is a **Flurry**: letters blow back one at a time and anyone can buzz, for less the longer it takes. The first phrase to start after 17 minutes is the last, for double: about 21 to 27 minutes in all. | Spin, guess letters, solve, with a host | 4–17 + host | ✅ |
| 🤨 **Odd One In**: everyone reads the same question on a phone, except one player whose question was slightly different, and nobody is told, not even them. They say their answers out loud, then see the question most people had, and the odd one has to talk their way out of it. Everyone votes with a tap: 300 for spotting them; the odd one gets 100 per player fooled, plus 500 if they aren't the clear top vote. The host sees who the odd one is. It ends after the full lap closest to 23 minutes. With nine or more there are up to three teams: one team at a time is on the spot, only the others vote, fooling someone is worth 50, and the odd one's team gets 150 each if they're caught. | Hidden question, group argument, with a host | 3–15 + host | ✅ |
| 👉 **Most Likely To**: everyone secretly picks who fits the prompt best (yourself included). Matching the most popular pick scores 300, or 150 in a tie. With their vote, anyone can secretly bet that they'll be the top pick: right wins 500 (250 in a tie), wrong loses 200, and the TV shows the bets after the votes. The first round to start after 20 minutes is the last, then everyone's record goes on the TV. | Secret vote + bets, with a host | 3–15 + host | ✅ |
| 🧠 **Same Brain**: teams of two (one of three when the number is odd), or up to three big teams with nine or more. Two people go up, the host reads a prompt and counts them in, and both say their answer out loud at once. The host decides if it's the same: 300. Every third round asks “which of you…?” and they point, for 150. The first round to start after 21 minutes is the last, for double points. The winning team gets +500. | Partner matching with a host | 4–15 + host | ✅ |
| 📣 **Two-Team Feud** (“Family Feud” in the other themes): two teams, six hidden answers and a host. One player from each team races to buzz, and the better answer takes the board. That team takes turns out loud; three misses and the other team gets one steal at the pot. Eight questions, the last three worth double. The rankings are the pack's own opinion. | Survey guessing with a host | 4–15 + host | ✅ |
| 🔔 **Jeopardy** (changes with the theme): two or three teams and a host. Pick a clue, the host reads it out, buzz, and say the answer out loud. Right scores the clue; wrong costs half and the other teams can buzz. After about 12 minutes comes Double Jeopardy: six new categories, twice the points, and the team behind picks first. One **Daily Double** hides on the first board and two on the second; the team that finds one bets before seeing the clue and answers alone. They always turn up: if time is nearly out, the next pick is one. After about 23 minutes every team bets on one last clue and writes its answer on paper, 26 to 28 minutes in all. | Quiz with buzzers and a host | 4–15 + host | ✅ |
| 🖍️ **Pictionary**: draw and guess on real poster board with a real marker. The artist secretly picks one of three topics (100, 200 or 300) on their phone, or on the host's. The host starts the clock and taps who guessed it first; that player and the artist both score. The TV never shows the topic until the round is over. Everyone draws equally often, and the game ends after the full lap closest to 25 minutes. **With more than 10 players (or by choice from 4) it's played in two or three teams:** only the artist's own team may guess at first, then the host opens it to steals, and the points go to the team. | Draw and guess on paper, with a host | 3–15 + host | ✅ |
| 🎣 Phish or Legit (bonus): spot the scam email, link or text | Speed quiz | 1–8 | ✅ |

## How to play

1. Open `/party-pack/` on the laptop connected to the TV (⛶ goes full screen).
2. Players scan the QR code, or open `michaelsturrup.com/party-pack/join` and type the room code and a name.
3. The first player to join is the **VIP** 👑. They pick a game and press Start on their phone. The host
   keyboard does the same: <kbd>←</kbd> <kbd>→</kbd> to pick, <kbd>Enter</kbd> to start / skip / continue,
   <kbd>Esc</kbd> twice, or the **⏹ End game** button at the top of the TV (press it twice), stops a game and goes back to the lobby with everyone still in. During a game the VIP has Skip and Menu buttons.
4. After each game the TV shows that game's points and the running total. Continue goes back to the menu;
   nobody has to rejoin.
5. **Playing solo or short-handed?** Add bots with **🤖 Add bot** on the TV or the 🤖 − / + on the VIP's phone.
   Bots play Tumble Steps, Hot Sauce and Snack Swap (marked 🤖); other games simply leave them out.
   A game adds bots by giving its logic a `bot: { wants, move }` (see `src/core/game.ts`).

- **Meet the host.** With a family list, the first game of the evening opens with the host's picture and name on the TV
  (`src/ui/intro.ts`, `src/images/host.webp`). The host starts the game from it. It comes back after 12 hours or after
  **Clear all points**.
- **Sharing phones.** Join on one phone, tap **👥 Add players** and type everyone's names (or just your team's).
  Each name gets its own seat, score and turn. The new games (marked `1+ 📱`) play from one phone for the whole
  table, one phone per team, or any mix. Secret answers get a "Pass the phone to…" cover screen; in Jeopardy
  you buzz by tapping a name. **One phone per team is enough**, and nobody has to be added to it: any phone on a team can buzz, pick, bet, spin and solve for whoever is up, and more phones on the team all work together. Dealt teams each get a phone when there are enough to go round, and the host sees which have none. Only Pictionary's topics stay secret: they go to **the captain's phone** (a teammate's if the captain has none), to pass to the artist. Two or three phones with two or more names each become the teams. The older games still need a phone each and
  leave added names out.
- **Late joiners** become the **audience**: they can play along and vote but don't score. They get a seat at
  the menu if there's room (18 seats). The older games play the first 8 and the rest watch that one.
- **Games with a host.** The seven new games are run from the VIP's phone (the first to join; Settings on the TV can hand it to
  someone else). The host doesn't play. Their phone shows the answers, they tap what people say out loud as right or wrong, and
  nothing moves on until they tap Next. A slip can be undone, and nobody types an answer. Names added on the host's own phone
  work too: for anything secret it says who to pass the phone to, and covers the screen in between. The TV has the same Next
  button along the bottom, with ± Scores, and never shows an answer early. <kbd>Enter</kbd> does nothing there while somebody is being
  judged. If the host's phone dies, ⚙ → *Make host* hands the game to another phone in Jeopardy, Family Feud and
  Pictionary; whoever takes over stops playing, and goes back to their team when the host is handed back. Fifteen people work best as three phones with five
  names each, plus the host's. To write one: `hosted: true` in the logic, and `pad` in the views (`src/core/hosted.ts`).
- **A list of names.** The host joins first, taps **✏️ Type everyone's names** on their phone and types who's playing (one at a time or
  with commas); 👥 on the TV does the same, and so does opening the TV page with `#family=Ann,Bob,Cy` on the end. Anyone who had
  already joined goes on the list too. Everyone on it has a seat straight away; on their phones they tap their name instead of typing (or several names, to share
  a phone), and the person running things taps **I'm the host**. The names and points are kept in that laptop's browser for the evening, through a
  refresh or a new room code, and never go in this repo or a request to the server that serves the page. Phones in the room do get them.
  - **Every night starts without a list.** Twelve hours after anyone last did something, the names, points and teams are cleared the next
    time the TV page opens. 👥 → **Start a new list** does it sooner. Either way, **Use last time's names** brings back just the names.
  - The host (👥 on their phone, or on the TV) can take people out and put them back, add someone, or move them to another team,
    even in the middle of Jeopardy, Family Feud or Pictionary. If it was their turn, a teammate takes over.
  - **Captains draft the teams** (🧢 on the TV or the host's phone). Two or three captains take turns in a snake (1-2-3, 3-2-1), each
    on whichever phone they joined with; the host can pick for any of them, undo or start over, and names can be clicked on the TV.
    Set captains and team names under 🧢, or with `#captains=Ann:The Ants,Bob:The Bees` on the link (after `#family=…`, join it
    with `&`). They last for the evening, like the names. The finished teams play Jeopardy, Family Feud,
    Wheel of Fortune and Pictionary, and people moved with 👥 stay moved. Without a finished draft, each game deals teams as usual (`src/core/draft.ts`).
  - **One evening's points per person**, over Jeopardy, Family Feud, Wheel of Fortune and Pictionary. Each is worth up to 1,000: half is what your team made while you
    were on it, half what you made yourself, each as a share of the best in the room. Rounds you sat out count as a typical score,
    and missing a whole game gets you its middle score (`src/core/ledger.ts`, `src/core/night.ts`).
  - **🏆 Crown the winner** ends a Normal or New Year's evening with a podium and everyone's place. Ties share.
  - **🎁 Picking order** (Christmas) turns the totals into the order for a white elephant, winner first or winner last. Ties go to the best
    single game, then a coin toss that stays put. The host is
    added at the end, outside the scoring.
  - The evening opens with the host's introduction, then the draft, then (at Christmas) the gift exchange explained, then the first game.
    Each slide comes once an evening. The gift exchange is explained again with the picking order. The house rules are at
    the top of `src/ui/elephant.ts`.
  - After a rehearsal, 👥 → **Clear all points** keeps the names. A game stopped early can still be counted.
  - A game joins in by giving its logic `night` (see `src/core/game.ts`).
- **Settings (⚙ on the TV)**: timers (Normal / Relaxed / No timer), profanity filter, sound, kick a player,
  reset scores, new room code. With **No timer**, a step waits for everyone or for Skip.
- **Screens stay on.** The TV page keeps the laptop awake, and phones stay awake during a game (not in low power mode).
- **Kick** asks for a second click. A kicked phone can't rejoin that room.

## How it works

The architecture follows Crokinole's party mode.

- **The host is authoritative.** The TV owns the room, the game state, every timer and all scoring.
  Phones send inputs and draw whatever the host broadcasts. There's no server logic.
- **Realtime:** Supabase Realtime broadcast only, no tables. One channel per room, `partypack:<CODE>`.
  Every message is `{ v, type, from, payload, ts }` (see `src/core/protocol.ts`). The host's `state`
  message carries the public state plus each player's private slice (for example "you picked PHISH");
  secrets like the right answer only go out at the reveal.
- **Room codes** are 4 letters with no I, L, O or U, skip a blocklist of rude words, and the TV checks
  (via Realtime Presence) that nobody else is hosting a code before taking it.
- **Reconnection.** Each phone keeps a random device id per room in `localStorage`, plus the room and name, so
  a refresh or a phone waking up rejoins the same seat by itself. A new phone can take a seat back by joining
  with the same name once the old phone has been quiet for 10 seconds. Phones say hello every 4 seconds and
  show "Lost the TV…" if the host goes quiet.
- **Host refresh.** The TV saves the room and the game to `localStorage` on every change and picks up where it
  left off (same code, same round; timers are stored as deadlines). Use ⚙ → *New room code* to start fresh.
- **Rooms end** when the TV leaves: phones show "The TV has left" after a minute without it, and *New room
  code* closes the room for everyone at once.
- **Offline test mode.** Without the Supabase env vars (`VITE_SUPABASE_URL= npm run dev`) it falls back to
  `BroadcastChannel`, so the TV and the "phones" must be tabs of one browser. Handy for testing on one machine.

```
src/core/protocol.ts   Wire messages, room codes
src/core/room.ts       Players, VIP, audience, rejoin, kick, scores (pure, unit tested)
src/core/game.ts       The game interface, timer presets
src/core/theme.ts      The host's theme: Normal, Christmas or New Year's
src/core/night.ts      The family list, the evening's points and the picking order (unit tested)
src/core/ledger.ts     Who scored what in a team game, and a score out of 1,000 from it (unit tested)
src/core/share.ts       Shared phones: who's on which, dealing teams around them, extra time (unit tested)
src/core/profanity.ts  The name/answer filter
src/games/index.ts     The game list (picker order; `featured: true` keeps a game listed, and games without it stay hidden until "Show more games" is switched on;
                         `isNew: true` adds a NEW label and lists it ahead of the older games;
                         `festive: 'pine' | 'berry'` dresses it in the theme; drop the flag to undress it)
src/games/<game>/      logic.ts (pure state machine), views.ts (TV + phone), content.json
src/host/main.ts       The TV shell: lobby, picker, settings, results, timer ring
src/phone/main.ts      The phone shell: join, reconnect, VIP menu, "Look at the TV!"
src/phone/shared.ts    Runs a phone with several players on it
src/net/               Supabase / BroadcastChannel transport, site-wide presence
src/ui/                Avatars (inline SVG), sound effects (synthesised), helpers
tests/                 Unit tests (vitest)
```

### Adding a game

Implement `GameLogic` from `src/core/game.ts`: `setup`, `onInput`, `tick`, `skip`, `isOver`, `results`,
`publicState`, `privateState`. Keep it pure (no DOM, time comes in as `ctx.now`) and its state plain JSON.
Then write a `host` and a `phone` view (each is `{ key, mount, update }`: it mounts once per key and updates in
place, so typing and animations aren't interrupted), and add it to `src/games/index.ts`.

To let several players share a phone, add `share` to the views: given the state, it says what the shared phone
shows (`ShareStep` in `src/core/game.ts`), such as "pass it round these players" or "show this player's screen".
`tests/share.test.ts` then plays the game through on six phone set-ups and checks its length. Without `share`,
names added to a phone sit the game out.

## Adding content

Each game's prompts live in `src/games/<game>/content.json`, or one file for each theme in the games that change with it. Edit the JSON and push; the build picks it up.

| Game | File | Format |
| --- | --- | --- |
| Mole Hunt | `src/games/mole/content.json` | `places`: `{ "name": "Ice rink", "roles": [6 roles] }`. Each game puts 20 on the board. |
| Echo Chamber | `src/games/echo/content.json` | `words`: plain strings. Pick things people can clue in one word. |
| Dial In | `src/games/dial/content.json` | `spectrums`: `["Mild", "Spicy"]` pairs, left end first. |
| Family Feud | `src/games/stocking/{normal,christmas,newyear}.json` | `questions`: `id`, `q`, `talk` (the talking point afterwards), `p` (the show's points for its top five answers, high to low) and `a`, five answers in the same order, one or two words each. Every question is from the real show, transcribed by fans at [mstiescott.neocities.org](https://mstiescott.neocities.org/); `aired` is its season. If you add your own, leave `aired` out; only real ones say "Asked on the real show". `approved` (Christmas) limits play to those question numbers; empty means all. Each answer is `["What the TV shows", ...other wordings that count]`. Plurals, endings and small typos are handled for you (`src/games/majority/match.ts`). |
| Cover Story | `src/games/cover/content.json` | `words`: short common words, ideally with two meanings. Each game uses 25. |
| Most Likely To | `src/games/most/content.json` | `prompts`: each one finishes “Most likely to…”, up to about 65 characters. A game uses about 10 to 20, never repeating one. |
| Same Brain | `src/games/brain/content.json` | `open`: answers said out loud, best when there are only a few likely answers. `duo`: “Which of you…?” questions, answered by pointing at yourself or your partner. Up to about 75 characters. |
| Swatch Watch | `src/games/swatch/grid.ts` | The grid is generated (no content file). |
| Odd One In | `src/games/oddone/content.json` | `pairs`: `{ "kind": "number" \| "text" \| "who", "a": "…", "b": "…" }`, plus an optional `pre` such as `"$"` for numbers. Either question can be the odd one, so an answer to one should be believable for the other. |
| Two-Team Feud | `src/games/majority/content.json` | `questions`: `id`, `q`, `talk` (the talking point after the round) and `a`, six answers with the most popular first. Each answer is `["What the TV shows", ...other wordings that count]`. Plurals, -ing/-ed endings and small typos are handled for you. |
| Jeopardy | `src/games/halls/{normal,christmas,newyear}.json` | twelve or more `categories` (New Year's has thirty, and a game deals twelve it hasn't played lately), each with `clues` by value (`"100"` to `"500"`): `q`, `a`, `also` (other wordings that count) and an optional `note` (something to argue about, shown with the answer). With only twelve categories, every value needs at least two clues. `finals` holds the last clues. No clue may mention another clue's answer; `npm test` checks. |
| Wheel of Fortune | `src/games/loose/{normal,christmas,newyear}.json` | Categories, each with a list of phrases. Letters, spaces, `'`, `-`, `,` and `?` only, no word (or hyphenated pair) over 14 characters, and no more than four rows on the TV. `npm test` checks. |
| Pictionary | `src/games/poster/{normal,christmas,newyear}.json` | `easy` (100), `medium` (200) and `hard` (300), each a set of kinds (shown on the TV as a hint) with a list of topics, up to 50 characters. A game uses about 15 from each level. |
| Phish or Legit | `src/games/phish/content.json` | See below. |

**Phish or Legit**: each item has

```json
{
  "id": "pl35", "kind": "email", "answer": "phish",
  "from": "Sender <someone@example.com>", "subject": "Subject line",
  "body": "The message text. Use \n for a new line.",
  "context": "Optional background line, e.g. You work at Pinecrest (pinecrest.co).",
  "clues": [{ "text": "example.com", "why": "Why this is a red flag (or why it's fine, for legit ones)." }]
}
```

- `kind` is `email` (from, subject, body), `url` (url, and body = the page title) or `sms` (from, body).
- Every clue's `text` must appear word for word in the message: the TV highlights it on the reveal.
  `npm test` checks this.
- Keep ids unique. Use made-up company names.

## Local development

```bash
npm install
npm run dev        # http://localhost:5173/party-pack/  (phones: /party-pack/join/)
npm test           # unit tests (vitest)
npm run typecheck
npm run build      # type-check + static build into dist/
```

To try it with real phones on your Wi-Fi, run `npm run dev` and open the "Network" address it prints on the
laptop; the QR code then points phones at your laptop.

## Deploying

Same setup as the other games on the site. Every push to `main` runs **Tests**, and when they pass
**Deploy** publishes `dist/` to GitHub Pages (Settings → Pages → Source: GitHub Actions). Because
`sturrupmichael-web.github.io` uses michaelsturrup.com, this repo is served at
`https://michaelsturrup.com/party-pack/`. The Supabase URL and publishable key are in the committed `.env`
(public by design, same project as the rest of the site).
