// Import this first in a check. It keeps checks on optical_test, away from the demo data in optical_dev.
import { requireSyntheticDatabase } from "../src/api/db/pool.ts";

const url = requireSyntheticDatabase();
url.pathname = "/optical_test";
process.env.DATABASE_URL = url.href;
await import("../src/api/db/migrate.ts");
await import("../src/api/db/seed.ts");
