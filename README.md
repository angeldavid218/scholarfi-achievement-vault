# ScholarFi Achievement Vault

React + Vite frontend for **ScholarFi Lite** on Solana Devnet. Teachers manage a student roster, courses, Token-2022 classroom rewards, and **Bubblegum V2 compressed NFT (cNFT) achievements**.

- **Branch:** [`cnft`](https://github.com/angeldavid218/scholarfi-achievement-vault/tree/cnft) — Bubblegum V2 cNFT minting
- **Contracts:** [scholarfi-lite-contracts](https://github.com/angeldavid218/scholarfi-lite-contracts) (program `7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs`)
- **Taller reference:** [Taller 4 · cNFTs con Bubblegum V2](https://waylearn.gitbook.io/solana-engineering-track-advanced/talleres/taller-4-cnfts-con-bubblegum-v2-reconocimientos-comprimidos)

## Features

| Area | Behavior |
|------|----------|
| Roster / courses | PDA CRUD against the Anchor program |
| Token achievements | Mint Token-2022 classroom points into the student ATA |
| NFT achievements | Same `register_achievement` tx also mints a **Bubblegum V2 cNFT** for the student |

## Bubblegum V2 cNFT (what changed vs Core)

NFT achievements are **client-side Bubblegum V2** mints. The Anchor program is unchanged: it still only stores `AchievementType::Nft` on the Achievement PDA.

| Aspect | Taller 3 / Core (`nft` branch) | Taller 4 / Bubblegum V2 (`cnft` branch) |
|--------|--------------------------------|-----------------------------------------|
| Representation | One Metaplex Core Asset account per logro | One Merkle **leaf** in a shared tree |
| Signers on mint | Teacher + new asset keypair | **Teacher only** |
| Collection | Plain Core collection | Core collection with **`BubblegumV2` plugin** (do not reuse the Core collection from Taller 3) |
| Lookup | Core SDK / account read | **DAS** (`getAsset` / `getAssetsByGroup`) |
| Cost shape | Rent per Asset | Tree rent amortized across leaves; each mint is cheap |

Setup (once per teacher):

1. Paste/validate a **public Merkle tree** (session tree, or create one as mentor)
2. Create a Metaplex Core **collection with the `BubblegumV2` plugin**
3. Config `{ tree, collection, uri }` is saved in `localStorage`

When the teacher emits a logro with type **NFT**:

1. The app builds `register_achievement`
2. It appends Bubblegum `mintV2` (`leafOwner` = student, authority/payer = teacher)
3. Both instructions go in **one transaction** — teacher-only signer

Listing minted cNFTs needs a **DAS-capable RPC** (e.g. Helius Devnet). The public Solana RPC cannot run `getAsset` / `getAssetsByGroup`.

Off-chain metadata:

- [`docs/nft-metadata/metadata.json`](docs/nft-metadata/metadata.json)
- [`docs/nft-metadata/nft-img.png`](docs/nft-metadata/nft-img.png)

Public metadata URI (use this for the collection / mint URI — JSON, not the raw PNG):

```text
https://raw.githubusercontent.com/angeldavid218/scholarfi-achievement-vault/cnft/docs/nft-metadata/metadata.json
```

## Setup

```bash
git clone https://github.com/angeldavid218/scholarfi-achievement-vault.git
cd scholarfi-achievement-vault
git switch cnft
npm install
cp .env.example .env
# edit .env — see below
npm run dev
```

Required env (never commit real API keys):

```env
VITE_PROGRAM_ID=7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs
VITE_SOLANA_RPC_URL=https://devnet.helius-rpc.com/?api-key=YOUR_HELIUS_API_KEY
```

Connect a teacher wallet with Devnet SOL.

## Steps to reproduce (happy path)

1. Start the app (`npm run dev`) and connect the **teacher** wallet on **Devnet**.
2. **Lista de estudiantes** — create the list if needed and add at least one student wallet.
3. **Colección comprimida**
   - Paste a public Merkle tree address (session tree) → **Validar árbol**  
     *Or* open **Crear un árbol público** once (mentor path; ~0.22 SOL rent for depth 14 / buffer 64 → 16,384 leaves), then validate.
   - Collection name: e.g. `Excelencia academica` / `Logros del aula`
   - Metadata URI: the **`metadata.json`** raw URL above (HTTPS JSON with `name`, `description`, `image`)
   - **Crear colección BubblegumV2** → approve in the wallet  
     *Do not reuse a plain Core collection from the `nft` branch.*
4. **Crear logro**
   - Tipo: **NFT**
   - Nombre: e.g. `Matematicas 101`
   - Optional course
   - Assign the student → **Crear y emitir**
5. Confirm in the catalog:
   - Achievement **PDA** Explorer link
   - **cNFT** asset id (from the mint TX / localStorage map)
6. In Explorer, open the emit TX — it should include `register_achievement` **and** Bubblegum `mintV2`.
7. Optional DAS check (Helius Devnet):

```json
{
  "jsonrpc": "2.0",
  "id": "cnft-check",
  "method": "getAsset",
  "params": { "id": "CNFT_ASSET_ID" }
}
```

**Case without a new cNFT:** emit a logro of tipo **Token** (or leave NFT emit blocked until tree/collection are configured). Only the Achievement PDA / token reward path runs — no Bubblegum leaf is added. Tree capacity stays unchanged.

**Cost note (Taller 4):** the tree’s rent is paid once and amortized across leaves. Each `mintV2` is much cheaper than creating a full Core Asset account; for a single mint the tree setup dominates. Compare qualitative vs the Core path on branch `nft` (extra asset keypair + per-Asset rent).

## Evidence of functionality (Devnet)

End-to-end run from the Achievement Vault UI (`cnft` branch):

| Item | Address / note |
|------|----------------|
| Core collection (BubblegumV2) | [`6FZ2qttLrW3qHiEJSoEfcqdArp819Thu4sdnWmfDd6hV`](https://explorer.solana.com/address/6FZ2qttLrW3qHiEJSoEfcqdArp819Thu4sdnWmfDd6hV?cluster=devnet) |
| Merkle tree (public) | [`A6bCvYkHKUtRRDqjqQ76x85oNmJPVKcvfJDmWQVazevU`](https://explorer.solana.com/address/A6bCvYkHKUtRRDqjqQ76x85oNmJPVKcvfJDmWQVazevU?cluster=devnet) — *1 / 16,384 leaves used* |
| Achievement PDA | [`8qGWNgovQFD5XgeoeLwqKR9F4aQziRbEZqfi75WxmQBG`](https://explorer.solana.com/address/8qGWNgovQFD5XgeoeLwqKR9F4aQziRbEZqfi75WxmQBG?cluster=devnet) |
| cNFT asset id | [`7o3aogVEgdkGqiDqoM5JPySKfPpQ6reK8ybatFYE3RZk`](https://explorer.solana.com/address/7o3aogVEgdkGqiDqoM5JPySKfPpQ6reK8ybatFYE3RZk?cluster=devnet) — *Matematicas 101* |
| Student (`leafOwner`) | `2oeUVrJdQ8H983WmzYRjvLddxX11ANKf6FDQPU9j9G46` |
| Program | `7JTpTv6ftwRJwyXasGjU7L1swFnrizKh7nEeHnSbVMbs` |

![App — active BubblegumV2 collection, public tree, and metadata URI](docs/evidence/app-cnft-collection-config.png)

![App — NFT achievement in catalog with Achievement PDA and cNFT asset id](docs/evidence/app-cnft-achievement-catalog.png)

Notes for reviewers:

- Explorer may show **METAPLEX CORE COLLECTION** / “NO SYMBOL WAS FOUND” on the **collection** address — that is expected (Core has no required symbol). The **cNFT** is the leaf id above, not a separate Core Asset account.
- Prefer the JSON metadata URI (not a bare `.png`) so DAS/wallets can resolve name + image.
- If DAS is empty right after mint, wait and refresh; confirm first via the emit TX signature.

## Stack

- React 19 + Vite + TypeScript + Tailwind / daisyUI
- `@coral-xyz/anchor` + `@solana/web3.js` + wallet-adapter
- `@metaplex-foundation/mpl-bubblegum` + `mpl-core` + DAS API + Umi (instruction builders only; wallet sends the tx)
