import { AnchorProvider, BN, BorshAccountsCoder, Program, type Idl, type Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

import idlJson from "../src/idl/scholarfi_lite_contracts.json" with { type: "json" };
import { ActionError, parsePublicKey } from "./action.ts";

const STUDENT_LIST_SEED = Buffer.from("student_list");
const ACHIEVEMENT_SEED = Buffer.from("achievement");

const idl = idlJson as Idl & { address: string };
const registerIx = idl.instructions.find((ix) => ix.name === "register_achievement");
if (!registerIx) throw new Error("IDL is missing register_achievement.");

export const REGISTER_ACHIEVEMENT_DISCRIMINATOR = Buffer.from(registerIx.discriminator);

export type AchievementKind = "token" | "nft";

export type RegisterConfig = {
  teacher: PublicKey;
  student: PublicKey;
  achievementId: bigint;
  title: string;
  kind: AchievementKind;
  origin: string;
  programId: PublicKey;
};

function u64ToLeBytes(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value);
  return buf;
}

export function findStudentListPda(teacher: PublicKey, programId: PublicKey) {
  const [pda] = PublicKey.findProgramAddressSync(
    [STUDENT_LIST_SEED, teacher.toBuffer()],
    programId,
  );
  return pda;
}

export function findAchievementPda(
  teacher: PublicKey,
  student: PublicKey,
  achievementId: bigint,
  programId: PublicKey,
) {
  const [pda] = PublicKey.findProgramAddressSync(
    [ACHIEVEMENT_SEED, teacher.toBuffer(), student.toBuffer(), u64ToLeBytes(achievementId)],
    programId,
  );
  return pda;
}

export function loadRegisterConfig(): RegisterConfig {
  if (!process.env.BLINK_TEACHER?.trim()) {
    throw Error("Set BLINK_TEACHER to the teacher's public key.");
  }
  if (!process.env.BLINK_STUDENT?.trim()) {
    throw Error("Set BLINK_STUDENT to the student's public key.");
  }
  const teacher = parsePublicKey(process.env.BLINK_TEACHER.trim());
  const student = parsePublicKey(process.env.BLINK_STUDENT.trim());
  if (teacher.equals(student)) {
    throw Error("BLINK_TEACHER and BLINK_STUDENT must be different addresses.");
  }

  const idRaw = process.env.BLINK_ACHIEVEMENT_ID?.trim() ?? "0";
  if (!/^\d+$/.test(idRaw)) {
    throw Error("BLINK_ACHIEVEMENT_ID must be a non-negative integer.");
  }
  const achievementId = BigInt(idRaw);

  const title = (process.env.BLINK_ACHIEVEMENT_TITLE ?? "Quick achievement").trim();
  if (!title) throw Error("BLINK_ACHIEVEMENT_TITLE cannot be empty.");
  if (new TextEncoder().encode(title).length > 128) {
    throw Error("BLINK_ACHIEVEMENT_TITLE exceeds 128 UTF-8 bytes.");
  }

  const kindRaw = (process.env.BLINK_ACHIEVEMENT_KIND ?? "token").trim().toLowerCase();
  if (kindRaw !== "token" && kindRaw !== "nft") {
    throw Error('BLINK_ACHIEVEMENT_KIND must be "token" or "nft".');
  }

  const origin = new URL(process.env.BLINK_ORIGIN ?? "http://localhost:5173").origin;
  const programId = new PublicKey((process.env.BLINK_PROGRAM_ID ?? idl.address).trim());

  return {
    teacher,
    student,
    achievementId,
    title,
    kind: kindRaw,
    origin,
    programId,
  };
}

function programFor(config: RegisterConfig) {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const wallet = {
    publicKey: config.teacher,
    signTransaction: async <T extends Transaction>(tx: T) => tx,
    signAllTransactions: async <T extends Transaction>(txs: T[]) => txs,
  } as Wallet;
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const programIdl = { ...idl, address: config.programId.toBase58() } as Idl;
  return new Program(programIdl, provider);
}

export function registerMetadata(config: RegisterConfig) {
  return {
    type: "action",
    title: "Register achievement · ScholarFi",
    icon: `${config.origin}/achievement.svg`,
    label: "Register achievement",
    description: `Devnet · ${config.title} (${config.kind}) · id ${config.achievementId} for ${config.student.toBase58()}. The teacher wallet must sign.`,
  };
}

export async function buildRegisterInstruction(config: RegisterConfig) {
  const studentList = findStudentListPda(config.teacher, config.programId);
  const achievement = findAchievementPda(
    config.teacher,
    config.student,
    config.achievementId,
    config.programId,
  );
  const program = programFor(config);
  const kind = config.kind === "nft" ? { nft: {} } : { token: {} };
  const ix = await program.methods
    .registerAchievement(new BN(config.achievementId.toString()), config.title, kind, null)
    .accounts({
      teacher: config.teacher,
      student: config.student,
      studentList,
      course: null,
      achievement,
      systemProgram: SystemProgram.programId,
    } as never)
    .instruction();
  return { studentList, achievement, ix };
}

type Rpc = Pick<Connection, "getAccountInfo" | "getLatestBlockhash" | "getMultipleAccountsInfo">;

export async function prepareRegister(config: RegisterConfig, account: unknown, rpc: Connection) {
  const signer = parsePublicKey(account);
  if (!signer.equals(config.teacher)) {
    throw new ActionError(403, "Only the teacher wallet can register this achievement.");
  }
  return prepareRegisterChecked(config, rpc);
}

export async function prepareRegisterChecked(config: RegisterConfig, rpc: Rpc) {
  const { studentList, achievement, ix } = await buildRegisterInstruction(config);
  const [listInfo, achievementInfo] = await rpc.getMultipleAccountsInfo(
    [studentList, achievement],
    "confirmed",
  );

  if (!listInfo) {
    throw new ActionError(404, "Create the student list in the app before using this link.");
  }
  if (!listInfo.owner.equals(config.programId)) {
    throw new ActionError(409, "The list account is not owned by the ScholarFi program.");
  }

  const coder = new BorshAccountsCoder(idl);
  let decoded: { teacher: PublicKey; students: PublicKey[] };
  try {
    decoded = (await coder.decode("StudentList", listInfo.data)) as {
      teacher: PublicKey;
      students: PublicKey[];
    };
  } catch {
    throw new ActionError(409, "The account is not a valid StudentList.");
  }

  const teacherKey =
    decoded.teacher instanceof PublicKey ? decoded.teacher : new PublicKey(decoded.teacher);
  if (!teacherKey.equals(config.teacher)) {
    throw new ActionError(409, "The list does not belong to the teacher on this card.");
  }

  const students = decoded.students.map((entry) =>
    entry instanceof PublicKey ? entry : new PublicKey(entry),
  );
  if (!students.some((entry) => entry.equals(config.student))) {
    throw new ActionError(
      404,
      "Add the student to the roster before registering this achievement.",
    );
  }

  if (achievementInfo) {
    throw new ActionError(
      409,
      `Achievement id ${config.achievementId} already exists for this student.`,
    );
  }

  const blockhash = await rpc.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: config.teacher, ...blockhash }).add(ix);
  return {
    type: "transaction" as const,
    transaction: tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    message: `Register achievement "${config.title}" on Devnet.`,
  };
}
