import Fastify from "fastify";
import type { Pool } from "pg";

export function buildApp(pool: Pool, webOrigin?: string) {
  const app = Fastify({ logger: true });

  if (webOrigin) {
    const parsed = new URL(webOrigin);
    if (parsed.protocol !== "https:" || parsed.origin !== webOrigin) {
      throw new Error("WEB_ORIGIN must be an HTTPS origin without a trailing slash.");
    }
    app.addHook("onRequest", (request, reply, done) => {
      reply.header("Vary", "Origin");
      if (request.headers.origin === webOrigin) {
        reply.header("Access-Control-Allow-Origin", webOrigin);
      }
      done();
    });
  }

  app.get("/api/health/live", async (_request, reply) => {
    return reply.header("Cache-Control", "no-store").send({ status: "ok" });
  });
  app.get("/api/health/ready", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    try {
      const { rows } = await pool.query<{ ready: boolean }>(
        "SELECT to_regclass('phase0.walkthroughs') IS NOT NULL AND COALESCE(has_table_privilege(to_regclass('phase0.walkthroughs'), 'SELECT'), false) AS ready",
      );
      if (rows[0]?.ready) return { status: "ready" };
      app.log.warn("Database migration or runtime access is missing.");
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      app.log.warn({ code }, "Database readiness check failed.");
    }
    return reply.code(503).send({ status: "unavailable" });
  });
  app.addHook("onClose", async () => pool.end());

  return app;
}
