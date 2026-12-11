# 🎉 Playverse

**Your friends. Your chaos. Your game.**

Playverse is a website of party games for groups of friends. One person creates a room, everyone else joins on their own phone or laptop with a 6-character code, an invite link or a QR code, and the whole group plays together in real time, on the same couch or on a video call. There are no accounts to create, nothing to download and no ads.

The site is plain HTML, CSS and JavaScript with no build step, and it runs entirely on free services:

| Part | Service | Plan |
|---|---|---|
| Website hosting | GitHub Pages | Free |
| Rooms, votes, scores, chat | Firebase Realtime Database + Anonymous Authentication | Spark (no cost) |
| Game content (questions, dares, words…) | Google Sheets, published as CSV | Free |
| Optional profile photos | Cloudinary | Free plan |
| Photo clean-up | Google Apps Script | Free quotas |

> Never add billing details, never upgrade Firebase to Blaze and never enable Firebase Storage. Everything is designed to stay inside the free tiers.

## Contents

1. [The games](#the-games)
2. [How a game night works](#how-a-game-night-works)
3. [How it works under the hood](#how-it-works-under-the-hood)
4. [Project structure](#project-structure)
5. [Setting it up from scratch](#setting-it-up-from-scratch)
6. [Configuration](#configuration)
7. [Game content in Google Sheets](#game-content-in-google-sheets)
8. [Photos and privacy](#photos-and-privacy)
9. [Security](#security)
10. [Everyday tasks](#everyday-tasks)
11. [Limits](#limits)
12. [Troubleshooting](#troubleshooting)
13. [Credits](#credits)

---

## The games

| Game | Category | Players | The idea | Content |
|---|---|---|---|---|
| 🗳️ Who's More Likely To? | Voting | 2+ | A question appears; everyone votes for the friend who fits it best. | `mostLikely` |
| 🤣 Funniest Answer | Party | 3+ | Everyone answers a question about one player in secret, then votes for the funniest anonymous answer. | `funnyPrompts` |
| 🎡 Wheel of Bad Decisions | Party | 2+ | Players take turns spinning a wheel of tasks and have to do what it lands on. | `wheelTasks` |
| 🎬 Daily Brain Battle: Movie Edition | Trivia | 2+ | Emoji puzzles, clues that get easier, and rapid-fire movie questions. | `movieEmoji`, `movieClues`, `movieRapidFire` |
| 😈 Truth or Dare | Party | 2+ | The player on the spot picks Truth or Dare; everyone else votes on what they get. | `truthDare` |
| 🕵️ Guess the Friend | Deduction | 3+ | Everyone answers prompts in secret, then guesses who wrote each answer. | `guessFriend` |
| 🔥 Roast or Compliment | Party | 3+ | One player sits in the hot seat while everyone else writes a playful roast or a compliment. | `roastCompliment` |
| ⚖️ This or That | Voting | 2+ | Two options, everyone picks one, and the group split is revealed. | `thisOrThat` |
| 🤫 Impostor: Word Edition | Deduction | 3+ | Everyone knows the secret word except the impostor. Give clues, then vote them out. | `impostorWords` |
| 🔤 Name, Place, Animal, Thing | Trivia | 2+ | A random letter appears; fill every column in secret, then a friend checks your answers. | none needed |
| 🎱 Bingo (Housie / Tambola) | Party | 2+ | Everyone gets a card; take turns rolling numbers from 1 to 100 and mark them on your own card. | none needed |
| 🙊 Never Have I Ever | Party | 2+ | Everyone secretly taps "I have" or "Never" and the answers are revealed together. | `neverHaveIEver` |
| 👑 Raja Rani Chor Police | Deduction | 4+ | Everyone gets a secret role; the Police must find the Chor. | none needed |
| 😂 Caption This | Party | 3+ | Everyone writes a caption for the same funny picture, then votes for the funniest. | `captionThis` |
| 🎨 Draw & Guess | Party | 2+ | One player draws a secret word while everyone else races to guess it. | `drawWords` |
| 📖 Build a Story | Party | 2+ | Players take turns adding one sentence each to a ridiculous group story. | `storyIdeas` (optional) |
| 💰 Kaun Banega Crorepati? | Trivia | 2+ | A multiple-choice question appears and everyone races to pick the right answer. | `kbcQuestions` |
| 🔐 Code Breaker | Deduction | 2+ | Everyone cracks the same secret code on their own, with clues after every guess. | none needed |
| 🔨 Auction | Party | 2+ | A live auction: raise the bid step by step to build the best team of cricketers, film stars, singers or superheroes. | `auctionPeople` |
| 🔲 Dots & Boxes | Board | 2+ | Take turns drawing lines between dots; close a box to claim it and go again. | none needed |
| 🔴 Connect Four | Board | 2+ | Drop discs into a 7 × 6 grid; four in a row wins. | none needed |
| 🚢 Battleship | Board | 2+ | Hide your fleet, then take turns firing at the other player's grid. | none needed |

### Scoring

| Game | Points |
|---|---|
| Who's More Likely To? | +1 for voting with the crowd. The host can allow or block voting for yourself. |
| Funniest Answer | +1 for every vote your answer gets, +1 bonus for the funniest answer of the round. You can't vote for yourself. |
| Wheel of Bad Decisions | The host awards +2 when the task is done; skipping can cost 0, 1 or 2 points. |
| Movie Edition | Emoji puzzle 3 · Clues 3, 2 or 1 (fewer clues needed = more points) · Rapid fire 2 · first correct answer +1. Small typos and listed aliases are accepted. |
| Truth or Dare | +1 for answering or doing it; skipping can cost 0, 1 or 2 points. Skipping is always allowed. |
| Guess the Friend | +2 for guessing who wrote an answer; the author gets +1 for every friend they fooled. |
| Roast or Compliment | The host can award ⭐ Best (+2). The hot-seat player can favourite an answer or skip their turn. |
| This or That | +1 for siding with the majority, or with the minority, or no points; the host chooses. |
| Impostor | If the impostor is caught, every crew member who voted for them gets +1. If they escape (a tie counts as escaping), each impostor gets +3. |
| Name, Place, Animal, Thing | Per column: accepted and unique 10 · accepted but the same as someone else's 5 · rejected or blank 0. The checker decides what's accepted. |
| Bingo | First Line +10 · Four Corners +10 · BINGO +25, for whoever marks the pattern first. Ties share the prize. |
| Never Have I Ever | +1 for every "I have", or +1 for every "Never", or just for fun; the host chooses. |
| Raja Rani Chor Police | Raja 1000 · Rani 700 · extra roles their own points. Chor caught: Police 400, Chor 0. Wrong arrest: Chor 400, Police 0. |
| Caption This | The caption with the most votes gets +3. Ties share the prize. You can't vote for your own caption. |
| Draw & Guess | Correct guessers: first +3, second +2, everyone after +1. The drawer gets +1 for every player who guesses the word. |
| Build a Story | No points. The story is the prize. |
| Kaun Banega Crorepati? | The fastest correct answer gets as many points as there are players, the next one less, and so on (5 players: 5, 4, 3, 2, 1). Wrong answers get 0. |
| Code Breaker | The first to crack the code gets as many points as there are players, the next one less, and so on. Not cracked: 0. |
| Auction | The total Rating of your team, plus 1 point for every 1% of your purse you didn't spend. |
| Dots & Boxes | 1 point for every box you claim. |
| Connect Four | Win +3, draw +1 each. |
| Battleship | Sink the whole enemy fleet: +3. |

### Game details

- **Name, Place, Animal, Thing.**
  - **Lobby options:** the host picks the columns (Name · Place · Animal · Thing, optionally Food, Movie, Brand and Job), easy or all letters, the writing time and the checking time.
  - **Writing:** Enter jumps to the next empty box. When every box is filled, Enter hands in the sheet; otherwise tap Done. When the first player finishes, the others can get a short "hurry up" countdown.
  - **Checking:** nothing is judged automatically. Players check each other in a circle (A checks B, B checks C, and the last player checks A) and tick ✓ or ✗ for every answer.
  - **Points:** blank answers score 0, and answers nobody checked count as accepted. Answers that differ only in capitals, accents, spaces, "the" or a plural "s" count as the same.
- **Bingo.**
  - **Lobby options:** the host picks a 3 × 3, 4 × 4 or 5 × 5 card and how to win: as many full lines as the card is wide (lighting up B-I-N-G-O), a full house, or the first full line. Other options: roll only numbers on someone's card (faster), a free centre square, and an auto-roll time for players who wait too long.
  - **Marking:** when a called number is on your card, tap the box to mark it. Every called number is listed below the card, so a missed number can still be marked later. Numbers that haven't been called can't be marked; the box shakes instead.
  - **Prizes:** they go to whoever marks the pattern first.
  - **End of the game:** when every number has been called, there are 20 seconds to mark anything missed.
- **Never Have I Ever.** The host picks the maximum intensity (Mild, Spicy or Wild), the points style and an optional timer.
- **Raja Rani Chor Police.**
  - **Roles:** dealt in secret every round. Raja 1000, Rani 700, Police 400, Chor 0.
  - **The arrest:** the Police is revealed to everyone, picks a suspect and confirms the arrest.
  - **Bigger groups:** with more than 4 players, the host's extra roles are dealt in order. Write them one per line in the lobby with their points, for example `Mantri 800`, `Sipahi 500`, `Hathi 200`. Anyone left over becomes Praja (100).
- **Caption This.**
  - Pictures take turns between meme-worthy faces and unusual situations; the host can pick only one kind.
  - Everyone writes a caption in secret, then votes on the anonymous captions.
  - The host picks the writing time and the voting time.
- **Draw & Guess.**
  - **Choosing:** the drawer gets three secret words and has 15 seconds to pick one; otherwise one is picked at random.
  - **Drawing:** colours, three brush sizes, an eraser, undo and clear. Each round has a new drawer.
  - **Guessing:** wrong guesses appear in the guess list. Correct guesses stay hidden and the player is marked as having guessed it. Small typos still count.
  - **Hints:** letters of the word are revealed at half time and again at three quarters.
  - **Rules:** this game needs the `canvas` section of the database rules.
- **Build a Story.**
  - **Turns:** every round each player adds one sentence, starting with a different player each round. Everyone sees who is writing.
  - **The board:** each new sentence appears under the last one, so the story builds up line by line.
  - **Rounds:** the host sets the number of rounds and the time per sentence. After the last round they can tap "Add one more round" if the story needs it.
  - **The end:** the final screen shows the whole story.
  - **Ideas:** if the `storyIdeas` tab is set up, the first writer sees a random idea to start from.
- **Kaun Banega Crorepati?**
  - Four options, one right answer, one try each. The options are shuffled every time.
  - The host picks the time per question and the difficulty.
- **Code Breaker.**
  - Everyone gets the same secret code (3, 4 or 5 digits) and cracks it on their own.
  - After every guess: 🟢 right digit in the right place, 🟡 right digit in the wrong place. Guesses and clues are private; the others only see how many tries you have used.
  - The host picks the code length, the number of wrong guesses allowed, whether digits can repeat and the time per code. Run out of guesses and you're out for that code.
- **Auction.**
  - Everyone gets the same purse. People from the `auctionPeople` tab come up one at a time with their picture, role, rating and base price.
  - Live bidding: the first bid is the base price, and every bid must beat the current price by at least the bid step (for example +20). Players can also jump straight up (+100, +200 or +400 with a +20 step) or type any higher amount. Everyone sees the current price and who is leading.
  - The host taps 🔨 to start "going once, going twice…". A new bid stops the countdown; otherwise the person is sold to the highest bidder. With no bids, the host marks them unsold.
  - Every team is shown to everyone as the auction goes on.
  - The host picks the team size, the purse, the bid step and the categories (only Cricketers makes it a cricket auction). People come up at random, but the host can queue anyone to come up next, or choose every lot.
  - One round is one whole auction.
- **Dots & Boxes.** Players take turns drawing one line. Closing the fourth side of a box claims it and gives another turn. The host picks the board size (any number from 2 to 30 boxes per side; big boards scroll). Each player's boxes show their own emoji, or a unique symbol when two players share an emoji, and the time per turn; when time runs out, a random line is drawn.
- **Connect Four and Battleship.**
  - These are two-player games. With more people in the room, the host picks how they play:
    - **Everyone at once (default):** one board per pair. Pairings change every round, so everyone meets everyone after N − 1 rounds (N rounds with an odd number of players). With an odd number, one player sits out each round and can watch any board.
    - **One board at a time:** 1 v 2, then 2 v 3, and so on, while everyone else watches.
  - Tabs above the board let anyone switch between boards to watch.
  - If a player leaves the room, the other player wins.
  - The host can set a time per move; a slow player gets a random move.
- **Battleship.**
  - Each player places five ships: pick a ship, tap where it starts, rotate it, or tap Shuffle.
  - Fleets stay secret. Fleets not placed in time are placed at random.
  - Players take turns firing. A hit earns another shot; a miss passes the turn. A sunk ship is shown on the grid in its full shape.
  - Grid: 8 × 8 or 10 × 10.
- **Impostor.** The impostor either knows only the category, or secretly gets a similar decoy word and may not realise they're the impostor. Five or more players can have two impostors.
- **Truth or Dare.** The others vote between three prompts from the deck or "write our own". If "write our own" wins, the player answers every custom prompt.

### Modes for every game

- **🌀 Chaos Mode:** some rounds secretly double all points.
- **🥊 Rivalry Mode:** a bar shows the battle between the top two players.

## How a game night works

1. **Create a room.** Pick a game, a nickname and an emoji avatar (or an optional photo). You become the host.
2. **Invite friends.** Share the invite link, the 6-character room code or the QR code from the lobby.
3. **Get ready.** Players tap "I'm ready". The host picks the rounds, categories, game options and modes, then starts.
4. **Play.** Everyone sees the same screen in real time. A round moves on by itself as soon as everyone is done, and the status strip shows who's still thinking. The host can also reveal, skip or end the game at any time.
5. **Have fun with it.** Send emoji reactions that float up everyone's screen and use the room chat. Timers tick during the last five seconds (the speaker button mutes them).
6. **Finish.** The final screen shows the winner, the leaderboard, session stats and round history. The host can start a rematch, pick another game or end the room.

Good to know:

- If you lose connection, just reopen the link and you'll slot back in.
- If the host is offline for about 35 seconds, the next player automatically becomes host.
- The host can remove players who are taking too long; they can rejoin with the code.
- Players who stay offline for 5 minutes are removed automatically.
- Rooms expire after 24 hours without activity.
- The site has a light theme and a dark "Midnight Arcade" theme (🌙 button in the header).

## How it works under the hood

- **No server of our own.** GitHub Pages serves the static files. All live room state lives in Firebase Realtime Database under `rooms/ROOMCODE/`.
- **Anonymous players.** Each browser signs in anonymously to Firebase and gets a temporary player ID. There's no email, password or phone number. Clearing browser data gives a new ID.
- **The host's browser runs the game.** `js/games.js` contains a shared game engine. Only the host's browser moves the game forward through its phases: `starting → (setup) → play → reveal → final`. Every player's screen simply shows what's in the database, so all screens stay in sync.
- **Hidden information stays hidden.** Private roles, secret words and role cards are stored at `secret/PLAYERID` (only that player can read them). Hidden answers are stored in `hostOnly` (only the host's browser can read them). Private answers are stored in `guesses` until the reveal. The database rules enforce this.
- **Game content comes from Google Sheets.** Each game reads its tab as CSV when it starts. The content is cached for the browser session, so a short outage doesn't stop a game. If a game's tab isn't set up yet, that game can't start.
- **Games are plug-ins.** Each game is one file in `games/` that describes its rules, options and how to make, show and score a round. The engine handles everything else: timers, votes, scores, reactions, chat, history, stats and rematches.
- **Light on connections.** The Firebase SDK only loads when someone creates or joins a room, and the connection closes when they leave. This keeps usage inside the free tier.

## Project structure

```text
Playverse/
├── index.html                  App shell: header, footer, link-preview tags, favicon
├── css/
│   ├── style.css               Base styles, both themes, site pages, home page
│   ├── games.css               Room, lobby, game engine and per-game styles
│   ├── animations.css          Motion (switched off for people who prefer reduced motion)
│   └── responsive.css          Tablet and phone layouts, home carousel
├── js/
│   ├── config.js               All settings: Firebase, sheet links, Cloudinary, limits
│   ├── app.js                  Pages, create/join flows, lobby, game-card photos
│   ├── games.js                Shared game engine and the list of games
│   ├── room.js                 Rooms, presence, host hand-over, ending a room
│   ├── data.js                 Loads and filters sheet content
│   ├── player.js               Profile form, emoji and photo avatars, camera
│   ├── storage.js              Photo resizing and Cloudinary upload
│   ├── chat.js                 In-room chat
│   ├── ui.js                   Toasts, dialogs, avatars, timers, confetti, sounds
│   ├── auth.js, firebase.js, database.js   Firebase sign-in and database access
│   ├── navigation.js           Page router (works on GitHub Pages)
│   ├── qr.js                   Built-in QR code generator for invite links
│   └── utils.js                Small shared helpers
├── games/                      One file per game (22 games)
└── assets/                     Everything that isn't loaded as code
```

| Folder | What's inside |
|---|---|
| `assets/apps-script/` | `Code.gs`, `appsscript.json` and a step-by-step `README.md` for the photo clean-up service |
| `assets/firebase/` | `database.rules.json`, the Firebase security rules to paste into the console |
| `assets/img/` | `favicon.svg`, `apple-touch-icon.png` and `og-image.jpg` (the link-preview image) |
| `assets/README.md` | This file |

## Setting it up from scratch

### 1. Firebase (rooms and players)

1. Create a project at the Firebase console (Spark plan).
2. **Build → Realtime Database → Create database**, in a location near your players.
3. **Build → Authentication → Sign-in method → Anonymous → Enable.**
4. **Realtime Database → Rules:** paste the contents of `assets/firebase/database.rules.json` and click **Publish**.
5. **Project settings → Your apps → Web app:** copy `apiKey`, `authDomain`, `databaseURL`, `projectId` and `appId` into `firebase` in `js/config.js`. This config is not a secret; the rules are what keep the data safe.

### 2. Google Sheet (game content)

Create one Google Sheet with a tab for each game, using the columns in [Game content in Google Sheets](#game-content-in-google-sheets). Publish each tab as CSV (**File → Share → Publish to web → choose the tab → Comma-separated values**) and paste each link into `sheets` in `js/config.js`.

### 3. Cloudinary (optional profile photos)

1. Create a free Cloudinary account and copy the **cloud name** into `cloudinary.cloudName`.
2. **Settings → Upload → Upload presets:** create an **unsigned** preset with no folder prefix and no filename options. Put its name in `cloudinary.uploadPreset`.
3. `cloudinary.rootFolder` is the folder that holds all room photos.

Without Cloudinary the site still works; everyone simply uses emoji avatars.

### 4. Google Apps Script (photo clean-up)

Follow `assets/apps-script/README.md`. You'll create the script, add the Cloudinary API secret as a Script Property, deploy it as a web app, paste its URL into `appsScript.cleanupEndpoint`, and turn on the 6-hourly scheduled clean-up. The API secret lives only in Apps Script.

### 5. GitHub Pages (the website)

1. Push the project to a GitHub repository.
2. **Settings → Pages → Deploy from a branch → main / (root).**
3. The site appears at `https://YOUR-NAME.github.io/REPOSITORY/` after a minute or two.

The link-preview tags in `index.html` (`og:image`, `og:url`, `twitter:image`) must contain the full site address. Update them if the address changes, for example after renaming the repository.

## Configuration

Everything lives in `js/config.js`. Any value left as `YOUR_…` is treated as "not set up", and that feature is switched off gracefully.

| Setting | What it does |
|---|---|
| `firebase` | Firebase web app config (public) |
| `cloudinary.cloudName`, `uploadPreset`, `rootFolder` | Photo uploads. `rootFolder` must match the `ROOT_FOLDER` Script Property in Apps Script. |
| `appsScript.cleanupEndpoint` | Web app URL of the clean-up script (ends in `/exec`) |
| `sheets` | One published CSV link per sheet tab (see below) |
| `appUrl` | Optional fixed base address for invite links. Leave `""` to detect it automatically. |
| `limits` | Player and round limits, timeouts, rate limits and photo size |

If you raise `maxPlayers` (12) or `maxRounds` (30), change the matching numbers in `assets/firebase/database.rules.json` and publish the rules again.

## Game content in Google Sheets

### Rules for every tab

- The **first row is the header**. Column names must match exactly (capitals and spaces don't matter). Column order doesn't matter.
- **ID** is required and must be unique (for example `MLT043`). Rows without an ID are ignored.
- **Active**: leave it blank or write `TRUE` to use the row, or write `FALSE` to hide it without deleting it.
- **Category** is optional. Every category in a tab appears in the lobby, so the host can pick which ones to play.
- **Difficulty**: `Easy`, `Medium` or `Hard`.
- **Intensity**: `Mild`, `Spicy` or `Wild` (`1`, `2` and `3` also work). The host picks the maximum. A blank cell counts as Mild, and an unrecognised word counts as Wild.
- `{player}` in a prompt is replaced with a player's name.
- **Aliases** and **Accepted Answers**: separate several answers with `|`.
- Changes show up within a few minutes. Content is cached for each browser tab, so open a new tab (or reload) to see edits.
- The published sheet is public, so only put game content in it.

### Tabs

| Config key | Game | Columns |
|---|---|---|
| `mostLikely` | Who's More Likely To? | ID, Question, Category, Active |
| `funnyPrompts` | Funniest Answer | ID, Prompt, Category, Active (use `{player}`) |
| `wheelTasks` | Wheel of Bad Decisions | ID, Task, Category, Weight, Active (a higher Weight lands more often; blank = 1) |
| `movieEmoji` | Movie Edition: emoji puzzles | ID, Emoji Clue, Answer, Aliases, Category, Difficulty, Active |
| `movieClues` | Movie Edition: progressive clues | ID, Clue 1, Clue 2, Clue 3, Answer, Aliases, Category, Difficulty, Active |
| `movieRapidFire` | Movie Edition: rapid fire | ID, Question, Accepted Answers, Category, Difficulty, Active |
| `truthDare` | Truth or Dare | ID, Type (`Truth` or `Dare`), Prompt, Category, Intensity, Active (use `{player}`) |
| `guessFriend` | Guess the Friend | ID, Fact, Category, Active (a prompt such as "My most-used emoji is…") |
| `thisOrThat` | This or That | ID, Option A, Option B, Category, Active |
| `impostorWords` | Impostor: Word Edition | ID, Word, Category, Difficulty, Active (decoy mode picks another word from the same category) |
| `roastCompliment` | Roast or Compliment | ID, Type (`Roast` or `Compliment`), Prompt, Category, Active (use `{player}`) |
| `neverHaveIEver` | Never Have I Ever | ID, Prompt, Category, Intensity, Active (write only the part after "Never have I ever") |
| `captionThis` | Caption This | ID, Image URL, Type (`Meme` or `Situation`), Category, Active (the Image URL must start with `https://`) |
| `drawWords` | Draw & Guess | ID, Word, Category, Difficulty, Active |
| `kbcQuestions` | Kaun Banega Crorepati? | ID, Question, Option A, Option B, Option C, Option D, Answer (`A`, `B`, `C` or `D`), Category, Difficulty, Active |
| `storyIdeas` | Build a Story (optional) | ID, Idea, Active (an idea shown to the first writer; leave the link unset to start with a blank page) |
| `auctionPeople` | Auction | ID, Name, Image URL, Category, Role, Rating, Base Price, Active (Rating 1–100 is what a person is worth at the end; Image URL must start with `https://`, and without one the card shows their initials) |

Name, Place, Animal, Thing, Bingo, Raja Rani Chor Police and Code Breaker need no sheet. Build a Story only uses the optional `storyIdeas` tab.

The three movie tabs should use the same category names (for example Bollywood, Hollywood, South Indian, Animated), so the lobby shows one set of categories.

Example rows:

| ID | Prompt | Category | Intensity | Active |
|---|---|---|---|---|
| NHI001 | eaten food that fell on the floor | Food | Mild | TRUE |

| ID | Type | Prompt | Category | Intensity | Active |
|---|---|---|---|---|---|
| TD001 | Truth | What's the last thing you searched on your phone? | Tech | Mild | TRUE |

## Photos and privacy

- Profile photos are optional. Players can always pick an emoji or type any emoji they like.
- Photos are cropped and resized to 400 × 400 in the browser before upload, and stored only in that room's folder: `ROOTFOLDER/rooms/ROOMCODE/`.
- When the host ends a room, the clean-up script deletes that room's photos. Every 6 hours a scheduled run retries failures and removes photos of ended or abandoned rooms, with a 24-hour target.
- Deletion is requested and retried, but it isn't guaranteed to be instant. Cloudinary may keep backups or cached copies under its own policies.
- Playverse never builds a photo gallery, never reuses photos in other rooms and never uses them for advertising.

## Security

- Players sign in anonymously; the Firebase rules decide what each one may read and write.
- Only the host can change settings, run the game, write scores and end the room.
- Players can only write their own profile, votes, private answers, reactions and chat messages.
- In Draw & Guess, only the current drawer can add strokes to the drawing (the `canvas` section of the rules).
- Secret roles are readable only by their owner. Hidden answers are readable only by the host. Room data is readable only by its members. The basic room info (game, status) is readable by anyone signed in who knows the code, so they can join.
- The Cloudinary API secret exists only in Apps Script Script Properties. It's never in the code, the sheet or the database.
- Games run on the host's device, so they aren't cheat-proof. It's a party, not a tournament.

## Everyday tasks

### Edit game content
Edit the Google Sheet. Add a row with a new unique ID, set Active to `FALSE` to hide a row, or type a new Category name to create a category.

### Publish code changes
1. Edit the files locally (for example in a GitHub Desktop clone).
2. In GitHub Desktop: **Commit to main**, then **Push origin**.
3. Wait a minute and hard-refresh the site (Ctrl + F5).

### Change a game card photo
Card photos are listed in `IMAGES` in `js/app.js`. They use Unsplash photo IDs such as `photo-1517457373958-b7bdd4587205`. If a photo fails to load, the card shows a coloured tile with the game's emoji instead.

### Change the favicon or link-preview image
Replace the files in `assets/img/` and keep the same names. The link-preview image should be 1200 × 630. Chat apps cache previews, so share the link with something like `?v=2` added to see a new one.

### Add a new game
1. Create `games/GAME-ID.js`. Follow the module contract at the top of `js/games.js`; the existing games are good templates. The game ID may only use lowercase letters and hyphens.
2. Import it in `js/games.js` and add it to `GAMES`.
3. If it needs content, add a sheet tab, publish it and add its link to `sheets` in `js/config.js`.
4. Optionally add a card photo to `IMAGES` in `js/app.js`.

### Check the photo clean-up
In the Apps Script editor, run `showLog` to see recent clean-ups and the retry queue, or `runCleanupNow` to run one immediately.

## Limits

- Free-tier limits are set by each provider and can change. Firebase Spark allows 100 simultaneous connections. When a limit is reached, the affected feature pauses until it resets.
- Up to 12 players per room and 30 rounds per game.
- One browser can create up to 6 rooms per hour.
- Photos up to 2 MB (JPG, PNG or WebP).
- Rooms expire after 24 hours without activity. Ended rooms can be cleaned out of the database after an hour by the optional janitor (see `assets/apps-script/README.md`).
- Anonymous player IDs reset when a player clears their browser data.

## Troubleshooting

| Problem | Fix |
|---|---|
| Blank page | Don't open `index.html` from your computer. Use the GitHub Pages address. |
| "The server refused that action" | Publish `assets/firebase/database.rules.json` again in the Firebase console. |
| A game says its content couldn't load | Open that tab's CSV link in a browser; it should show plain CSV text. Check the link in `js/config.js`. |
| New sheet rows don't appear | Wait a few minutes, then open the site in a new tab. Content is cached per tab. |
| A category is missing in the lobby | Check the Category column of that tab and that the rows are Active. |
| Raja Rani Chor Police won't start | It needs at least 4 players. |
| Draw & Guess: drawings don't appear | Publish `assets/firebase/database.rules.json` again in the Firebase console. It has a `canvas` section for drawings. |
| Photo upload fails | Check the Cloudinary upload preset: Unsigned, no folder prefix, no filename options. |
| Photos aren't deleted | The `ROOT_FOLDER` Script Property must match `cloudinary.rootFolder`. Run `showLog` in Apps Script. |
| No QR code in the lobby | The invite link is too long for the built-in generator. Share the link instead. |
| The link preview shows no image | `og:image` in `index.html` must be the full `https://` address of `assets/img/og-image.jpg`. Chat apps cache previews; try the link with `?v=2`. |
| The old favicon still shows | Browsers cache favicons. Hard-refresh, or wait a day. |

## Credits

- Game card photos come from Unsplash and are free to use under the Unsplash License.
- Built on Firebase, Google Sheets, Cloudinary, Google Apps Script and GitHub Pages.
