import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { OperationError } from "./identity.ts";
import { readLink, sealPurpose, signLink, unseal } from "./sealing.ts";
import { object } from "./validation.ts";

const lifetime = 2 * 60_000;
const sources = {
  staff: { table: "staff_documents", type: "mime", purpose: sealPurpose.staffFile },
  clinical: { table: "clinical_documents", type: "media_type", purpose: sealPurpose.clinicalFile },
} as const;
type Claims = { kind: keyof typeof sources; id: string; actorId: string };

// The route that calls this has already checked the person's access and logged the opening.
export function fileLink(claims: Claims) {
  const expiresAt = Date.now() + lifetime;
  return { url: "/files/" + signLink(claims, expiresAt), expiresAt: new Date(expiresAt).toISOString() };
}

export function registerFileLinks(app: FastifyInstance, pool: Pool) {
  app.get<{ Params: { token: string } }>("/api/files/:token", {
    schema: { params: object({ token: { type: "string", maxLength: 600 } }) },
  }, async (request, reply) => {
    const claims = readLink<Claims>(request.params.token);
    if (!claims) throw new OperationError(404, "This file link has expired. Open the file again from the record.");
    const source = sources[claims.kind];
    const { rows: [file] } = await pool.query<{ content: Buffer; type: string; name: string; version: number | null }>(
      `SELECT d.content,d.${source.type} AS type,d.name,d.key_version AS version FROM ops.${source.table} d
       WHERE d.id=$1 AND EXISTS (SELECT 1 FROM ops.staff s WHERE s.id=$2 AND s.active)`, [claims.id, claims.actorId]);
    if (!file) throw new OperationError(404, "File not found.");
    const content = unseal(file.content, file.version, source.purpose(claims.id));
    return reply.type(file.type).headers({
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    }).send(content);
  });
}
