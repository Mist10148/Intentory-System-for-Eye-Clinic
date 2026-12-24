import { registerAccounts, requestAccess } from "./accounts.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { requireSyntheticDatabase } from "../db/pool.ts";
import { body, text, uuid } from "./validation.ts";

export type Actor = { id: string; name: string; owner: boolean };
// Holds the signed-in person for the length of one request.
export const requestActor = new AsyncLocalStorage<{ id?: string }>();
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
  | { mode: "supabase"; origin: string; publishableKey: string }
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
  if (mode === "supabase") {
    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env;
    if (!SUPABASE_URL || !/^sb_publishable_[\w-]+$/.test(SUPABASE_PUBLISHABLE_KEY ?? "")) {
      throw new Error("Supabase Auth requires SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.");
    }
    const url = new URL(SUPABASE_URL);
    if (url.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
        url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("SUPABASE_URL must be the HTTPS origin of your Supabase project.");
    }
    return { mode, origin: url.origin, publishableKey: SUPABASE_PUBLISHABLE_KEY! };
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

  async function staffActor(provider: "cognito" | "supabase", subject: string) {
    const { rows } = await pool.query<Actor>(
      "SELECT id, name, owner FROM ops.staff WHERE provider = $1 AND subject = $2 AND active", [provider, subject],
    );
    if (rows[0]) return rows[0];
    throw new OperationError(403, "No active staff account is assigned to this identity.");
  }

  async function supabaseRequest(path: string, init: RequestInit, failure: string) {
    if (identity.mode !== "supabase") throw new OperationError(503, "Supabase sign-in is unavailable.");
    const headers = new Headers(init.headers);
    headers.set("apikey", identity.publishableKey);
    const response = await fetch(identity.origin + "/auth/v1/" + path, {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(5000),
    }).catch(() => { throw new OperationError(503, "Supabase sign-in is temporarily unavailable."); });
    if (response.status === 429) throw new OperationError(429, "Too many sign-in attempts. Try again later.");
    if (!response.ok) {
      if (response.status >= 500) throw new OperationError(503, "Supabase sign-in is temporarily unavailable.");
      throw new OperationError(401, failure);
    }
    return response;
  }

  async function supabaseActor(token: string, login = false) {
    const response = await supabaseRequest("user", { headers: { authorization: "Bearer " + token } },
      "Invalid or expired session.");
    const user = await response.json() as { id?: string; email?: string; email_confirmed_at?: string; role?: string; is_anonymous?: boolean };
    if (!user.id || !user.email_confirmed_at || user.role !== "authenticated" || user.is_anonymous) {
      throw new OperationError(401, "Invalid or expired session.");
    }
    if (login && user.email && user.email_confirmed_at) await requestAccess(pool, user.id, user.email);
    return staffActor("supabase", user.id);
  }

  if (identity.mode === "supabase") {
    app.post<{ Body: { email: string; password: string } }>("/api/auth/supabase-session", {
      schema: body({ email: text(320, 1), password: text(1024, 1) }),
    }, async (request) => {
      const response = await supabaseRequest("token?grant_type=password", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: request.body.email.trim(), password: request.body.password }),
      }, "Check your email and password.");
      const session = await response.json() as { access_token?: string; token_type?: string };
      if (!session.access_token || session.token_type?.toLowerCase() !== "bearer") {
        throw new OperationError(503, "Supabase sign-in is temporarily unavailable.");
      }
      await supabaseActor(session.access_token, true);
      return { token: session.access_token };
    });
    app.delete("/api/auth/supabase-session", async (request, reply) => {
      await supabaseRequest("logout?scope=local", {
        method: "POST", headers: { authorization: "Bearer " + bearer(request) },
      }, "Invalid or expired session.");
      return reply.code(204).send();
    });
  }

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

  async function currentActor(request: FastifyRequest) {
    const actor = await resolveActor(request);
    const store = requestActor.getStore();
    if (store) store.id = actor.id;
    return actor;
  }

  async function resolveActor(request: FastifyRequest): Promise<Actor> {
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
      return staffActor("cognito", subject);
    } else if (identity.mode === "supabase") {
      return supabaseActor(token);
    }
    throw new OperationError(401, "Invalid or expired session.");
  }
  if (identity.mode === "supabase") registerAccounts(app, pool, identity.origin, supabaseRequest, currentActor);
  return currentActor;
}

export type CurrentActor = ReturnType<typeof registerIdentity>;
