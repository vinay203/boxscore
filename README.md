# Overbook

Overbook is a mobile-first cricket scoring app for box cricket, gully cricket, and casual matches. Set up a match, score every ball, keep full scorecards and player records, and share a live scoreboard when you want.

[Open Overbook](https://boxscore-phi.vercel.app) · [GitHub repository](https://github.com/vinay203/boxscore)

## Features

### Match setup and teams

- Create a match with team names, player lists, overs, wicket limit, toss, and optional match details such as title, date, venue, umpire, and scorer.
- Choose a captain and assign player roles: batsman, bowler, all-rounder, or wicketkeeper.
- Type players or select them from the saved player pool. Typed names are saved to the pool automatically.
- Save and reuse teams, edit their players and captains, and add players found in past matches.
- Use the **Standard** and **Gully** rule presets, then customize individual rules.
- Add a joker who is on both squads and configure whether the joker can bat or bowl.

### Ball-by-ball scoring

- Record runs, wides, no-balls, byes, and leg-byes. Configure the penalty runs for wides and no-balls.
- Configure free hits after no-balls and, optionally, after wides. The scorer enforces which dismissals are allowed on a free hit or illegal delivery.
- Record bowled, caught, LBW, stumped, hit wicket, run out, obstructing the field, and hit the ball twice. Include fielders and select the run-out end where relevant.
- Record penalty runs, retired hurt, retired out, and timed out. A retired-hurt batter can return later in the innings.
- Track bouncers by bowler and over. Set a bouncer limit and optionally count an extra bouncer as a no-ball.
- Limit the number of overs a bowler can bowl, or turn the limit off.
- Enable last man stands, where the final batter can continue alone.
- See the score, wickets, overs, extras, batting and bowling figures, current batters, current bowler, and over progress while scoring.
- Follow current run rate, projected score, chase target, runs and balls required, required run rate, partnership, and ball-by-ball commentary.

### Match editing and history

- Undo and redo scoring actions. Review the ball log, edit or insert a past ball, or delete a ball and recalculate the innings.
- Edit match rules, match details, team names, and player lists during a match.
- Finish a match to save its full scorecard and event history. Finished matches can be reopened, corrected, and saved again.
- Browse full match history, grouped by day, with Orange Cap and Purple Cap highlights.
- Open a match’s scorecard, ball timeline, squads, commentary, or Manhattan and worm charts.
- Start a one-over, two-wicket Super Over from a tied match; the Super Over stays linked to the original match.
- Share a match summary as text or an image.

### Players and statistics

- Maintain a reusable player pool with roles and saved teams.
- View all-time player statistics and filter statistics by match day.
- Open a player profile with batting, bowling, fielding, and Player of the Match totals. Batting includes runs, boundaries, average, strike rate, high score, and milestones; bowling includes wickets, economy, best figures, maidens, extras, and bouncers.
- Share a match day’s results and statistics.

### Backups, settings, and installability

- Match history has no fixed match-count cap and is saved in the browser.
- In-progress matches auto-save and can be resumed when you reopen the app.
- Export and import JSON backups containing match history, saved players, and saved teams. Import merges data and skips matches already present.
- Backups larger than 10 MB are rejected. Invalid stored JSON is preserved under a timestamped recovery key; storage quota errors are handled without crashing the app.
- Existing BoxScore backup files remain compatible with Overbook.
- Set the app theme to system, light, or dark. While scoring, enable keep-screen-awake and vibration preferences.
- Set backup reminders to off, 7, 14, or 30 days.
- Install Overbook as a PWA on supported devices. Its app shell and static assets are cached for faster loading and offline access; live sharing requires a network connection.

## Getting started

### Requirements

- Node.js 20.19+ or 22.12+
- npm

### Run locally

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`.

### Project commands

```bash
npm run dev                 # Start the development server
npm run build               # Type-check and create a production build
npm run preview             # Preview the production build locally
npm run lint                # Run ESLint
npm test                    # Run the Vitest suite
npm run generate-pwa-assets # Regenerate favicon and PWA icons from public/favicon.svg
```

## Live link setup

Live link sharing uses the Vercel function at `/api/live` and an Upstash Redis REST store. Add an Upstash Redis integration to the Vercel project and set either environment-variable pair:

```text
UPSTASH_REDIS_REST_URL=your-upstash-rest-url
UPSTASH_REDIS_REST_TOKEN=your-upstash-rest-token
```

or:

```text
KV_REST_API_URL=your-kv-rest-url
KV_REST_API_TOKEN=your-kv-rest-token
```

Set these on the Vercel project and redeploy. Without a configured Redis pair, live link creation returns a configuration error. Live links expire 48 hours after their last update. Anyone with the link can view the scoreboard; use **Stop sharing** in the app to remove it sooner.

## Data and scoring model

Match history, player pool, saved teams, settings, and the in-progress match are stored in the browser’s local storage. History is saved in a versioned format and old history arrays are still readable. Data does not sync automatically between devices; export a JSON backup to move it to another browser or device. Importing a backup merges its matches, players, and teams with local data.

The scoring engine stores an event log for each innings. Scores, strike, overs, batting and bowling figures, fall of wickets, commentary, and charts are derived from those events. Editing, inserting, deleting, undoing, and redoing balls recomputes the innings from the log.

Live sharing publishes a scoreboard snapshot to Redis. The rest of the match history stays in the local browser.

## Tech stack

- React 19 and TypeScript
- Vite 8 and Tailwind CSS 4
- Zustand for app state
- Framer Motion for screen transitions
- Lucide React icons and React Hot Toast notifications
- Vitest for tests
- Vercel for hosting and the live link API
- Upstash Redis REST API for optional live score snapshots

## Deployment

The GitHub repository is connected to Vercel. Pushing to `main` starts a production deployment. Configure the Redis environment variables above in Vercel to enable live links.

## Project structure

```text
api/          Vercel live-link API
public/       Favicon, PWA icons, and static assets
src/components/  App screens, sheets, charts, and UI components
src/engine/   Event-based scoring, innings derivation, results, and charts
src/live/     Live link snapshots, publishing, and viewer logic
src/settings/ Theme, backup reminders, and backup download helpers
src/share/    Match and match-day sharing
src/stats/    Player statistics, profiles, caps, and date formatting
src/store/    Match state, persistence, and JSON backup handling
src/types/    Shared app types
```
