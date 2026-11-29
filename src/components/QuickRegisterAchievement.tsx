import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Transaction } from "@solana/web3.js";

import { SCHOLARFI_LITE_PROGRAM_ID } from "../connection";
import { SolanaWalletButton } from "./wallet/SolanaWalletButton";

type Card = { title: string; description: string; label: string; icon: string };

const actionPath = "/api/actions/register-achievement";
const REGISTER_ACHIEVEMENT_DISCRIMINATOR = Uint8Array.from([56, 222, 215, 5, 7, 193, 74, 80]);

function resolveActionPath() {
  const requested = new URLSearchParams(window.location.search).get("action");
  const own = "solana-action:" + new URL(actionPath, window.location.origin).href;
  if (requested !== null && requested !== own) {
    throw Error("This page only accepts the ScholarFi register-achievement Action.");
  }
  return actionPath;
}

function messageFrom(error: unknown) {
  if (error instanceof Error) return error.message;
  return "Could not register the achievement.";
}

export function QuickRegisterAchievement() {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [card, setCard] = useState<Card>();
  const [status, setStatus] = useState("");
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch(resolveActionPath());
        if (!res.ok) throw Error("Could not load the card. Check the Action server terminal.");
        const data: Card = await res.json();
        if (active) setCard(data);
      } catch (error) {
        if (active) setStatus(messageFrom(error));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function registerAchievement() {
    if (!wallet.publicKey || !wallet.sendTransaction || busy) return;
    setBusy(true);
    setStatus("Preparing the transaction…");
    setSignature("");
    try {
      const res = await fetch(resolveActionPath(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: wallet.publicKey.toBase58() }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.message || "The server could not prepare the transaction.");
      if (data.type !== "transaction") throw Error("The Action did not return a transaction.");

      const tx = Transaction.from(Buffer.from(data.transaction, "base64"));
      const [ix] = tx.instructions;
      if (
        !tx.feePayer?.equals(wallet.publicKey) ||
        tx.instructions.length !== 1 ||
        !ix ||
        !ix.programId.equals(SCHOLARFI_LITE_PROGRAM_ID) ||
        !ix.keys[0]?.pubkey.equals(wallet.publicKey) ||
        !ix.keys[0]?.isSigner ||
        !ix.data.subarray(0, 8).equals(Buffer.from(REGISTER_ACHIEVEMENT_DISCRIMINATOR))
      ) {
        throw Error("The transaction is not a ScholarFi register_achievement instruction.");
      }
      if (!window.confirm(`${card?.description ?? "Register achievement"}. Review it in the wallet?`)) {
        setStatus("Cancelled before asking for a signature.");
        return;
      }

      const sent = await wallet.sendTransaction(tx, connection, {
        preflightCommitment: "confirmed",
      });
      setSignature(sent);
      setStatus("Sent. Waiting for confirmation…");
      for (let attempt = 0; attempt < 24; attempt++) {
        let signatureStatus;
        try {
          const response = await connection.getSignatureStatuses([sent]);
          signatureStatus = response.value[0];
        } catch {
          break;
        }
        if (signatureStatus?.err) {
          throw Error("The transaction failed on-chain. Check the signature in Explorer.");
        }
        if (
          signatureStatus?.confirmationStatus === "confirmed" ||
          signatureStatus?.confirmationStatus === "finalized"
        ) {
          setStatus("Achievement registered. Return to the vault and check the catalog.");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1250));
      }
      setStatus("Confirmation is still pending. Check the signature in Explorer before retrying.");
    } catch (error) {
      setStatus(messageFrom(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-4 px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">
        Workshop 5 · Solana Devnet
      </p>
      {card && (
        <>
          <img src={card.icon} width={56} height={56} alt="Achievement" />
          <h1 className="text-3xl font-bold">{card.title}</h1>
          <p className="text-neutral">{card.description}</p>
        </>
      )}
      <SolanaWalletButton />
      <button
        className="btn btn-primary w-fit"
        disabled={!card || !wallet.publicKey || busy}
        onClick={() => void registerAchievement()}
      >
        {card?.label ?? "Loading…"}
      </button>
      <p role="status">{status}</p>
      {signature && (
        <a
          className="link link-primary break-all"
          href={`https://explorer.solana.com/tx/${signature}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
        >
          View transaction in Explorer
        </a>
      )}
      <a className="link" href="/">
        Back to the vault
      </a>
    </main>
  );
}
