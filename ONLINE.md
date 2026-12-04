# Neon Harbor Online (branch `online`)

Adds to the single-player game:

- **Main Online**: guest account (name only), rooms of up to 25 players (a new room opens automatically when one is full), other players shown as people or cars with name tags, chat (T / Enter, or the Chat button on phones). If no server answers, the game stays single-player as before.
- **Toko** (B, or the Toko button): weapons for in-game `$`, premium items for **Berlian**, houses for `$` or Berlian, and **Top Up**.
- **Rumah**: 4 houses on the map (gold rings, teal once owned). Owned houses pay rent every minute of play, save the game, and are where you wake up after flatlining or getting cuffed.
- **Top Up Berlian** (draft prices: 100 = Rp10.000, 550 = Rp50.000, 1.200 = Rp100.000) through **Midtrans Snap**.

## Run locally

    npm install
    npm start            # http://localhost:8080, top up in "Mode Demo"
    npm test             # server tests with a mock Midtrans
    PLAYWRIGHT=... node tools/onlinetest.mjs   # 2 browsers + phone, end to end

## Top up safety

- Server key only from the `MIDTRANS_SERVER_KEY` environment variable, never in the repo.
- `MIDTRANS_IS_PRODUCTION` defaults to false (Sandbox).
- Berlian is credited only when Midtrans' notification has a valid `signature_key`
  (sha512 of order_id + status_code + gross_amount + server key), the amount matches the order,
  and the Midtrans status API confirms `settlement` (or `capture` + `accept`). Each order credits once.
- No key: "Mode Demo" (fake payment button) only when `NODE_ENV` is not production. A live server
  without a key has top up switched off.
- In Midtrans dashboard set Payment Notification URL to `https://<your-server>/api/midtrans/notification`.

## Deploy (Render free web service)

`render.yaml` is ready: `npm install`, `npm start`, health check `/healthz`, `PORT` from Render.
Caveat: the free plan sleeps after inactivity and its disk is wiped on redeploy/restart, so
accounts and Berlian in `server/data/db.json` would be lost. Before real money, add a persistent
disk (paid) or move the store to a hosted database.

## What is trusted

Berlian, houses bought with Berlian and permanent items live on the server. In-game `$` is earned
by the game running on the player's device, so it is reported by the client (it can be cheated, like
any single-player cash). Only Berlian touches real money.
