# Dearcows Autopay QA Console (`dc-autopay-utils`)

Internal **non-production QA dashboard** built with Next.js (App Router + TypeScript + Tailwind CSS) for testing the Dearcows Autopay Auto-Recharge cron workflow.

## Getting Started

1. Copy `.env.example` to `.env.local` if you want a custom default backend URL:

   ```bash
   cp .env.example .env.local
   ```

   Defaults to `http://localhost:8080` when `NEXT_PUBLIC_API_BASE_URL` is not set.

2. Install dependencies and start the dev server:

   ```bash
   npm install
   npm run dev
   ```

3. Open `http://localhost:3000`. You can switch the Backend Base URL directly in the UI header (persisted in `localStorage`) and toggle the built-in `/api/proxy/[...path]` Next.js proxy.

## Target Backend Endpoints

All requests target `/api/v3/taskRunner/*` on the configured non-production server:

- `GET /api/v3/taskRunner/getWabaUsers`
- `GET /api/v3/taskRunner/getAutoRechargeStatus`
- `POST /api/v3/taskRunner/updateUserBalance`
- `POST /api/v3/taskRunner/clearAutoRechargeLogs`
- `POST /api/v3/taskRunner/manualAutoRecharge`
