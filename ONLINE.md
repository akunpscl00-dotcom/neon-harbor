# Neon Harbor Online (branch `online`)

Adds to the single-player game:

- **Masuk dengan Google**: on a live server, Main Online, Berlian, premium items, houses bought with Berlian and Top Up need a Google login (`GOOGLE_CLIENT_ID`). Offline single-player needs no login. A phone that played as a guest before can carry its guest progress over to the Google account once. "Keluar akun" on the title screen logs out.
- **Main Online**: account (Google on a live server; guest name only in local dev), rooms of up to 25 players (a new room opens automatically when one is full), other players shown as people or cars with name tags, chat (T / Enter, or the Chat button on phones). If no server answers, the game stays single-player as before.
- **Toko** (B, or the Toko button): weapons for in-game `$`, premium items for **Berlian**, houses for `$` or Berlian, and **Top Up**.
- **Rumah**: 4 houses on the map (gold rings, teal once owned). Owned houses pay rent every minute of play, save the game, and are where you wake up after flatlining or getting cuffed.
- **Top Up Berlian** (draft prices: 100 = Rp10.000, 550 = Rp50.000, 1.200 = Rp100.000) through **Midtrans Snap**, showing **QRIS** (any bank / e-wallet app), GoPay, ShopeePay and bank Virtual Accounts (BCA, BNI, BRI, Permata, Mandiri Bill).

## Run locally

    npm install
    npm start            # http://localhost:8080, top up in "Mode Demo"
    npm test             # server tests with a mock Midtrans and mock Google keys
    PLAYWRIGHT=... node tools/logintest.mjs    # Google login flow in a browser (stand-in Google script)
    PLAYWRIGHT=... node tools/onlinetest.mjs   # 2 browsers + phone, end to end

## Login safety

- The browser gets a Google ID token from Google Identity Services; the server checks its RS256
  signature against Google's published keys, `aud` = `GOOGLE_CLIENT_ID`, `iss` = accounts.google.com and `exp`.
- Accounts are keyed by Google's `sub`. The server keeps name + email (email never sent to other players).
- Live server (`NODE_ENV=production`) without `GOOGLE_CLIENT_ID`: online is OFF ("Login belum diaktifkan"),
  no guest accounts. Guest accounts exist only in local dev.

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

## Langkah buat Bos (bahasa Indonesia)

### 1. Kunci login Google (gratis)
1. Buka https://console.cloud.google.com pakai akun Google-mu, bikin project baru (misal "Neon Harbor").
2. Menu **APIs & Services > OAuth consent screen**: pilih **External**, isi nama aplikasi "Neon Harbor",
   email dukungan = email-mu, simpan. Lalu **Publish app** biar semua orang bisa login (bukan cuma akun tes).
3. Menu **APIs & Services > Credentials > Create credentials > OAuth client ID**, tipe **Web application**.
4. Di **Authorized JavaScript origins** isi alamat game yang **permanen**, misal `https://nama-game-kamu.back4app.app`
   (tanpa garis miring di akhir). Link gratis sementara yang ganti-ganti nggak bisa dipakai di sini.
5. Klik Create, salin **Client ID** (bentuknya `xxxx.apps.googleusercontent.com`). Client ID ini bukan rahasia,
   tapi **Client secret jangan dipakai/dibagikan** (nggak perlu buat game ini).
6. Di Back4App: app neon-harbor > **Settings > Environment variables**, tambah `GOOGLE_CLIENT_ID` = Client ID tadi, lalu redeploy.
7. Kalau berhasil, menu awal game nunjukin "Main Online (masuk Google)" dan tombol "Login dengan Google".

### 2. QRIS lewat Midtrans
1. Daftar Midtrans sebagai **perorangan** (KTP + rekening bank). Akun mulai di mode Sandbox (uji coba).
2. Di dashboard Midtrans aktifkan **QRIS / GoPay** (dan Virtual Account kalau mau). Game sudah minta QRIS,
   GoPay, ShopeePay dan VA; yang tampil di halaman bayar cuma metode yang sudah aktif di akunmu.
3. **Settings > Payment > Notification URL** = `https://<alamat-game>/api/midtrans/notification`.
4. Masukkan **Server Key** Midtrans ke Back4App sebagai `MIDTRANS_SERVER_KEY` (jangan pernah di chat atau di repo).
   Uji dulu di Sandbox; untuk uang beneran set `MIDTRANS_IS_PRODUCTION=true` setelah akun Midtrans di-approve.

## Gelar (titles for big spenders)

Players earn a coloured title from the lifetime total of their **paid** top ups (Rupiah). The server
computes it from the order book (Midtrans-verified orders only; demo orders count only on a local
Mode Demo server), so a player can't fake it. Edit names/thresholds/colours in `TITLES` in
`game/src/catalog.js`:

| Gelar | Total top up | Warna |
| --- | --- | --- |
| Elite | Rp100.000+ | kuning |
| Pro | Rp250.000+ | hijau |
| Master | Rp500.000+ | biru |
| Legend | Rp750.000+ | ungu, cahaya lembut (tanpa kilau/mahkota) |
| Mythic | Rp1.000.000+ | merah, glow + kilau berjalan + mahkota |

Shown above name tags (others and yourself), in chat, on the title screen account line and in
Toko > Top Up (progress + table). Reaching a new tier shows "Gelar baru: X!" and tells the room.

## GM (akun pembuat game)

The owner's account gets the title **GM** (dark red `#8b0000` plate, bright red edge, gold stars),
which outranks Mythic and replaces any spender title. The GM's game gets unlimited health (no damage,
can't pass out or be arrested), every weapon with unlimited ammo, full armour, every house and every
permanent item; one-off shop items are free for the GM. GM top ups are never counted towards spender titles.

Safety: GM is decided **only by the server** from the Google-verified account:
- `GM_EMAILS` = comma-separated Google emails (compared case-insensitively, the email must be
  Google-verified), and/or `GM_SUBS` = comma-separated Google account IDs.
- Neither set = nobody is GM. Guest accounts (`ALLOW_GUEST`) can never be GM, and GM needs
  `GOOGLE_CLIENT_ID` (Google login) to be on.
- The game can't claim GM: the server sends `gm:true` in the profile and room data, and the game
  only turns on god mode / weapons when the server says so. Never put the email in the repo.

### Langkah buat Bos
1. Pastikan login Google sudah aktif (`GOOGLE_CLIENT_ID` sudah diisi, lihat langkah 1 di atas).
2. Di dashboard hosting (Railway: service neon-harbor → **Variables**), tambah variabel
   `GM_EMAILS` = email Google yang kamu pakai buat main. Simpan, tunggu deploy ulang selesai.
3. Buka game, **Main Online → Masuk dengan Google** pakai email itu. Gelar **GM** merah gelap muncul
   di atas namamu, darah tak habis, semua senjata dan peluru tak terbatas.
