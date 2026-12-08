# BoxScore

A mobile-first Box Cricket Scorer PWA built with React, Vite, and Tailwind CSS.

## Features

- Full match setup with team rosters, overs, and toss
- Live scoring with run buttons, extras, wickets, and undo
- Auto-calculated scorecards, fall of wickets, and player stats
- Second innings chase target and required runs display
- Match summary with Player of the Match and share support
- Auto-save to localStorage with resume support
- Installable PWA with offline support

## Getting Started

```bash
npm install
npm run dev
```

Open the URL shown in the terminal (typically `http://localhost:5173`).

## Build

```bash
npm run build
npm run preview
```

## Tech Stack

- React 19 + TypeScript
- Vite 8
- Tailwind CSS 4
- Zustand (state)
- Framer Motion (transitions)
- react-hot-toast
- lucide-react
- vite-plugin-pwa

## Project Location

`C:\Users\Vinay Kumar\Projects\boxscore`
# Live link (optional)

1. Add the Upstash Redis integration to your Vercel project from Storage / Marketplace.
2. In the project settings, confirm `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` exist, or use `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy the Vercel project so the API function can use those variables.
4. Open a match in the app and use **Share live link**.
5. Send the link to anyone who should follow the scoreboard.

Links expire 48 hours after their last update. Anyone with the link can view the scoreboard.

### Using it

Start the link from the scoring screen. Viewers can open it in any browser, and it keeps showing the final result until the link expires. Use **Stop sharing** in the live-link sheet to stop updating and remove the link.

Regenerate the PWA icons from `public/favicon.svg` with `npm run generate-pwa-assets`.
