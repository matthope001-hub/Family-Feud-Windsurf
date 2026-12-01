# Natalie's Feuding Family

A Family Feud–style party game: a host panel on the laptop drives a game board on the TV.

## Run it

1. Open `index.html` (or the hosted site) and click **Host panel**.
2. In the host panel click **Open board**, drag that window to the TV.
3. Click the board once to enable sound. Double-click it for full screen.

Host and board must be open in the same browser on the same computer.

## Files

| File | Purpose |
|---|---|
| `index.html` | Launcher |
| `host.html`, `js/host.js`, `css/host.css` | Host panel — the only place game state changes |
| `board.html`, `js/board.js`, `css/board.css` | TV board — display only, scales to any screen |
| `js/core.js` | Shared state, sync, sounds, question parsing |
| `js/questions.js` | Starter question set |
| `sounds/` | Sound effects (mapping at the top of `js/core.js`) |

## Hosting a round

| Stage | What you do |
|---|---|
| Face-off | Reveal what players say (`1`–`8`). Miss = `X`. Click the team that plays. |
| Playing | Reveal correct answers, `X` for strikes. Third strike starts the steal. |
| Steal | Reveal the guess if it's on the board, then **Steal succeeds** or **Steal fails**. |
| Round over | Reveal the rest, then **Next question**. |

Revealing every answer while playing awards the bank automatically. When a team reaches the winning score (300 by default, set under Teams), the board switches to the winner screen 3 seconds after the bank is awarded. `Ctrl+Z` undoes anything. ×2 / ×3 multipliers per round.

## Players

Under each team, open **Players** and enter up to 5 names (first = captain). The host panel then shows who's up:

- **Face-off:** player 1 vs player 1, then 2 vs 2 on the next question, and so on. **Next pair ›** skips ahead.
- **Playing:** starts with the player after the face-off player and moves down the line on every reveal or strike. **Skip player ›** moves on manually.
- **Steal:** the stealing team's captain answers.

The board shows the current name(s) under the team scores. Fast Money can pull its two players from a team (**Use … players**), and picks the leading team's first two automatically.

## Fast Money

**Set up Fast Money** picks 5 unused questions (↻ swaps one). Type what the player said — it auto-matches the survey answer — then reveal **Answer** and **Points**. `Space` starts/pauses the timer (30s / 35s by default). Player 1's answers hide automatically when you switch to Player 2. Winner banner at 200.

## Questions

Questions tab → import from a Google Sheet link (shared as *anyone with the link can view*), a CSV/TSV/JSON file, or pasted rows. Accepted row formats:

- `question, answer, points, answer, points, …` (a leading category column is fine)
- `question, answer, points` — one answer per row

Used questions are tracked so they don't repeat; **Reset used** clears that.

## Keys

`1`–`8` reveal · `X` strike · `Space` Fast Money timer · `Ctrl+Z` undo
