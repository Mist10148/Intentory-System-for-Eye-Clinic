import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import readExcelFile from "read-excel-file/node";
import { buildApp } from "../src/api/app.ts";
import { importColumns, readCsv, readTable, type ImportKind } from "../src/api/ops/import-columns.ts";

export async function verifyImports(connectionString: string) {
  const pool = new Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  try {
    const login = async (name: string) => {
      const { rows: [person] } = await pool.query("SELECT id FROM ops.staff WHERE provider='demo' AND active AND name=$1", [name]);
      return (await app.inject({ method: "POST", url: "/api/auth/demo-session", payload: { staffId: person.id } })).json().token as string;
    };
    const owner = await login("Demo Owner"), counter = await login("Demo Counter Staff"), clinician = await login("Demo Optometrist");
    const send = async (method: "GET" | "POST", path: string, status = 200, payload?: object, token = owner, key?: string) => {
      const reply = await app.inject({ method, url: "/api" + path, payload, headers: { authorization: "Bearer " + token, ...(key ? { "idempotency-key": key } : {}) } });
      assert.equal(reply.statusCode, status, path + " " + reply.body.slice(0, 300));
      return reply.json();
    };
    const branch = (await pool.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'")).rows[0].id as string;
    const pavia = (await pool.query("SELECT id FROM ops.branches WHERE code='PAVIA-DEMO'")).rows[0].id as string;
    const count = async (table: string) => (await pool.query(`SELECT count(*)::int AS n FROM ops.${table}`)).rows[0].n as number;
    const file = (kind: ImportKind, csv: string, branchId: string | null = null, addPossibleMatches = false) =>
      ({ kind, branchId, addPossibleMatches, rows: readTable(kind, readCsv(csv)).rows });
    const preview = (upload: object, status = 200, token = owner) => send("POST", "/imports/preview", status, upload, token);
    const add = (upload: object, adding: number, status = 200, token = owner, key?: string) =>
      send("POST", "/imports", status, { ...upload, fileName: "check.csv", adding }, token, key);
    const results = (plan: { rows: { status: string }[] }) => plan.rows.map((row) => row.status).join(" ");

    // Reading files
    assert.deepEqual(readCsv('\uFEFFa,"b, ""c""\r\nd"\r\n1,\n'), [["a", 'b, "c"\r\nd'], ["1", ""]]);
    assert.throws(() => readTable("products", [["SKU", "Name"], ["A", "B"]]), /Missing column: Category/);
    assert.throws(() => readTable("stock", [["SKU", "Qty", "Quantity"], ["A", "1", "2"]]), /Two columns/);
    const sparse = readTable("stock", [["", ""], ["sku *", "QTY", "Note"], ["A", "1", "x"], ["", "", ""], ["B", "2", ""]]);
    assert.deepEqual([sparse.rows.map((row) => row.line), sparse.ignored], [[3, 5], ["Note"]]);
    for (const kind of ["products", "stock", "patients"] as const) {
      const reply = await app.inject({ url: "/api/imports/template/" + kind, headers: { authorization: "Bearer " + owner } });
      const [sheet] = await readExcelFile(reply.rawPayload);
      assert.deepEqual(sheet!.data[0], importColumns[kind].map((column) => column.heading + (column.required ? " *" : "")));
      assert(sheet!.data.slice(1).every((row) => row.every((cell) => !cell)), "The template's first sheet has no example rows to import by mistake");
    }

    // Products
    const goods = file("products", `SKU,Name,Category,Price,Barcode,Reorder point
imp-1,Import frame,frames,"1,500.50",0012345,3
IMP-2,Import cloth,Accessories,,,
IMP-1,Again,Frames,,,
IMP-3,Bad price,Frames,free,,
IMP-4,Bad group,Shoes,,,
,No code,Frames,,,
IMP-5,Same barcode,Frames,,0012345,`);
    const plan = await preview(goods);
    assert.equal(results(plan), "add add error error error error error");
    assert.match(plan.rows[2].message, /already on row 2/);
    assert.match(plan.rows[6].message, /barcode is already on row 2/);
    assert.equal(plan.adding, 2);
    await preview(goods, 403, counter);
    await add(goods, 3, 409);
    const products = await count("products");
    const key = randomUUID();
    const first = await add(goods, 2, 200, owner, key);
    assert.deepEqual(await add(goods, 2, 200, owner, key), first, "A repeated send returns the first result");
    assert.equal(await count("products"), products + 2);
    const { rows: [frame] } = await pool.query("SELECT id,sku,barcode,category,reorder_point FROM ops.products WHERE sku='IMP-1'");
    assert.deepEqual([frame.barcode, frame.category, frame.reorder_point], ["0012345", "Frames", 3]);
    const prices = await pool.query("SELECT DISTINCT unit_price::int AS price FROM ops.checkout_prices WHERE product_id=$1", [frame.id]);
    assert.deepEqual(prices.rows, [{ price: 150050 }]);
    assert.equal(results(await preview(goods)), "leave leave error error error error error", "The same file adds nothing the second time");

    // Opening stock
    const shelf = file("stock", "SKU,Quantity\nIMP-1,8\nIMP-2,0\nNOPE,4\nimp-1,3\n", branch);
    assert.equal(results(await preview(shelf)), "add leave error error");
    await preview(shelf, 403, counter);
    await preview({ ...shelf, branchId: null }, 400);
    const onHand = async (at: string) => Number((await pool.query("SELECT on_hand FROM ops.position_balances WHERE branch_id=$1 AND product_id=$2", [at, frame.id])).rows[0]?.on_hand ?? 0);
    const opening = await add(shelf, 1);
    assert.equal(await onHand(branch), 8);
    assert.equal(await onHand(pavia), 0);
    assert.equal(results(await preview(shelf)), "leave leave error error");
    assert.deepEqual(await send("POST", `/imports/${opening.id}/undo`), { undone: 1, kept: 0 });
    assert.equal(await onHand(branch), 0);
    await send("POST", `/imports/${opening.id}/undo`, 409);
    const again = await add(shelf, 1);
    await send("POST", "/inventory/adjustments", 200, { branchId: branch, productId: frame.id, kind: "issue", quantity: 1, reason: "Synthetic use", requestKey: randomUUID() }, counter);
    assert.deepEqual(await send("POST", `/imports/${again.id}/undo`), { undone: 0, kept: 1 }, "Used stock is never taken back");
    assert.equal(await onHand(branch), 7);

    // Undoing products keeps the one with stock history
    assert.deepEqual(await send("POST", `/imports/${first.id}/undo`), { undone: 1, kept: 1 });
    assert.equal(await count("products"), products + 1);
    assert.equal((await pool.query("SELECT 1 FROM ops.products WHERE sku='IMP-2'")).rowCount, 0);

    // Patients
    const people = file("patients", `Last name,First name,Birth date,Sex,Phone
Importé,Ana,1990-05-31,f,9170000001
Importe,Ben,1991-02-30,,
Importe,Cara,31/05/1990,,
Importe,Dan,2999-01-01,,
Importe,Eli,1980-04-03,x,
Importe,Fe,1980-04-03,,12
IMPORTÉ,ANA,1990-05-31,,
`, branch);
    const list = await preview(people, 200, counter);
    assert.equal(results(list), "add error error error error error error");
    assert.match(list.rows[1].message, /real date/);
    const patients = await count("patients");
    const saved = await add(people, 1, 200, counter);
    const { rows: [ana] } = await pool.query("SELECT id,home_branch_id AS home,profile FROM ops.patients WHERE last_name='Importé'");
    assert.deepEqual([ana.home, ana.profile], [branch, { sex: "Female", mobile: "09170000001" }]);
    assert.equal(results(await preview(people, 200, counter)), "leave error error error error error error");
    const alike = file("patients", "Last name,First name,Birth date,Phone\nImporte,Ana,1992-01-01,0917 000 0001\nImporte,Andrea,1990-05-31,\nNobody,Else,1970-01-01,\n", branch);
    const close = await preview(alike, 200, counter);
    assert.equal(results(close), "check check add");
    assert.equal(close.adding, 1, "Possible matches wait for a person to decide");
    assert.equal((await preview({ ...alike, addPossibleMatches: true }, 200, counter)).adding, 3);
    const second = await add({ ...alike, addPossibleMatches: true }, 3, 200, counter);
    assert.equal(await count("patients"), patients + 4);

    // Undo removes unused records only, and leaves a trace
    const { rows: [nobody] } = await pool.query("SELECT id FROM ops.patients WHERE last_name='Nobody'");
    await send("GET", `/clinical/${branch}/patients/${nobody.id}`, 200, undefined, clinician);
    await send("PUT" as "POST", `/clinical/${branch}/patients/${nobody.id}`, 200, { firstName: "Else", lastName: "Nobody", middleName: "", birthDate: "1970-01-01", profile: { city: "Pavia" }, acknowledgeDuplicate: true }, counter);
    assert.deepEqual(await send("POST", `/imports/${second.id}/undo`, 200, undefined, counter), { undone: 2, kept: 1 });
    await send("POST", `/imports/${saved.id}/undo`, 200, undefined, counter);
    assert.equal(await count("patients"), patients + 1);
    assert.equal((await pool.query("SELECT 1 FROM ops.audit_log WHERE entity='patients' AND action='removed'")).rowCount, 3);
    const history = await send("GET", "/imports", 200, undefined, counter) as { kind: string }[];
    assert(history.length === 2 && history.every((batch) => batch.kind === "patients"), "Counter staff see patient imports only");
    await send("POST", `/imports/${first.id}/undo`, 403, undefined, counter);

    // A full file stays quick enough to preview while someone waits
    const many = { kind: "patients", branchId: branch, addPossibleMatches: false, rows: Array.from({ length: 1000 }, (_, index) => ({ line: index + 2,
      values: { lastName: "Bulk" + "abcdefghij"[index % 10] + "abcdefghij"[Math.floor(index / 10) % 10] + "abcdefghij"[Math.floor(index / 100)], firstName: "Row", birthDate: "1985-03-04" } })) };
    const started = performance.now();
    assert.equal((await preview(many)).adding, 1000);
    const checked = performance.now();
    const bulk = await add(many, 1000);
    const took = performance.now();
    assert.deepEqual(await send("POST", `/imports/${bulk.id}/undo`), { undone: 1000, kept: 0 });
    console.log(`Imports passed for file reading, row errors, duplicates, safe repeats and undo. 1000 patients: preview ${Math.round(checked - started)} ms, import ${Math.round(took - checked)} ms, undo ${Math.round(performance.now() - took)} ms.`);
  } finally { await app.close(); }
}
