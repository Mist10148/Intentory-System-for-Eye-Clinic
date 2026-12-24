import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { inTransaction, requireOwner } from "./access.ts";
import { OperationError, type Actor } from "./identity.ts";
import { body, object, roles, text, uuid } from "./validation.ts";

const email = { ...text(320, 3), pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" };
const password = text(1024, 8);
const grants = { type: "array", minItems: 1, maxItems: 100, uniqueItems: true,
  items: object({ branch: uuid, role: { type: "string", enum: roles } }) };
type Grant = { branch: string; role: string };
type Provider = (path: string, init: RequestInit, failure: string) => Promise<Response>;
type Verified = { user?: { id?: string; email?: string; email_confirmed_at?: string }; access_token?: string };

export async function requestAccess(pool: Pool, subject: string, address: string) {
  // Never reactivate former staff through public registration.
  const staff = await pool.query("SELECT id FROM ops.staff WHERE provider='supabase' AND subject=$1", [subject]);
  if (staff.rowCount) return;
  await pool.query(`INSERT INTO ops.access_requests(subject,email,name) VALUES ($1,$2,left($2,120))
    ON CONFLICT (subject) DO NOTHING`, [subject,address]);
  const { rows } = await pool.query("SELECT status FROM ops.access_requests WHERE subject=$1", [subject]);
  if (rows[0]?.status === "declined") throw new OperationError(403, "Access was declined. Contact the clinic owner.");
  if (rows[0]?.status === "pending") throw new OperationError(403, "Your request is awaiting owner approval.");
}

export function registerAccounts(app: FastifyInstance, pool: Pool, origin: string, provider: Provider,
  actor: (request: FastifyRequest) => Promise<Actor>) {
  function send(path: string, data: object, failure: string, token?: string) {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("authorization", "Bearer " + token);
    return provider(path, { method: token ? "PUT" : "POST", headers, body: JSON.stringify(data) }, failure);
  }
  app.post<{ Body: {email: string; password: string} }>("/api/auth/signup", { schema: body({email,password}) },
    async ({body: input}) => {
      const response = await send("signup", {email:input.email, password:input.password}, "Could not register. Check your details or sign in.");
      const data = await response.json() as Verified;
      if (data.access_token && data.user?.id && data.user.email_confirmed_at && data.user.email) {
        await requestAccess(pool,data.user.id,data.user.email);
      }
      return { sent: true };
    });
  app.post<{ Body: {email: string} }>("/api/auth/recover", { schema: body({email}) }, async ({body: input}) => {
    try {
      await send("recover", {email: input.email}, "Could not request recovery.");
    } catch (error) {
      if (!(error instanceof OperationError && error.statusCode === 401)) throw error;
    }
    return { sent: true };
  });
  type Confirm = { type: "signup" | "invite" | "recovery"; hash?: string; email?: string; code?: string; password?: string };
  app.post<{ Body: Confirm }>("/api/auth/confirm", { schema: body({
    type: {type:"string",enum:["signup","invite","recovery"]}, hash:text(512,10), email,
    code:{type:"string",pattern:"^[0-9]{6,10}$"}, password,
  },["type"]) }, async ({body: input}) => {
    const {type,hash,email,code,password} = input;
    if ((!hash && !(type === "recovery" && email && code)) || (type !== "signup" && !password)) {
      throw new OperationError(400,"Enter the email code or open a valid link.");
    }
    const response = await send("verify", hash ? {type,token_hash:hash} : {type,email,token:code},
      "This link or code is invalid or expired. Request a new one.");
    const {user,access_token} = await response.json() as Verified;
    if (!user?.id || !user.email || !user.email_confirmed_at || !access_token) {
      throw new OperationError(401,"Verification failed.");
    }
    if (type === "signup") {
      await requestAccess(pool,user.id,user.email);
    } else {
      await send("user", { password }, "Password change failed. Request a fresh reset and use a different password.", access_token);
    }
    return { confirmed:true };
  });

  const base = "/api/auth/access";
  app.get(base, async request => {
    requireOwner(await actor(request));
    const {rows} = await pool.query(`SELECT subject,email,requested_at AS "requestedAt" FROM ops.access_requests
      WHERE status='pending' ORDER BY requested_at`);
    return { requests:rows, canInvite:Boolean(process.env.SUPABASE_SECRET_KEY) };
  });
  type Decision = {action:"invite"|"approve"|"decline"; subject?:string; email?:string; name?:string; grants?:Grant[]};
  app.post<{ Body: Decision }>(base, {schema:body({
    action:{type:"string",enum:["invite","approve","decline"]},subject:uuid,email,name:text(120,1),grants,
  },["action"])},async request => {
    const owner = await actor(request);
    requireOwner(owner);
    const {action, email, grants, name} = request.body;
    let subject = request.body.subject;
    if (action !== "invite" && !subject) throw new OperationError(400,"Choose a request.");
    return inTransaction(pool,async db => {
      if (action !== "decline") {
        if (!grants?.length || !name?.trim()) throw new OperationError(400,"Enter a staff name and select permissions.");
        const branches = new Set(grants.map(g => g.branch));
        const active = await db.query("SELECT id FROM ops.branches WHERE active AND id=ANY($1::uuid[]) FOR SHARE", [[...branches]]);
        if (active.rowCount !== branches.size) throw new OperationError(409,"Select active branches.");
      }
      if (action === "invite") {
        const key = process.env.SUPABASE_SECRET_KEY;
        if (!email || !key) throw new OperationError(503,"Email invitations are not configured.");
        const response = await fetch(origin+"/auth/v1/invite", {
          method:"POST", redirect:"error", signal:AbortSignal.timeout(8000),
          headers:{apikey:key,"content-type":"application/json"}, body:JSON.stringify({email}),
        }).catch(() => { throw new OperationError(503,"Invitation delivery could not be confirmed. Check Supabase before retrying."); });
        if (!response.ok) throw new OperationError(409,"Invitation failed. Check for an existing account or pending request.");
        const invited = await response.json() as {id?:string; email?:string};
        if (!invited.id || invited.email?.toLowerCase() !== email.toLowerCase()) throw new OperationError(502,"Invitation could not be confirmed.");
        subject = invited.id;
        await db.query(`INSERT INTO ops.access_requests(subject,email,name,status,decided_by,decided_at)
          VALUES ($1,$2,$3,'invited',$4,now())`,[subject,email,name,owner.id]);
      } else {
        const result = await db.query(`UPDATE ops.access_requests SET status=$2,decided_by=$3,decided_at=now()
          WHERE subject=$1 AND status='pending'`,[subject,action === "approve" ? "approved" : "declined",owner.id]);
        if (!result.rowCount) throw new OperationError(409,"This request is no longer pending.");
      }
      if (action !== "decline") {
        const { rows } = await db.query("INSERT INTO ops.staff(provider,subject,name) VALUES ('supabase',$1,$2) RETURNING id",[subject,name!.trim()]);
        for (const {branch,role} of grants!) {
          await db.query("INSERT INTO ops.memberships(staff_id,branch_id,role) VALUES ($1,$2,$3)",[rows[0].id,branch,role]);
        }
      }
      return { saved:true };
    });
  });
}
