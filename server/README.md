# Wick sign-in server

Tester list, sign-in (Discord or emailed code), the check Wick makes every few minutes, and the owner's admin page at `/admin`.
Runs on Vercel with Upstash Redis. It stores tester names, Discord usernames/emails, last-seen time and Wick version. No trading data, no broker or TradingView logins.

Environment variables (set in Vercel, never in this repo):
- `PUBLIC_URL` – the site address, e.g. https://wick-server.vercel.app
- `OWNER_DISCORD`, `OWNER_EMAIL` – the owner; always allowed in, only one who can open /admin
- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` – from the Discord developer portal
- `RESEND_API_KEY`, `EMAIL_FROM` – for emailed codes
- Upstash adds `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_*`) when connected

Tests: `npm test` (runs everything locally against fake Discord, email and database).

Bug reports (`POST /api/report`, signed-in testers only) are kept 90 days, listed on `/admin`, and sent on when these are set:
- `NOTION_TOKEN`, `NOTION_BUGS_DB` – a Notion integration secret and the link to the "Wick bugs" database (shared with that integration)
- `DISCORD_WEBHOOK` – webhook address of a private Discord channel
