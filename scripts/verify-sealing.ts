import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../src/api/app.ts";
import { readLink, seal, signLink, unseal } from "../src/api/ops/sealing.ts";

// Government numbers and files must be unreadable in the database, and a file link must stop working by itself.
export async function verifySealing(connectionString: string) {
  const text = "SYNTH-SEALED-7391";
  const pdf = Buffer.from("%PDF-1.4\nSynthetic sealed file\n%%EOF");
  const { sealed, version } = seal(text, "record:1");
  assert.equal(unseal(sealed, version, "record:1").toString(), text);
  assert(!sealed.includes(text), "The stored form does not contain the number");
  assert.notDeepEqual(seal(text, "record:1").sealed, sealed, "The same number never looks the same twice");
  assert.throws(() => unseal(sealed, version, "record:2"), "A value copied to another record does not open");
  const damaged = Buffer.from(sealed);
  damaged[damaged.length - 1]! ^= 1;
  assert.throws(() => unseal(damaged, version, "record:1"), "A changed value does not open");
  const soon = Date.now() + 60_000;
  const link = signLink({ id: "a" }, soon);
  assert.equal(readLink<{ id: string }>(link)?.id, "a");
  assert.equal(readLink(signLink({ id: "a" }, Date.now() - 1)), null, "An expired link is refused");
  const forged = Buffer.from(JSON.stringify({ id: "b", expiresAt: soon, version })).toString("base64url");
  assert.equal(readLink(forged + "." + link.split(".")[1]), null, "An edited link is refused");
  assert.equal(readLink("nonsense"), null);

  const environment = process.env.APP_ENV, keys = process.env.DATA_ENCRYPTION_KEYS;
  delete process.env.DATA_ENCRYPTION_KEYS;
  process.env.APP_ENV = "production";
  try { assert.throws(() => seal("x", "y"), /DATA_ENCRYPTION_KEYS/, "A live server refuses to run without a key"); }
  finally { process.env.APP_ENV = environment; if (keys) process.env.DATA_ENCRYPTION_KEYS = keys; }

  const pool = new Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  const send = (method: "GET" | "POST" | "PUT", path: string, token?: string, payload?: object) => app.inject({ method, url: "/api" + path, payload,
    headers: token ? { authorization: "Bearer " + token } : {} });
  try {
    const login = async (name: string) => {
      const { rows: [person] } = await pool.query("SELECT id FROM ops.staff WHERE provider='demo' AND active AND name=$1", [name]);
      return { id: person.id as string, token: (await send("POST", "/auth/demo-session", undefined, { staffId: person.id })).json().token as string };
    };
    const [owner, clinician, counter] = await Promise.all(["Demo Owner", "Demo Optometrist", "Demo Counter Staff"].map(login));
    const branch = (await pool.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'")).rows[0].id as string;
    const employee = (await send("POST", "/staff-records", owner!.token, { employeeNo: "SEALED-1", branchId: branch, staffId: null,
      profile: { name: "Sealed Example", position: "Cashier", employment: "regular", hiredOn: "2024-03-01", birthDate: "1990-01-01", phone: "Demo",
        address: "Demo", emergencyContact: "Demo", gsisApplicable: false, licenseExpiresOn: "" } })).json().id as string;
    const record = "/staff-records/" + employee;
    assert.equal((await send("PUT", record + "/identifiers/TIN", owner!.token, { value: text })).statusCode, 204);
    const staffFile = (await send("POST", record + "/documents", owner!.token, { name: "contract.pdf", kind: "contract", mime: "application/pdf",
      expiresOn: null, content: pdf.toString("base64") })).json().id as string;
    const patient = (await send("POST", `/clinical/${branch}/patients`, clinician!.token,
      { firstName: "Sealed", lastName: "Example", middleName: "", birthDate: "1991-05-04", profile: {} })).json().id as string;
    const clinicalFile = (await send("POST", `/clinical/${branch}/patients/${patient}/documents`, clinician!.token,
      { name: "scan.pdf", category: "Other document", encounterId: null, content: pdf.toString("base64") })).json().id as string;

    const stored = async () => ({
      identifiers: (await pool.query("SELECT value,sealed,key_version AS version FROM ops.staff_identifiers WHERE employee_id=$1 ORDER BY field", [employee])).rows,
      files: (await pool.query(`SELECT content,key_version AS version FROM ops.staff_documents WHERE id=$1
        UNION ALL SELECT content,key_version FROM ops.clinical_documents WHERE id=$2`, [staffFile, clinicalFile])).rows,
    });
    const check = async (keyVersion: number) => {
      const { identifiers, files } = await stored();
      assert(identifiers.every((row) => row.value === null && row.version === keyVersion && !row.sealed.includes(text)));
      assert(files.length === 2 && files.every((row) => row.version === keyVersion && !row.content.includes("Synthetic")));
      assert.equal((await send("GET", record, owner!.token)).json().identifiers.find((row: { field: string }) => row.field === "TIN").masked, "••••7391");
      assert.equal((await send("POST", record + "/identifiers/TIN/reveal", owner!.token)).json().value, text);
      for (const [path, token] of [[`${record}/documents/${staffFile}/link`, owner!.token], [`/clinical/${branch}/documents/${clinicalFile}/link`, clinician!.token]] as const) {
        assert.equal((await send("POST", path, counter!.token)).statusCode, 403, "Counter staff cannot open the file");
        const { url } = (await send("POST", path, token)).json();
        const opened = await send("GET", url);
        assert.equal(opened.statusCode, 200);
        assert.deepEqual(opened.rawPayload, pdf);
        assert.match(String(opened.headers["cache-control"]), /no-store/);
      }
    };
    await check(1);
    const log = (await pool.query("SELECT coalesce(string_agg(new_values::text||old_values::text,' '),'') AS text FROM ops.audit_log WHERE entity='staff_identifiers'")).rows[0].text;
    assert(!log.includes("7391") && !log.includes("\\\\x"), "The activity log keeps neither the number nor its stored form");

    const expired = signLink({ kind: "staff", id: staffFile, actorId: owner!.id }, Date.now() - 1);
    assert.equal((await send("GET", "/files/" + expired)).statusCode, 404);
    const left = signLink({ kind: "staff", id: staffFile, actorId: randomUUID() }, Date.now() + 60_000);
    assert.equal((await send("GET", "/files/" + left)).statusCode, 404, "A link stops working when the account is switched off");

    // Records saved before encryption, then a key change. Both must keep every value readable.
    await pool.query("INSERT INTO ops.staff_identifiers (employee_id,field,value) VALUES ($1,'SSS','SYNTH-OLD-5520')", [employee]);
    await pool.query("UPDATE ops.staff_documents SET content=$2,key_version=NULL WHERE id=$1", [staffFile, pdf]);
    assert.equal((await send("GET", record, owner!.token)).json().identifiers.find((row: { field: string }) => row.field === "SSS").masked, "••••5520");
    const encrypt = () => {
      const run = spawnSync(process.execPath, ["src/api/db/encrypt-records.ts"], { env: { ...process.env, DATABASE_URL: connectionString }, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      assert(!run.stdout.includes("5520"));
      return run.stdout;
    };
    encrypt();
    await check(1);
    assert.equal((await send("POST", record + "/identifiers/SSS/reveal", owner!.token)).json().value, "SYNTH-OLD-5520");
    assert.match(encrypt(), /numbers sealed: 0\.[\s\S]*documents sealed: 0\.[\s\S]*documents sealed: 0\./, "Running it again changes nothing");
    if (!keys) {
      const first = createHash("sha256").update("synthetic development records").digest("base64");
      process.env.DATA_ENCRYPTION_KEYS = `1:${first},2:${randomBytes(32).toString("base64")}`;
      try { encrypt(); await check(2); } finally { delete process.env.DATA_ENCRYPTION_KEYS; }
    }
  } finally {
    await app.close();
  }
  console.log("Sealed records passed for storage, tampering, expiring links, older records, key changes and the activity log.");
}
