# Playverse game sheets

Playverse reads game content from one Google Sheet. Each game has its own tab, published as CSV
(File → Share → Publish to web → choose the tab → Comma-separated values), and the link goes into
`js/config.js` → `sheets`. Keep each header row exactly as shown. Column order can change.

## New tab: Never Have I Ever (config key `neverHaveIEver`)

| Column | Required | Example | Notes |
|---|---|---|---|
| ID | yes | NHI001 | Unique. Rows without an ID are ignored. |
| Prompt | yes | eaten food that fell on the floor | Write the part after "Never have I ever". If you type those words too, they are removed automatically. |
| Category | no | Food | Shows up in the lobby so the host can pick categories. |
| Intensity | no | 1 | 1 = mild, 2 = spicy, 3 = wild. The host picks the maximum. A blank cell is always allowed. |
| Active | no | TRUE | FALSE hides a row without deleting it. |

Quick start:

1. In your Google Sheet choose File → Import → Upload, pick `sheets/never-have-i-ever.csv` and choose "Insert new sheet(s)".
2. Rename the new tab to "Never Have I Ever".
3. Publish that tab as CSV and paste the link into `js/config.js`:

       neverHaveIEver: "https://docs.google.com/spreadsheets/d/e/.../pub?gid=...&single=true&output=csv"

Until you do this, the game uses the same statements built into `games/never-have-i-ever.js`,
so it works straight away.

## Name, Place, Animal, Thing and Bingo (Housie)

These two games need no sheet.

- Name, Place, Animal, Thing makes a random letter each round. The host picks the columns
  (classic 4, + Food & Movie, or + Food, Movie, Brand & Job) and the timers in the lobby.
- Bingo makes a fresh card for every player each game, and every roll is a random number from 1 to 100.
  The host picks the card size (3 × 3, 4 × 4 or 5 × 5), how to win, and the auto-roll time in the lobby.
