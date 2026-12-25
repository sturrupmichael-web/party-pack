# Game Night Pack

(Shown as "Christmas Family Game Night", with a Christmas main page, while the older games are switched off. See `src/ui/festive.ts`.)

A party pack for game night. A laptop on the TV hosts, and up to 16 players (plus an audience) join on
their phones and play. The games borrow familiar tabletop *mechanics*, but every name, rule wording, word
list, card and piece of art here is original.

Served at **https://michaelsturrup.com/party-pack/**:

| Page | What it is |
| --- | --- |
| `/party-pack/` | The TV: room code, QR code, lobby, game picker, the games, scores |
| `/party-pack/join/` | The phone controller (the QR code opens it with the room filled in) |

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
| 🧦 **Christmas Family Feud**: a Christmas guessing game for two teams, Naughty and Nice. Five stockings hide five popular answers to a “name something…” question. Teams take turns: one player sends the guess, team mates send ideas to their phone. Right scores 5–42 points on the spot; wrong is a lump of coal, and two lumps put a team out of that question. The first question to start after 21 minutes is the last, worth double, and the team behind goes first. Points ×5 go to the scoreboard, plus 500 for the winners. The answers and points are made up, not a real survey. | Team answer guessing | 2–16 | ✅ |
| 🤨 **Odd One In**: everyone answers the same question, except one player whose question was slightly different, and nobody is told, not even them. The answers go up, then the question most people had, and the odd one has to talk their way out of it. Everyone votes: 300 for spotting them; the odd one gets 100 per player fooled, plus 500 if they aren't the clear top vote. Nine rounds, 20–30 minutes. With nine or more there are up to three teams: one team at a time is on the spot, only the others vote, fooling someone is worth 50, and the odd one's team gets 150 each if they're caught. | Hidden question, group argument | 3–16 | ✅ |
| 👉 **Most Likely To**: everyone secretly picks who fits the prompt best (yourself included). Matching the most popular pick scores 300, or 150 in a tie. Whoever got picked has a minute to defend themselves, and earns 200 if the table buys it; tied players argue it's the other one. Runs by the clock: the first round to start after 20 minutes is the last, then everyone's record goes on the TV. | Secret vote + defence | 3–16 | ✅ |
| 🧠 **Same Brain**: teams of two (2v2v2 for six). Partners answer the same prompt in secret and score 300 if they match; every third round asks “which of you two…?” for 150. A pair whose answers differ can press “That counts!” and argue it, and the other teams vote (a tie loses). The VIP can swap partners first; with an odd number, one team of three takes turns sitting out. Runs by the clock: the first round to start after 20 minutes is the last, for double points. The winning pair gets +500. With nine or more there are up to three teams: each round one person is the team's brain and answers in secret, then the rest agree on one guess. | Partner matching | 4–16 | ✅ |
| 📣 **Family Feud**: two teams, nine questions, six hidden answers each, ranked by popularity. One player per team races to name one; the better answer takes the board, and that team fills it in turn by turn. Three misses and the other team huddles (ideas go to the stealer's phone) for one try at the whole pot. The last three questions are worth double; the winners get 500 extra. Runs 20–30 minutes. The rankings are our own opinion, not survey data. | Team ranked guessing | 4–16 | ✅ |
| 🔔 **Christmas Jeopardy**: a Christmas quiz for grown-ups, in two or three teams. Six categories, 100 to 500 points. The team in control picks a clue, then everyone can buzz on their phone; right scores it, wrong costs half (never below zero) and lets the others buzz. If a typed answer was close enough, most of the other players can allow it from their phones. At the end each team bets on one last clue. Runs by the clock, 20–30 minutes: clear the board early and a fresh one is dealt. | Team buzzer quiz | 4–16 | ✅ |
| 🖍️ **Pictionary**: draw and guess on real poster board with a real marker. **Only one phone is used**: type in everyone's names (3–16), then pass it to whoever is drawing. They secretly pick one of three topics (100, 200 or 300), start the 90-second clock and tap who guessed it first; that player and the artist both score. The TV shows the clock and scoreboard, never the topic until the round is over. Everyone draws equally often, and the game ends after the full lap closest to 25 minutes. Names that match a phone in the room also score on the running scoreboard. **With more than 10 names (or by choice from 4) it's played in two or three teams:** artists take turns by team, only their own team may guess for the first 45 of 75 seconds, then any team can steal, and the points go to the team. | Draw and guess on paper | 3–16 | ✅ |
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

- **Sharing phones.** Join on one phone, tap **👥 Add players** and type everyone's names (or just your team's).
  Each name gets its own seat, score and turn. The new games (marked `1+ 📱`) play from one phone for the whole
  table, one phone per team, or any mix. Secret answers get a "Pass the phone to…" cover screen; in Christmas Jeopardy
  you buzz by tapping a name. Two or three phones with two or more names each become the teams. Odd One In plays
  fewer rounds when a phone has to go round, to stay within 30 minutes. The older games still need a phone each and
  leave added names out.
- **Late joiners** become the **audience**: they can play along and vote but don't score. They get a seat at
  the menu if there's room (16 seats). The older games play the first 8 and the rest watch that one.
- **A big group with a host.** Fifteen people work best as three phones with five names each. Somebody who isn't playing can
  run it from the laptop with the **🎤 Host** buttons along the bottom: Next / Time's up, Shuffle teams, ± Scores, and rulings
  (allow or reject a Christmas Jeopardy answer, take back a Family Feud miss, say who guessed a Pictionary drawing, settle a Same Brain argument). Everyone can
  see that screen, so the buttons never give away an answer or a topic. A game gets them by adding `host` to its logic
  (`HostTools` in `src/core/game.ts`).
- **Play-test with 5–6** (next to "Show older games", so only while the pack is in its Christmas look): five or six people play
  by the big group's rules, as a rehearsal. Teams, turns and host buttons match a game with fifteen. It changes Odd One In,
  Same Brain and Pictionary; the other four new games have the same rules at any size. With nine or more it makes no difference.
- **Settings (⚙ on the TV)**: timers (Normal / Relaxed / No timer), profanity filter, sound, kick a player,
  reset scores, new room code. With **No timer**, a step waits for everyone or for Skip.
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
src/core/share.ts       Shared phones: who's on which, dealing teams around them, extra time (unit tested)
src/core/profanity.ts  The name/answer filter
src/games/index.ts     The game list (picker order; `isNew: true` puts a game on top with a NEW label, and games without it stay hidden until "Show older games" is switched on;
                         `festive: 'pine' | 'berry'` gives it the Christmas look in src/styles/festive.css; drop the flag to undress it)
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

Each game's prompts live in `src/games/<game>/content.json`. Edit the JSON and push; the build picks it up.

| Game | File | Format |
| --- | --- | --- |
| Mole Hunt | `src/games/mole/content.json` | `places`: `{ "name": "Ice rink", "roles": [6 roles] }`. Each game puts 20 on the board. |
| Echo Chamber | `src/games/echo/content.json` | `words`: plain strings. Pick things people can clue in one word. |
| Dial In | `src/games/dial/content.json` | `spectrums`: `["Mild", "Spicy"]` pairs, left end first. |
| Christmas Family Feud | `src/games/stocking/content.json` | `questions`: `id`, `q`, `talk` (the talking point afterwards), `p` (points for each answer, high to low, adding up to 100) and `a`, five answers in the same order. Each answer is `["What the TV shows", ...other wordings that count]`. Plurals, endings and small typos are handled for you (`src/games/majority/match.ts`). |
| Cover Story | `src/games/cover/content.json` | `words`: short common words, ideally with two meanings. Each game uses 25. |
| Most Likely To | `src/games/most/content.json` | `prompts`: each one finishes “Most likely to…”, up to about 65 characters. A game uses about 10 to 20, never repeating one. |
| Same Brain | `src/games/brain/content.json` | `open`: typed prompts, best when there are only a few likely answers. `duo`: “Which of you…?” questions, answered by picking yourself or your partner. Up to about 75 characters. |
| Swatch Watch | `src/games/swatch/grid.ts` | The grid is generated (no content file). |
| Odd One In | `src/games/oddone/content.json` | `pairs`: `{ "kind": "number" \| "text" \| "who", "a": "…", "b": "…" }`, plus an optional `pre` such as `"$"` for numbers. Either question can be the odd one, so an answer to one should be believable for the other. |
| Family Feud | `src/games/majority/content.json` | `questions`: `id`, `q`, `talk` (the talking point after the round) and `a`, six answers with the most popular first. Each answer is `["What the TV shows", ...other wordings that count]`. Plurals, -ing/-ed endings and small typos are handled for you. |
| Christmas Jeopardy | `src/games/halls/content.json` | `categories`, each with `clues` by value (`"100"` to `"500"`): `q`, `a`, `also` (other wordings that count) and an optional `note` (something to argue about, shown with the answer). Every value needs at least one clue; five means five boards without a repeat. `finals` holds the last clues. No clue may mention another clue's answer; `npm test` checks. |
| Pictionary | `src/games/poster/content.json` | `easy` (100), `medium` (200) and `hard` (300), each a set of kinds (shown on the TV as a hint) with a list of topics, up to 50 characters. A game uses about 15 from each level. |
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
