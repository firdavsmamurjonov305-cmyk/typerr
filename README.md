# Typer Arena

Typer Arena is a responsive typing-race game built with React, TypeScript, Tailwind CSS and Supabase. It includes a fully playable solo practice round and authenticated private multiplayer rooms with live player presence, typing progress and scores.

## Run locally

1. Install Node.js 20 or newer.
2. Install project dependencies and start the dev server:

   ```sh
   npm install
   npm run dev
   ```

3. Open the local URL printed by Vite. Free Practice works immediately without a backend.

## Enable online multiplayer

1. Create a project at [Supabase](https://supabase.com/).
2. In the Supabase SQL Editor, run the SQL files in [`supabase/migrations`](./supabase/migrations) in filename order.
3. In **Project Settings → API**, copy the project URL and anon/public key.
4. Copy `.env.example` to `.env.local` and set:

   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```

5. In **Authentication → Sign-In / Providers**, enable Anonymous Sign-Ins so players can create and join rooms with a username, without an email. Email sign-in is optional for accounts and saved profiles.
6. Restart `npm run dev`. Enter a username to create a private room, then share its five-character code. Teammates enter their own usernames and choose a side; usernames must be unique within each room.

The migration enables row-level security, restricts room edits to the host, protects player rows, and exposes only aggregate-friendly race results to the public leaderboard. Room members receive roster updates through Postgres Changes and in-race progress through Supabase Realtime Broadcast and Presence.

## Gameplay

- Private rooms support 1v1, 2v2, 3v3 and 5v5 formats, with 60- or 120-second rounds.
- Select a team, mark ready, then the host starts the synchronized race.
- Type the prompt as accurately as possible; WPM, accuracy, mistakes and progress update while you type.
- Race results are stored for signed-in players. Practice works without signing in and remembers personal bests on the current device.
- Leaderboard, profile history, language selection (English, Uzbek and Russian), and sound preference are available in the app.

## Production build

```sh
npm run build
npm run preview
```

Never put a Supabase `service_role` key in the browser app. Only the project URL and anon/public key belong in the Vite environment.
