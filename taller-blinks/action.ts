import { AnchorProvider, BorshAccountsCoder, Program, type Idl, type Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";

import idlJson from "../src/idl/scholarfi_lite_contracts.json" with { type: "json" };

const STUDENT_LIST_SEED = Buffer.from("student_list");
const MAX_STUDENTS = 100;

const idl = idlJson as Idl & { address: string };
const addStudentIx = idl.instructions.find((ix) => ix.name === "add_student");
if (!addStudentIx) throw new Error("IDL is missing add_student.");

export const ADD_STUDENT_DISCRIMINATOR = Buffer.from(addStudentIx.discriminator);

export class ActionError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function parsePublicKey(value: unknown) {
  if (typeof value !== "string") throw new ActionError(400, "account must be a base58 string.");
  try {
    const pubkey = new PublicKey(value);
    if (pubkey.toBase58() !== value) throw Error();
    return pubkey;
  } catch {
    throw new ActionError(400, "Invalid public key.");
  }
}

export type Config = {
  teacher: PublicKey;
  student: PublicKey;
  origin: string;
  programId: PublicKey;
};

export function loadConfig(): Config {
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
  const origin = new URL(process.env.BLINK_ORIGIN ?? "http://localhost:5173").origin;
  const programId = new PublicKey(
    (process.env.BLINK_PROGRAM_ID ?? idl.address).trim(),
  );
  return { teacher, student, origin, programId };
}

export function findStudentListPda(teacher: PublicKey, programId: PublicKey) {
  const [pda] = PublicKey.findProgramAddressSync(
    [STUDENT_LIST_SEED, teacher.toBuffer()],
    programId,
  );
  return pda;
}

function programFor(config: Config) {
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

export function metadata(config: Config) {
  const student = config.student.toBase58();
  return {
    type: "action",
    title: "Quick add student · ScholarFi",
    icon: `${config.origin}/student.svg`,
    label: "Add student",
    description: `Devnet · Add ${student} to the teacher's roster. This does not transfer SOL. The teacher wallet must sign.`,
  };
}

export async function buildInstruction(config: Config) {
  const studentList = findStudentListPda(config.teacher, config.programId);
  const program = programFor(config);
  const ix = await program.methods
    .addStudent(config.student)
    .accounts({
      teacher: config.teacher,
      studentList,
    })
    .instruction();
  return { studentList, ix };
}

type Rpc = Pick<Connection, "getAccountInfo" | "getLatestBlockhash">;

export async function prepare(config: Config, account: unknown, rpc: Connection) {
  const signer = parsePublicKey(account);
  if (!signer.equals(config.teacher)) {
    throw new ActionError(403, "Only the teacher wallet can add this student.");
  }
  return prepareChecked(config, rpc);
}

export async function prepareChecked(config: Config, rpc: Rpc) {
  const { studentList, ix } = await buildInstruction(config);
  const info = await rpc.getAccountInfo(studentList, "confirmed");
  if (!info) {
    throw new ActionError(404, "Create the student list in the app before using this link.");
  }
  if (!info.owner.equals(config.programId)) {
    throw new ActionError(409, "The list account is not owned by the ScholarFi program.");
  }
  const coder = new BorshAccountsCoder(idl);
  let decoded: { teacher: PublicKey; students: PublicKey[] };
  try {
    decoded = (await coder.decode("StudentList", info.data)) as {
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
  if (students.some((entry) => entry.equals(config.student))) {
    throw new ActionError(409, "This student is already on the list.");
  }
  if (students.length >= MAX_STUDENTS) {
    throw new ActionError(409, "The student list is full.");
  }

  const blockhash = await rpc.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: config.teacher, ...blockhash }).add(ix);
  return {
    type: "transaction" as const,
    transaction: tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    message: "Add a student on Devnet. This is not a SOL transfer.",
  };
}
