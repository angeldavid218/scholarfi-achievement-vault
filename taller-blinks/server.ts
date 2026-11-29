import { createServer } from "node:http";
import { Connection } from "@solana/web3.js";

import {
  ActionError,
  loadConfig,
  metadata as addStudentMetadata,
  prepare as prepareAddStudent,
} from "./action.ts";
import {
  loadRegisterConfig,
  prepareRegister,
  registerMetadata,
} from "./registerAchievement.ts";

const addStudentConfig = loadConfig();
const registerConfig = loadRegisterConfig();
const addStudentApi = "/api/actions/add-student";
const registerApi = "/api/actions/register-achievement";
const rpc = new Connection(
  process.env.BLINK_RPC_URL || "https://api.devnet.solana.com",
  "confirmed",
);

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

createServer(async (req, res) => {
  const json = (status: number, body: unknown) => {
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  };
  try {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const known = [addStudentApi, registerApi, "/actions.json"];
    if (!known.includes(path)) {
      return json(404, { message: "Unknown route." });
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    if (path === "/actions.json" && req.method === "GET") {
      return json(200, {
        rules: [
          { pathPattern: "/add-student", apiPath: addStudentApi },
          { pathPattern: addStudentApi, apiPath: addStudentApi },
          { pathPattern: "/register-achievement", apiPath: registerApi },
          { pathPattern: registerApi, apiPath: registerApi },
        ],
      });
    }
    if (path === addStudentApi && req.method === "GET") {
      return json(200, addStudentMetadata(addStudentConfig));
    }
    if (path === registerApi && req.method === "GET") {
      return json(200, registerMetadata(registerConfig));
    }
    if (
      (path === addStudentApi || path === registerApi) &&
      req.method === "POST"
    ) {
      let bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 4096) throw new ActionError(413, "Request is too large.");
        chunks.push(chunk);
      }
      let body: { account?: unknown };
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new ActionError(400, "Invalid JSON.");
      }
      if (path === addStudentApi) {
        return json(200, await prepareAddStudent(addStudentConfig, body?.account, rpc));
      }
      return json(200, await prepareRegister(registerConfig, body?.account, rpc));
    }
    return json(405, { message: "Method not allowed." });
  } catch (error) {
    if (error instanceof ActionError) return json(error.status, { message: error.message });
    console.error(error instanceof Error ? error.name : "Error");
    json(503, {
      message:
        "Could not prepare the transaction. Check the IDL, Devnet deployment, and RPC connection.",
    });
  }
}).listen(8787, "127.0.0.1", () => console.log("Action listening on 127.0.0.1:8787"));
