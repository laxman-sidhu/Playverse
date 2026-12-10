# Playverse sheet tabs: starter rows

This folder only holds starter rows for your Google Sheet. The website never reads these files.
Once your tab is set up, **delete this folder**.

## Add the Auction tab

1. Open your Playverse Google Sheet.
2. **File → Import → Upload**, pick `auctionPeople.csv`, then choose **Insert new sheet(s)**.
3. Rename the new tab, for example `Auction People`.
4. **File → Share → Publish to web**, choose that tab and **Comma-separated values (.csv)**, then **Publish**. Copy the link.
5. Paste the link into `js/config.js` → `sheets` → `auctionPeople`.

| Column | What to put in it |
|---|---|
| ID | A unique code, like `AU102` |
| Name | The person or character, like `Virat Kohli` |
| Image URL | Optional. A direct `https://` link to a picture. Leave it empty and the card shows their initials. |
| Category | `Cricketers`, `Footballers`, `Actors`, `Singers`, `Dancers`, `Superheroes`… The host picks categories in the lobby. |
| Role | Optional, like `Batter`, `Bowler`, `Actress` or `Avenger` |
| Rating | 1 to 100. A team's score is the total of its ratings, so this is what a person is worth at the end. |
| Base Price | The lowest bid allowed, in coins |
| Active | `TRUE`, or `FALSE` to hide the row |

## Tips

- **Cricket auction:** the host ticks only Cricketers and sets the team size to 11.
  - There need to be at least as many people as players × team size, so add more cricketers for bigger groups.
- **Purse size:** the starter base prices suit a purse of 1000 and teams of about 5. For bigger teams, raise the purse.
- **Picture links:**
  - Use pictures you're allowed to use.
  - The link must open the image itself, not a web page.
  - If a link doesn't load, the card falls back to the initials.
