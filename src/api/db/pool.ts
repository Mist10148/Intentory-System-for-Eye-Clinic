import pg from "pg";

export function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must be a PostgreSQL URL.");
  }
  for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) {
    if (url.searchParams.has(key)) {
      throw new Error("Set database TLS with DB_TLS and NODE_EXTRA_CA_CERTS.");
    }
  }

  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!local && process.env.DB_TLS !== "true") {
    throw new Error("Remote PostgreSQL connections require DB_TLS=true.");
  }

  return new pg.Pool({
    connectionString,
    ssl: process.env.DB_TLS === "true" ? { rejectUnauthorized: true } : false,
    max: 5,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 5_000,
  });
}

export function requireSyntheticDatabase() {
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Error("Set DATABASE_URL for the local synthetic database.");
  }
  if (
    !["local", "test"].includes(process.env.APP_ENV ?? "") ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !/^\/optical_(dev|test|check_[0-9a-f]{32})$/.test(url.pathname)
  ) {
    throw new Error("Synthetic operations require local/test mode and a loopback development, test or check database.");
  }
  return url;
}
