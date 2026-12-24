import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { requireOwner } from "./access.ts";
import { dateField, validDate } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { fileLink } from "./file-links.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { seal, sealPurpose } from "./sealing.ts";
import { staffBase } from "./staff-register.ts";
import { body, idParams, object, text, uuid } from "./validation.ts";

const types = ["application/pdf", "image/png", "image/jpeg"];
const kinds = ["photo", "contract", "nbi", "medical", "201"];
type Upload = { name: string; kind: string; mime: string; content: string; expiresOn: string | null };

export function registerStaffDocuments(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  const path = staffBase + "/:id/documents";
  app.get<{ Params: { id: string } }>(path, { schema: idParams }, async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query(`SELECT id,kind,name,mime,expires_on::text AS "expiresOn",created_at AS "createdAt"
      FROM ops.staff_documents WHERE employee_id=$1 ORDER BY created_at DESC,id`, [request.params.id])).rows;
  });
  app.post<{ Params: { id: string }; Body: Upload }>(path, {
    bodyLimit: 2_800_000,
    schema: { ...idParams, ...body({
      name: text(150, 1), kind: { type: "string", enum: kinds }, mime: { type: "string", enum: types },
      expiresOn: { anyOf: [dateField, { type: "null" }] },
      content: { type: "string", minLength: 4, maxLength: 2796204 },
    }) },
  }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { name, mime, kind, content, expiresOn } = request.body;
    const bytes = Buffer.from(content, "base64");
    const validSignature = mime === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-"
      : mime === "image/png" ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      : bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    if (!name.trim() || !validSignature || bytes.length > 2_097_152 || bytes.toString("base64") !== content ||
      (kind === "photo" && mime === "application/pdf")) {
      throw new OperationError(400, "Choose a valid PDF, PNG or JPEG up to 2 MiB. Staff photos must be images.");
    }
    const created = await createOnce(pool, request, actor, async (db) => {
      const id = randomUUID();
      const { sealed, version } = seal(bytes, sealPurpose.staffFile(id));
      const { rows: [saved] } = await db.query(`INSERT INTO ops.staff_documents(id,employee_id,branch_id,actor_id,kind,name,mime,expires_on,content,key_version)
        SELECT $8,id,branch_id,$2,$3,$4,$5,$6,$7,$9 FROM ops.staff_records WHERE id=$1 RETURNING id`,
      [request.params.id, actor.id, kind, name.trim(), mime, expiresOn ? validDate(expiresOn) : null, sealed, id, version]);
      if (!saved) throw new OperationError(404, "Employee record not found.");
      return saved;
    });
    return reply.code(201).send(created);
  });
  app.post<{ Params: { id: string; docId: string } }>(path + "/:docId/link", {
    schema: { params: object({ id: uuid, docId: uuid }) },
  }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { id, docId } = request.params;
    const { rowCount } = await pool.query("SELECT 1 FROM ops.staff_documents WHERE id=$1 AND employee_id=$2", [docId, id]);
    if (!rowCount) throw new OperationError(404, "Staff file not found.");
    return fileLink({ kind: "staff", id: docId, actorId: actor.id });
  });
}
