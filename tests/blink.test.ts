import test from "node:test";
import assert from "node:assert/strict";
import { BorshAccountsCoder, type Idl } from "@coral-xyz/anchor";
import { PublicKey, Transaction } from "@solana/web3.js";

import idlJson from "../src/idl/scholarfi_lite_contracts.json" with { type: "json" };
import {
  ActionError,
  ADD_STUDENT_DISCRIMINATOR,
  buildInstruction,
  findStudentListPda,
  metadata,
  prepare,
  prepareChecked,
  type Config,
} from "../taller-blinks/action.ts";
import {
  buildRegisterInstruction,
  prepareRegister,
  prepareRegisterChecked,
  REGISTER_ACHIEVEMENT_DISCRIMINATOR,
  registerMetadata,
  type RegisterConfig,
} from "../taller-blinks/registerAchievement.ts";

const idl = idlJson as Idl;
const teacher = new PublicKey(new Uint8Array(32).fill(8));
const student = new PublicKey(new Uint8Array(32).fill(9));
const programId = new PublicKey(idlJson.address);
const config: Config = {
  teacher,
  student,
  origin: "https://scholarfi.example",
  programId,
};

test("the card describes the same student as the instruction", async () => {
  const card = metadata(config);
  const { ix, studentList } = await buildInstruction(config);
  const tx = new Transaction({
    feePayer: teacher,
    recentBlockhash: new PublicKey(new Uint8Array(32).fill(5)).toBase58(),
  }).add(ix);
  const decoded = Transaction.from(
    tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
  );
  assert.equal(decoded.instructions.length, 1);
  assert.equal(decoded.signature, null);
  assert.ok(decoded.feePayer?.equals(teacher));
  const [instruction] = decoded.instructions;
  assert.ok(instruction);
  assert.equal(instruction.programId.toBase58(), programId.toBase58());
  assert.deepEqual(
    instruction.keys.map((key) => key.pubkey.toBase58()),
    [teacher.toBase58(), studentList.toBase58()],
  );
  assert.equal(instruction.keys.filter((key) => key.isSigner).length, 1);
  assert.ok(instruction.data.subarray(0, 8).equals(ADD_STUDENT_DISCRIMINATOR));
  assert.equal(new PublicKey(instruction.data.subarray(8, 40)).toBase58(), student.toBase58());
  assert.ok(card.description.includes(student.toBase58()));
  assert.equal(findStudentListPda(teacher, programId).toBase58(), studentList.toBase58());
});

test("POST rejects an invalid account and a foreign wallet before RPC", async () => {
  for (const [account, status] of [
    ["not-a-wallet", 400],
    [new PublicKey(new Uint8Array(32).fill(7)).toBase58(), 403],
  ] as const) {
    await assert.rejects(
      prepare(config, account, {} as never),
      (error: unknown) => error instanceof ActionError && error.status === status,
    );
  }
});

test("with simulated state, POST builds an unsigned add and rejects duplicates or a missing list", async () => {
  const { studentList } = await buildInstruction(config);
  const coder = new BorshAccountsCoder(idl);
  const listAccount = async (students: PublicKey[]) => ({
    data: Buffer.from(
      await coder.encode("StudentList", {
        teacher,
        bump: 1,
        students,
      }),
    ),
    owner: programId,
    lamports: 1,
    rentEpoch: 0,
    executable: false,
  });
  let account: Awaited<ReturnType<typeof listAccount>> | null = await listAccount([]);
  const rpc = {
    getAccountInfo: async (pubkey: PublicKey) => {
      assert.equal(pubkey.toBase58(), studentList.toBase58());
      return account;
    },
    getLatestBlockhash: async () => ({
      blockhash: new PublicKey(new Uint8Array(32).fill(4)).toBase58(),
      lastValidBlockHeight: 100,
    }),
  };
  const { transaction } = await prepareChecked(config, rpc as never);
  const tx = Transaction.from(Buffer.from(transaction, "base64"));
  assert.equal(tx.signature, null);
  assert.ok(tx.feePayer?.equals(teacher));
  assert.equal(tx.instructions.length, 1);

  account = await listAccount([student]);
  await assert.rejects(prepareChecked(config, rpc as never), /already on the list/);

  account = null;
  await assert.rejects(prepareChecked(config, rpc as never), /Create the student list/);
});

const registerConfig: RegisterConfig = {
  teacher,
  student,
  achievementId: 0n,
  title: "Quick achievement",
  kind: "token",
  origin: "https://scholarfi.example",
  programId,
};

test("the register card matches the register_achievement instruction", async () => {
  const card = registerMetadata(registerConfig);
  const { ix, achievement, studentList } = await buildRegisterInstruction(registerConfig);
  const tx = new Transaction({
    feePayer: teacher,
    recentBlockhash: new PublicKey(new Uint8Array(32).fill(5)).toBase58(),
  }).add(ix);
  const decoded = Transaction.from(
    tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
  );
  const [instruction] = decoded.instructions;
  assert.ok(instruction);
  assert.equal(instruction.programId.toBase58(), programId.toBase58());
  assert.ok(instruction.data.subarray(0, 8).equals(REGISTER_ACHIEVEMENT_DISCRIMINATOR));
  assert.ok(instruction.keys[0]?.pubkey.equals(teacher));
  assert.ok(instruction.keys.some((key) => key.pubkey.equals(studentList)));
  assert.ok(instruction.keys.some((key) => key.pubkey.equals(achievement)));
  assert.ok(card.description.includes(registerConfig.title));
  assert.ok(card.description.includes(student.toBase58()));
});

test("register POST rejects invalid account and foreign wallet before RPC", async () => {
  for (const [account, status] of [
    ["not-a-wallet", 400],
    [new PublicKey(new Uint8Array(32).fill(7)).toBase58(), 403],
  ] as const) {
    await assert.rejects(
      prepareRegister(registerConfig, account, {} as never),
      (error: unknown) => error instanceof ActionError && error.status === status,
    );
  }
});

test("register POST builds unsigned tx and rejects missing student or duplicate id", async () => {
  const { studentList, achievement } = await buildRegisterInstruction(registerConfig);
  const coder = new BorshAccountsCoder(idl);
  const listAccount = async (students: PublicKey[]) => ({
    data: Buffer.from(
      await coder.encode("StudentList", {
        teacher,
        bump: 1,
        students,
      }),
    ),
    owner: programId,
    lamports: 1,
    rentEpoch: 0,
    executable: false,
  });

  let list: Awaited<ReturnType<typeof listAccount>> | null = await listAccount([student]);
  let existingAchievement: { data: Buffer; owner: PublicKey; lamports: number; rentEpoch: number; executable: boolean } | null =
    null;

  const rpc = {
    getMultipleAccountsInfo: async (pubkeys: PublicKey[]) => {
      assert.deepEqual(
        pubkeys.map((key) => key.toBase58()),
        [studentList.toBase58(), achievement.toBase58()],
      );
      return [list, existingAchievement];
    },
    getLatestBlockhash: async () => ({
      blockhash: new PublicKey(new Uint8Array(32).fill(4)).toBase58(),
      lastValidBlockHeight: 100,
    }),
  };

  const { transaction } = await prepareRegisterChecked(registerConfig, rpc as never);
  const tx = Transaction.from(Buffer.from(transaction, "base64"));
  assert.equal(tx.signature, null);
  assert.ok(tx.feePayer?.equals(teacher));
  assert.equal(tx.instructions.length, 1);

  list = await listAccount([]);
  await assert.rejects(prepareRegisterChecked(registerConfig, rpc as never), /Add the student/);

  list = await listAccount([student]);
  existingAchievement = {
    data: Buffer.from([1]),
    owner: programId,
    lamports: 1,
    rentEpoch: 0,
    executable: false,
  };
  await assert.rejects(prepareRegisterChecked(registerConfig, rpc as never), /already exists/);
});
