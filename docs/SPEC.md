# BoxScore spec

Goal: a mobile-first cricket scorer for a Saturday friends group (gully/box cricket). One phone, one scorer. Rules must be customizable.

## Principles
- Simple, minimal, black-and-white, large tap targets, one-hand use
- Never lose data. Leaving a screen must never delete a match
- Everything is editable and undoable
- Don't change styling unless the step asks for it

## Cricket rules to implement
- Wide: 1 run + any extra runs, not a legal ball, batter doesn't face it
- No-ball: 1 run + runs off the bat (or byes), not a legal ball, batter DOES face it, next ball is a free hit
- Free hit: only run-out / obstructing the field can dismiss the batsman
- Bye / leg-bye: batter faces the ball, runs go to extras, NOT charged to the bowler
- Run-out is not credited to the bowler
- Bouncers: limit per bowler per over (default 2); app shows each bowler's bouncer count

## Match rules config (all editable, even mid-match)
overs, wicketsPerInnings, playersPerTeam, freeHitAfterNoBall, freeHitAfterWide (default off), bouncersPerOver (0 = off), bouncerOverLimitIsNoBall, maxOversPerBowler (0 = off), jokerEnabled, jokerCanBat, jokerCanBowl, lastManStands

## Players and teams
- Saved player pool: name + role (batsman, bowler, all-rounder, wicketkeeper)
- Teams built by picking from the pool OR by typing names (typed names auto-save to the pool)
- Captain per team; optional joker (one player on both squads)
- Player names editable any time; players addable mid-match

## History and stats
- Full matches stored (balls, players, rules), no 10-match limit, export/import JSON
- Tapping a past match opens the full scorecard
- Orange Cap (most runs) and Purple Cap (most wickets): per Saturday and all-time

## Architecture rule (from step 2 on)
- The ball-event log is the only source of truth. Score, strike, overs, stats are all derived from it
- Undo/redo/edit = changing the log, then recomputing

## Build steps (do only the step you are asked to)
[x] 1  Safety fixes: hooks crash, stale opener picker, never delete a match by accident, viewport zoom
[x] 2a engine (pure code + tests)
[x] 2b move the app onto the engine
       Fixes: undo restoring wrong batsmen, byes charged to bowler, dismissal text ("c ? b"),
       result text when Team 2 bats first, "1 wickets" grammar, "did not bat" bug, not-out/retired labels
[x] 3a deliveries (no-ball/wide with runs as ONE delivery, free hit banner, block disallowed wickets on free hit)
[x] 3b wicket details (all dismissal types, fielder, run-out with runs, wicket on wide/no-ball, retired out, timed out)
[x] 3c overthrows, penalty runs, retired out, timed out, run-out end
       More runs (overthrows), penalty runs, retired out, timed out, run-out end
[x] 4a redo + ball log + delete any past ball
[x] 4b edit or insert any past ball
[x] 4c change overs/wickets/innings/players mid-match (add, remove, substitute, rename)
[x] 4d reopen a finished match, undo across innings, confirmations
[x] 5  Storage: full matches (no cap), IndexedDB or localStorage with versioning, JSON export/import,
       history list that opens the full scorecard
[x] 6a player pool + roles + Players screen + auto-save of typed names + poolId link
[x] 6b setup: pick saved players, saved teams (one tap), captain, save team, duplicate-name block, add players from past matches
[x] 6c backup of teams + import re-linking of players + Teams list on the Players screen
[x] 7a joker: setup, can-bat/can-bowl rules, engine checks, pickers, labels
[x] 7b joker mid-match: change rules, add or remove a joker after the start
[x] 8a bouncer toggle, per-over counter, optional no-ball for the extra bouncer, rule settings
[x] 8b max overs per bowler
[x] 9a stats engine (pure code + tests)
[x] 9b Stats screen, player profile sheet, day headers with Orange/Purple Cap in History
[x] 10a rule presets + free hit / wide / no-ball settings
[x] 10b last man stands + retired-hurt return
[x] 10c Super Over (prefilled one-over match)
[ ] 11a live info (run rates, projected, partnership) + commentary
[x] 11b match details, wicketkeeper, player of the match
[x] 12a share match as text / image, share a match day
[x] 12b live link backend (API + snapshot + publisher)
[x] 12c live link UI (share sheet + viewer page)
[x] 13a settings, wake lock, vibration, backup reminder, PWA icons, faster loading
[x] 13b dark mode
[x] 13c match charts (Manhattan, worm)
