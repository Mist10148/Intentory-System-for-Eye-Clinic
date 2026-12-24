import { buildApp } from "./app.ts";
import { createPool } from "./db/pool.ts";
import { identityFromEnvironment } from "./ops/identity.ts";
import { mailerFromEnvironment } from "./ops/mail.ts";
import { encryptionKeys } from "./ops/sealing.ts";

const host = process.env.API_HOST ?? "127.0.0.1";
const port = Number(process.env.API_PORT ?? "3000");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("API_PORT must be an integer from 1 to 65535.");
}

// Stop here instead of failing on the first file or government number.
encryptionKeys();
const identity = identityFromEnvironment(host);
// The demo never sends anything outside, even if a mail server is configured.
const app = buildApp(createPool(), process.env.WEB_ORIGIN, identity, identity.mode === "demo" ? async () => {} : mailerFromEnvironment());
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void app.close().catch(() => { process.exitCode = 1; });
  });
}

await app.listen({ host, port });
