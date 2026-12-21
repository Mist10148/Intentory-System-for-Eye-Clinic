import { createHash, randomBytes } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { requireSyntheticDatabase } from "../db/pool.ts";
import { body, uuid } from "./validation.ts";

export type Actor = { id: string; name: string; owner: boolean };
export class OperationError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export type Identity =
  | { mode: "demo" }
  | { mode: "cognito"; userPoolId: string; clientId: string }
  | { mode: "disabled" };

export function identityFromEnvironment(host: string): Identity {
  const mode = process.env.AUTH_MODE;
  if (mode === "demo") {
    requireSyntheticDatabase();
    if (!["127.0.0.1", "::1"].includes(host)) {
      throw new Error("Demo sign-in requires a loopback API listener.");
    }
    return { mode };
  }
  if (mode === "cognito") {
    const { COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID } = process.env;
    if (!COGNITO_USER_POOL_ID || !COGNITO_CLIENT_ID) {
      throw new Error("Cognito requires COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID.");
    }
    return { mode, userPoolId: COGNITO_USER_POOL_ID, clientId: COGNITO_CLIENT_ID };
  }
  if (mode && mode !== "disabled") throw new Error("Unknown AUTH_MODE.");
  return { mode: "disabled" };
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

function bearer(request: FastifyRequest) {
  const match = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "");
  if (!match) throw new OperationError(401, "Sign in to continue.");
  return match[1]!;
}

export function registerIdentity(app: FastifyInstance, pool: Pool, identity: Identity) {
  const verifier = identity.mode === "cognito" ? CognitoJwtVerifier.create({
    userPoolId: identity.userPoolId,
    clientId: identity.clientId,
    tokenUse: "access",
  }) : null;
  app.get("/api/auth/options", async () => ({ mode: identity.mode }));

  if (identity.mode === "demo") {
    app.get("/api/auth/demo-users", async () => {
      const { rows } = await pool.query("SELECT id, name FROM ops.staff WHERE provider = 'demo' AND active ORDER BY name");
      return rows;
    });
    app.post<{ Body: { staffId: string } }>("/api/auth/demo-session", { schema: body({ staffId: uuid }) }, async (request, reply) => {
      const token = randomBytes(32).toString("base64url");
      const result = await pool.query(
        `INSERT INTO ops.demo_sessions (token_digest, staff_id, expires_at)
         SELECT $1, id, now() + interval '2 hours' FROM ops.staff
         WHERE id = $2 AND provider = 'demo' AND active`,
        [digest(token), request.body.staffId],
      );
      if (!result.rowCount) throw new OperationError(404, "Demo account unavailable.");
      return reply.code(201).send({ token });
    });
    app.delete("/api/auth/demo-session", async (request, reply) => {
      await pool.query("DELETE FROM ops.demo_sessions WHERE token_digest = $1", [digest(bearer(request))]);
      return reply.code(204).send();
    });
  }

  return async function currentActor(request: FastifyRequest): Promise<Actor> {
    if (identity.mode === "disabled") throw new OperationError(401, "Staff sign-in is unavailable.");
    const token = bearer(request);
    if (identity.mode === "demo") {
      const { rows } = await pool.query<Actor>(
        `SELECT s.id, s.name, s.owner FROM ops.staff s
         JOIN ops.demo_sessions d ON d.staff_id = s.id
         WHERE d.token_digest = $1 AND d.expires_at > now() AND s.active AND s.provider = 'demo'`,
        [digest(token)],
      );
      if (rows[0]) return rows[0];
    } else if (verifier) {
      let subject: string;
      try {
        subject = (await verifier.verify(token)).sub;
      } catch {
        throw new OperationError(401, "Invalid or expired session.");
      }
      const { rows } = await pool.query<Actor>(
        "SELECT id, name, owner FROM ops.staff WHERE provider = 'cognito' AND subject = $1 AND active",
        [subject],
      );
      if (rows[0]) return rows[0];
      throw new OperationError(403, "No active staff account is assigned to this identity.");
    }
    throw new OperationError(401, "Invalid or expired session.");
  };
}

export type CurrentActor = ReturnType<typeof registerIdentity>;
