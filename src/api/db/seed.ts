import { readFile } from "node:fs/promises";
import { createPool, requireSyntheticDatabase } from "./pool.ts";
import { seedOperations } from "./seed-operations.ts";

requireSyntheticDatabase();
const fixture = JSON.parse(await readFile("db/fixtures/iloilo-walkthrough.json", "utf8"));
const pool = createPool();
try {
  await pool.query(
    `INSERT INTO phase0.walkthroughs (slug, fixture) VALUES ('iloilo-two-branch', $1)
      ON CONFLICT (slug) DO NOTHING`,
    [JSON.stringify(fixture)],
  );
  const { rows } = await pool.query<{ matches: boolean }>(
    "SELECT fixture = $1::jsonb AS matches FROM phase0.walkthroughs WHERE slug = 'iloilo-two-branch'",
    [JSON.stringify(fixture)],
  );
  if (!rows[0]?.matches) {
    throw new Error("Existing fixture differs. Use a fresh synthetic database or a versioned fixture.");
  }
  await seedOperations(pool, fixture);
  console.log("Verified two-branch Iloilo fixture.");
} finally {
  await pool.end();
}
