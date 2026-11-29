# ScholarFi Achievement Vault

React + Vite frontend for **ScholarFi Lite** on Solana Devnet.

**Branch `blinks`** integrates **Solana Actions and Blinks** ([Taller 5](https://waylearn.gitbook.io/solana-engineering-track-advanced/talleres/taller-5-solana-actions-y-blinks-venta-rapida)): instead of only using the vault form, a teacher can open a shareable link, review a fixed offer, and sign one instruction in the wallet.

| Blink page | Action API | On-chain instruction |
|------------|------------|----------------------|
| `/add-student` | `/api/actions/add-student` | `add_student` |
| `/register-achievement` | `/api/actions/register-achievement` | `register_achievement` |

- **Program:** [`7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs`](https://explorer.solana.com/address/7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs?cluster=devnet)
- The Action server builds an **unsigned** transaction. It never holds a private key. Sharing the link does not authorize a write; only the teacher wallet can sign.

```text
GET  card metadata  →  POST account  →  unsigned tx (base64)  →  wallet signs  →  Devnet
```

## Setup

```bash
npm install
cp .env.example .env
# optional: VITE_PROGRAM_ID and VITE_SOLANA_RPC_URL
```

Blink config (gitignored). Public keys only — never a seed phrase:

```bash
cp .env.blink.example .env.blink.local
```

```env
BLINK_TEACHER=TEACHER_PUBKEY
BLINK_STUDENT=STUDENT_PUBKEY
BLINK_ORIGIN=http://localhost:5173
BLINK_RPC_URL=https://api.devnet.solana.com
BLINK_PROGRAM_ID=7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs
BLINK_ACHIEVEMENT_ID=0
BLINK_ACHIEVEMENT_TITLE=Quick achievement
BLINK_ACHIEVEMENT_KIND=token
```

- **Add student:** `BLINK_STUDENT` must **not** already be on the roster.
- **Register achievement:** `BLINK_STUDENT` **must** already be on the roster, and `BLINK_ACHIEVEMENT_ID` must be free for that `(teacher, student)` pair. `BLINK_ACHIEVEMENT_KIND` is `token` or `nft` (Achievement PDA only; this blink does not mint a cNFT).

## Run

Two terminals from the repo root:

```bash
npm run blink:api
```

```bash
npm run dev
```

Vite (`5173`) proxies `/actions.json` and `/api/actions/` to the Action server (`8787`).

```bash
curl -i http://localhost:5173/actions.json
curl -i http://localhost:5173/api/actions/register-achievement
npm run blink:check
```

## Happy path (end-to-end)

### 1. Prep

1. Connect the **teacher** wallet on **Devnet** (needs SOL for fees / new accounts).
2. Create the student list in the vault if it does not exist.
3. Put the student on the roster (vault UI or `/add-student` blink).
4. Set `.env.blink.local` (`BLINK_TEACHER`, `BLINK_STUDENT`, free `BLINK_ACHIEVEMENT_ID`) and restart `npm run blink:api`.

### 2. Register achievement via Blink

1. Open [http://localhost:5173/register-achievement](http://localhost:5173/register-achievement) — the card loads with **GET** only (no wallet required yet).
2. Connect the **teacher** wallet.
3. Click **Register achievement**, review the confirm dialog, then approve in the wallet (or cancel once to show that state does not change until you sign).
4. Wait for **Achievement registered**.
5. Open the Explorer link — status **Success**.
6. Return to the vault catalog — the achievement appears with its PDA.

Vault header shortcuts: **Quick add student · Blink** and **Register achievement · Blink**.

### 3. Rejection cases (no state change)

| Case | Expected |
|------|----------|
| Wrong wallet signs | **403** |
| Same student added twice | **409** |
| Register when student is not on the roster | **404** |
| Same `BLINK_ACHIEVEMENT_ID` registered again | **409** |

## Evidence of functionality (Devnet)

Successful **register achievement** blink run:

| Item | Value |
|------|--------|
| Achievement | `Quick achievement` · type **TOKEN** · id `0` |
| Student | [`2oeUVrJdQ8H983WmzYRjvLddxX11ANKf6FDQPU9j9G46`](https://explorer.solana.com/address/2oeUVrJdQ8H983WmzYRjvLddxX11ANKf6FDQPU9j9G46?cluster=devnet) |
| Teacher / fee payer | [`Gcr2qiCVwdTwzD8JF8GBbD4QnNVHeN2WHrTh6J5ZDAtf`](https://explorer.solana.com/address/Gcr2qiCVwdTwzD8JF8GBbD4QnNVHeN2WHrTh6J5ZDAtf?cluster=devnet) |
| Achievement PDA | [`5W71GVeQrAXThfNmzexFk8cR6S7eFVzM5Q5eddoGEPnz`](https://explorer.solana.com/address/5W71GVeQrAXThfNmzexFk8cR6S7eFVzM5Q5eddoGEPnz?cluster=devnet) |
| Transaction | [`23cQDK1Si2Bt4j6wX6guynkuTXQynjZdfvGgumnDRuf1qCE45NGLeTNgKmaAmvjvPc6rFnhhkEym6gYmeCE4TswV`](https://explorer.solana.com/tx/23cQDK1Si2Bt4j6wX6guynkuTXQynjZdfvGgumnDRuf1qCE45NGLeTNgKmaAmvjvPc6rFnhhkEym6gYmeCE4TswV?cluster=devnet) · Success · Finalized |

![Blink card — teacher signs register_achievement](docs/evidence/blink-register-wallet-confirm.png)

![Blink page — achievement registered](docs/evidence/blink-register-confirmed.png)

![Explorer — Devnet transaction Success](docs/evidence/blink-register-explorer.png)

![Vault catalog — Quick achievement TOKEN with Achievement PDA](docs/evidence/blink-register-catalog.png)
