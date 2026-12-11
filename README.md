# Chess Wrapped

A Spotify-Wrapped-style year in review for any **Chess.com** or **Lichess** player. Type a username, pick a year, and get a story you tap through, a full report, and a share image.

It is a static site. Everything runs in your browser against the two sites' public APIs: no server, no API keys, no account, nothing stored. The published copy also has a cookie-free visit counter ([below](#visit-counter)).

## What you get

**The story** (tap through, like Instagram or Spotify stories):

- Games, hours and days played, moves made, pieces captured, checks given, different opponents
- Your main format and time control
- Rating journey for every time control: peak, low, biggest climb and slide, performance rating, all-time best, and your Lichess percentile
- Busiest month and your best performance month on a calendar of every day, your longest daily streak
- Best and worst day (rating gained or lost across all time controls)
- When you play, when you win, and which part of the day your rating is made or lost in
- Win / draw / loss, by colour, and how games ended (mate, flag, resignation)
- Top opponents, your nemesis and your favourite opponent, with their profile pictures (or initials and Lichess flair) and titles; hover a face for the name, click it for the profile. The rivalry card replays your nemesis's best win over you
- Openings on the board: the main line you actually reach as White and Black, and what each one gained or cost in rating points
- Around the world: how many countries you beat players from, a country leaderboard, your best and toughest crowds, and titled players you beat
- Win and loss streaks (with everyone you beat on the way and the rating you climbed), biggest upset, comeback, fastest mate, each replayed move by move
- A checkmate gallery: every mate classified (back rank, smothered, discovered, double check, by promotion, en passant, castling) with where the kings fell
- Time scrambles, flags, clock left in wins and losses
- En passant, promotions, castling, how far your king walked, and how you do once the queens come off
- Accuracy, plus blunders, mistakes and average centipawn loss on Lichess games that were analysed
- Sessions, and what happens after a win or a loss
- A chess personality with a % match, the number that earned it, and how close you came to every other title; plus coach notes with the board positions they talk about
- A style map: where you sit on two axes (steady to wild, deep to fast) among Lichess players at your level, and which famous players' online games come closest to yours

**Sound.** The story has its own soundtrack and sound effects: a wooden click for each move, a heavier one for captures, a chime for checkmate. All of it is synthesized in the browser with the Web Audio API (an original loop in A minor, no audio files, nothing to license). It starts with your first tap or key press, as browsers require; the speaker button or **M** turns it off, and that choice is remembered.

**The full report** puts all of it on one page: hoverable charts with a table view for each, heatmaps of where kings were mated, the openings as boards, and a "Games of the year" gallery.

**Board replays and GIFs.** Every featured game (biggest upset, highest-rated win, comeback, prettiest and fastest mate, cleanest win, longest game, king walk, the one that got away) plays back on a board you can step through with the arrow keys. **Save GIF** turns any of them into an animated GIF in the browser (about 15 to 30 seconds, a few hundred KB), ready to post.

**The share image** is a 1080×1920 PNG made in the browser, with your stats, your picture and the final position of your best game.

### What it cannot count: brilliant moves

Chess.com's "Brilliant", "Great" and "Blunder" labels come from its own Game Review engine. They are not in the public API, so no outside tool can read them. Working them out again would mean running an engine on every move of every game, which takes minutes per game in a browser and hours for a year of bullet. So this site sticks to what it can count exactly from the moves and ratings. Lichess does publish its engine's blunder, mistake and inaccuracy counts for games that were analysed, and those are shown.

### Coach notes are careful on purpose

The notes are rules over your numbers, and they only appear when the sample is large and the gap is unlikely to be noise (a two-proportion z-test). They describe patterns, not causes. Two details that keep them honest:

- **Matchmaking is accounted for.** A win earns a tougher opponent and a loss an easier one, so raw "win rate after a loss" misleads. Tilt is judged against your Elo-expected score and your actual rating change.
- **Trades are not "being up material".** An advantage only counts when it survives the opponent's reply.

### The style map, and how it is measured

Two axes, each the average of habits that can be counted from moves and clocks without an engine:

- **Steady to Wild:** checks per move, wins by checkmate, gambits you played (a named gambit where you were down material early), kings castled on opposite sides (half weight); pulling the other way, queens traded by move 25 and draws.
- **Deep to Fast:** how fast your time controls are; pulling the other way, the share of your clock used by move 10 (measured from your first clock reading, so a Lichess berserk does not count as thinking, and left out in UltraBullet and 30-second games). Wins on time and time scrambles are left off this axis on purpose: they depend as much on the opponent, and on arena berserk, as on you. They still feed the Clock Assassin title.

Each habit is compared with Lichess players of the same time control and rating band (200-point bands from under 1200 to 2600+), from a sample of 689,833 rated games (November 2026) in the [Lichess open database](https://database.lichess.org/), which is CC0. `tools/build-style-ref.mjs` builds those tables into `js/style-ref.js` with the same code the site runs. With few games your numbers are pulled toward the average (empirical-Bayes shrinkage), so a short year does not land in a corner. Chess.com ratings are converted to Lichess roughly. The four corners are the Firestarter (wild and fast), the Romantic (wild and deep), the Hustler (steady and fast) and the Strategist (steady and deep), with the Balanced Player in the middle.

**Famous players.** `js/pros.js` holds summed numbers (no games) for a list of grandmasters and streamers, built from their own public online games of the year with `tools/pros.html`. Open that page in a normal browser and press the button: it downloads one request at a time with a pause between them, then saves the file. Each famous player is placed with the same tables against their own rating band, so the map compares style, not strength. "Closer than 72% of players at your level" means 72% of players at your level sit farther from that player on the map than you do, and matches are ranked by that share. Accounts are the ones Chess.com itself links from its famous-player pages (chess.com/players/…); the few without such a page are used only when the profile confirms the person (real name, a verified title, the verified badge, or their own stream channel). Anyone with fewer than 100 rated games in the year is topped up with the year before. The list keeps to adults and leaves out anyone whose inclusion could read as comment on a fair-play dispute. On the map each player is a small face: their own Chess.com profile picture, fetched live by your browser (never stored in this repository), or their initials when there is none (Lichess has no pictures). Hover or tap a face for the name, style and how close it sits to you. A match implies no endorsement or affiliation. Anyone listed who would rather not be can open an issue and will be removed. Until `js/pros.js` is built the map shows you alone.

## Use it

Open the hosted page, or run it locally (below). You can link straight to a player:

```
index.html?site=chesscom&user=SomeName&year=2026
index.html?site=lichess&user=SomeName&year=2026
```

## Run it locally

No build step and no dependencies. Either open `index.html` in a browser, or serve the folder:

```
python -m http.server 8000
# then open http://localhost:8000
```

## Host it on GitHub Pages

Push the repo, then **Settings → Pages → Deploy from a branch → `main` / root**. The page links back to its own repository automatically when it is served from `*.github.io`.

### Visit counter

The published copy counts visits with [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/): no cookies and no fingerprinting. Each visit sends Cloudflare the page path (without the `?site=…&user=…` part, which Cloudflare's script strips before sending), the site the visitor came from, the browser and system versions, and page-speed timings. It never sees a chess username or any game. The page sends only its own address, `https://reggie-reuss.github.io/`, as the referrer with every request (`<meta name="referrer" content="strict-origin">`), because Cloudflare refuses reports that carry none. Ad blockers often block the counter, so its numbers run low.

The snippet at the end of `<head>` in `index.html` runs only on `reggie-reuss.github.io`, so your fork or local copy sends nothing. To count your own visits, add your site in Cloudflare (Web Analytics → Add a site) and put your token and hostname in that snippet.

## Snapshots and personal notes

`tools/snapshot.mjs` freezes one player's year into a page that opens offline:

```
node tools/snapshot.mjs --site chesscom --user SomeName --year 2026 --out snapshots
```

Add `--reuse` to rebuild the page from a `.data.js` file already in the output folder instead of fetching again.

Add `--notes path/to/notes.js` to append your own slides and a report section. A notes file sets `window.CW_NOTES`:

```js
window.CW_NOTES = {
  title: 'Coach’s notes',
  replaceCoach: false,            // true hides the built-in coach card in the story
  slides: [
    { kicker: 'Note 1', title: 'A headline', stat: { value: '+120', label: 'what the number is' },
      html: 'Short text. <b>Bold</b> is fine.', mood: 'm-green', piece: 'n', ms: 14000,
      // optional board: a position with arrows ("!" marks a bad move), or an animated line
      board: { moves: 'e4 Nf6 Nc3', flip: true, arrows: ['e7e5', 'd7d6!'], caption: 'Play 2...e5' } }
  ],
  report: '<h3>Longer notes</h3><figure data-moves="e4 e5 Nf3" data-arrows="b8c6"></figure>'
};
```

- `mood` is one of `m-green`, `m-blue`, `m-violet`, `m-teal`, `m-amber`, `m-rose`, `m-fuchsia`, `m-ink`.
- `piece` is the faint piece behind the slide: `K Q R B N P` (white) or `k q r b n p` (black).
- `board.animate: true` plays the moves instead (`speed` in ms per move, `from` to start part-way).
- Instead of (or as well as) a board, a slide can show `chart: { type: 'rating', classes: ['blitz', 'rapid'], from: '2026-09-01', title }`, a chess `clock: { left: 45, right: null, low: true, note }` (seconds), or up to three `tiles: [[label, value, sub, highlight]]`. A slide with none of these is centred.
- In the report HTML, any element with `data-moves` becomes a board; it also takes `data-flip`, `data-arrows` (space- or comma-separated), and `data-animate` with an optional `data-from`.

Notes are rendered as HTML because you write them yourself. `snapshots/` and `personal/` are gitignored.

`tools/report.mjs <snapshot .data.js> [out.json]` prints the full analysis as JSON, which helps when writing notes.

## Limits, said plainly

- **No engine analysis**, so no brilliant-move counts (see above). Accuracy is shown only where the site already analysed the game.
- **Personality matches are judgement calls.** Each title is one number from your games (share of bullet, share of wins on time, and so on), scored from an ordinary player (0%) to the textbook case (90%), creeping toward 99% beyond that. The reference points are set by hand in `js/insights.js`, not measured across all players, so treat the percentages as a playful scale rather than a percentile.
- **The style map is a sketch.** It uses online games only, one month of Lichess as the yardstick, a rough rating bridge for Chess.com players, and habits that stand in for style (a check is not an attack). It describes how you played this year, not how good you are.
- **A few extra requests.** Besides the game archives, the page asks Chess.com for your all-time bests (`/pub/player/{user}/stats`) and Lichess for each time control's best and percentile (`/api/user/{user}/perf/{perf}`).
- **Profiles are looked up live, gently.** On Chess.com that is one public profile request (`/pub/player/{name}`) per person, strictly one at a time with a pause between them (about two a second), as Chess.com asks of API users; a "too many requests" answer pauses and slows the queue. If requests keep failing (five in a row, say behind a VPN, a firewall or a bot check), the page stops asking that site for the rest of the visit, rather than knocking once per opponent, and the country card says so. The story waits at most six seconds for the first faces; anyone not found by then gets an initials badge. Next come the famous players' Chess.com accounts (about 30 requests, for the faces on the style map). After that, up to 600 opponents (most games first) are looked up in the background for the country card, which can take a few minutes on a first visit. So that card comes near the end of the story, and it and the report's country table show only a progress bar until every profile is in: their numbers appear once, final, and never shift while you read them. If the lookups are still running when the story reaches the card, it waits for them (two minutes at most, and you can skip ahead). On Lichess it is one bulk request (`/api/users`) per 300 players, also one at a time. Lichess has no profile pictures, only titles, flags and each player's chosen flair icon. Results are kept in your browser (localStorage) for 30 days, so a second visit asks again only about new people. Snapshot pages look people up the same way when they are opened online.
- **Lichess is slower for heavy players.** Its export API streams about 20 to 30 games a second for anonymous requests, so a 10,000-game year takes several minutes. The page shows progress and resumes if the stream is cut or rate-limited.
- **Chess.com sits behind Cloudflare.** Normal browsers are fine. VPNs, some privacy tools and automated browsers can get challenged, and the page then reports that it could not reach chess.com.
- **Lichess sometimes refuses an export**: for closed or restricted accounts, and for a while after many downloads from one connection. The page tells you when this happens; for the second case, try again later.
- **Chess.com records only post-game ratings.** Pre-game ratings are reconstructed (yours exactly, your opponent's to within a point or two), so rating-gap numbers are close but not exact.
- **Standard chess only.** Chess960 and other variants are counted and left out.
- **Times use your device's time zone**, so "best day" and "when you play" follow your local calendar.

## How it is built

| File | Job |
| --- | --- |
| `js/sources.js` | Fetch and normalise games from both sites into one shape |
| `js/replay.js` | A small SAN replayer (about 40× faster than a full rules engine) for material, castling, promotions, en passant, and checkmate patterns |
| `js/analyze.js` | Turns games into one report object; no DOM, so it also runs in Node |
| `js/insights.js` | The chess personality and coach-note rules |
| `js/style.js` | The style map: per-game habits, comparison with the reference tables, the closest famous players |
| `js/style-ref.js` | Reference tables from the Lichess open database, generated by `tools/build-style-ref.mjs` |
| `js/pros.js` | Famous players' summed habits, generated by `tools/pros.html` |
| `js/charts.js` | Plain SVG charts with tooltips, keyboard focus and table views |
| `js/board.js` | Boards: still positions with arrows, animated replays, square heatmaps, and GIF frames |
| `js/gif.js` | A small animated-GIF encoder (palette, LZW, changed-area frames) |
| `js/people.js` | Profile pictures, titles and Lichess flair for the people in a report |
| `js/sound.js` | The synthesized music and sound effects, and the sound on/off switch |
| `js/pieces.js` | The piece set as data URLs, generated by `tools/build-pieces.mjs` |
| `js/app.js` | Form, loading, story, full report, share image |
| `tools/` | `snapshot.mjs`, `report.mjs`, `build-pieces.mjs`, `build-style-ref.mjs`, `pros.html`, `check-replay.mjs` (the replayer test) and `check-people.mjs` (the lookup queue test) |

Chart colours were checked for colour-blind separation and contrast against the dark chart panel.

To swap the piece set, put twelve SVGs named `wK.svg` … `bP.svg` in a folder and run `node tools/build-pieces.mjs path/to/folder`.

### Tests

`tools/check-replay.mjs` replays every game in a folder of chess.com monthly archives and compares the final board with the FEN chess.com recorded:

```
node tools/check-replay.mjs path/to/archives SomeName
```

It has matched every final position on the thousands of games it was developed against.

`tools/check-people.mjs` runs the profile lookup queue against a fake network and checks that it backs off: five failures in a row stop a site for the visit, any answer resets the count, and trouble on one site never stops the other:

```
node tools/check-people.mjs
```

## Licence

MIT. See [LICENSE](LICENSE).

Bundled assets keep their own licences:

- Chess pieces: "Celtic" by Maurizio Monge, MIT ([assets/pieces/celtic/LICENSE.txt](assets/pieces/celtic/LICENSE.txt)).
- Country flags: Twemoji graphics by Twitter, CC BY 4.0, in the "Twemoji Country Flags" font from country-flag-emoji-polyfill by TalkJS, MIT ([assets/fonts/TwemojiCountryFlags-LICENSE.md](assets/fonts/TwemojiCountryFlags-LICENSE.md)).
- Style reference tables: derived from the Lichess open database, CC0.
- Font: Inter by The Inter Project Authors, SIL Open Font License 1.1 ([assets/fonts/Inter-OFL.txt](assets/fonts/Inter-OFL.txt)).

Not affiliated with Chess.com, Lichess or Spotify. Game data comes from their public APIs.
