import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import writeExcelFile from "write-excel-file/node";
import { inTransaction, lockBranch, lockPosition, requireOwner } from "./access.ts";
import { patientRoles, viewRole } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { importColumns, importLimit, type ImportKind, type ImportRow } from "./import-columns.ts";
import { checkContact, likelyDuplicates } from "./patients.ts";
import { body, categories, idParams, object, text, uuid } from "./validation.ts";

type Upload = { kind: ImportKind; branchId: string | null; rows: ImportRow[]; addPossibleMatches: boolean };
type Row = { line: number; label: string; status: "add" | "leave" | "check" | "error"; message: string };
type Ready = { line: number; add: (db: PoolClient, batchId: string) => Promise<{ recordId: string; movementId?: string }> };
const kind = { type: "string", enum: ["products", "stock", "patients"] };
const columnKeys = [...new Set(Object.values(importColumns).flatMap((columns) => columns.map((column) => column.key)))];
const uploadFields = {
  kind, branchId: { ...uuid, type: ["string", "null"] }, addPossibleMatches: { type: "boolean" },
  rows: { type: "array", minItems: 1, maxItems: importLimit, items: object({
    line: { type: "integer", minimum: 2, maximum: 1048576 },
    values: object(Object.fromEntries(columnKeys.map((key) => [key, text(500)])), []),
  }) },
};
const bodyLimit = 6 * 1024 * 1024;
const codePattern = /^[A-Z0-9][A-Z0-9._-]*$/;

async function allow(db: PoolClient, actor: Actor, target: Pick<Upload, "kind" | "branchId">) {
  if (target.kind === "products") {
    if (target.branchId) throw new OperationError(400, "Products are shared by every branch.");
    return requireOwner(actor);
  }
  if (!target.branchId) throw new OperationError(400, "Choose the branch these records belong to.");
  if (target.kind === "stock") { requireOwner(actor); await lockBranch(db, actor, target.branchId); }
  else await viewRole(db, actor, target.branchId, patientRoles, true);
}

function whole(value: string, name: string, maximum = 999999) {
  const plain = value.replace(/,(?=\d{3}(\D|$))/g, "").replace(/\.0+$/, "");
  if (!/^\d+$/.test(plain) || Number(plain) > maximum) throw new Error(`${name} must be a whole number from 0 to ${maximum}.`);
  return Number(plain);
}
function centavos(value: string) {
  const plain = value.replace(/^(₱|PHP|P)\s*/i, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(plain) || Number(plain) <= 0) throw new Error("Price must be an amount above 0, for example 1500.00.");
  const [pesos, cents = ""] = plain.split(".");
  return Number(pesos) * 100 + Number(cents.padEnd(2, "0"));
}
function needed(value: string | undefined, name: string, maximum: number) {
  if (!value) throw new Error(`${name} is missing.`);
  if (value.length > maximum) throw new Error(`${name} is longer than ${maximum} characters.`);
  return value;
}
function optional(value: string | undefined, name: string, maximum: number) {
  if ((value?.length ?? 0) > maximum) throw new Error(`${name} is longer than ${maximum} characters.`);
  return value ?? "";
}
function code(value: string, name: string, maximum: number) {
  if (value.length > maximum || !codePattern.test(value)) throw new Error(`${name} can use letters, numbers, dots, dashes and underscores, up to ${maximum}.`);
  return value;
}

// Works out every row without saving. The import runs this again, so what is saved is what was previewed.
async function plan(db: PoolClient, upload: Upload) {
  const rows: Row[] = [];
  const ready: Ready[] = [];
  const seen = new Map<string, number>();
  const once = (key: string, line: number, what: string) => {
    const first = seen.get(key);
    if (first) throw new Error(`${what} is already on row ${first} of this file.`);
    seen.set(key, line);
  };
  const report = (line: number, label: string, status: Row["status"], message = "") => rows.push({ line, label, status, message });
  const lines = new Set(upload.rows.map((row) => row.line));
  if (lines.size !== upload.rows.length) throw new OperationError(400, "Each row needs its own line number.");

  if (upload.kind === "products") {
    const known = (await db.query<{ sku: string; name: string; barcode: string | null }>("SELECT sku,name,barcode FROM ops.products")).rows;
    const bySku = new Map(known.map((product) => [product.sku, product]));
    const byBarcode = new Map(known.filter((product) => product.barcode).map((product) => [product.barcode!, product]));
    for (const { line, values } of upload.rows) {
      const label = [values.sku, values.name].filter(Boolean).join(" · ");
      try {
        const sku = code(needed(values.sku, "SKU", 40).toUpperCase(), "SKU", 40);
        const name = needed(values.name, "Name", 120);
        const category = categories.find((option) => option.toLowerCase() === needed(values.category, "Category", 40).toLowerCase());
        if (!category) throw new Error(`Category must be one of ${categories.join(", ")}.`);
        const variant = optional(values.variant, "Variant", 120);
        const barcode = values.barcode ? code(values.barcode.toUpperCase(), "Barcode", 60) : null;
        const reorderPoint = values.reorderPoint ? whole(values.reorderPoint, "Reorder point") : 0;
        const price = values.price ? centavos(values.price) : null;
        once("sku " + sku, line, "This SKU");
        if (barcode) once("barcode " + barcode, line, "This barcode");
        const existing = bySku.get(sku);
        if (existing) {
          report(line, label, "leave", existing.name.toLowerCase() === name.toLowerCase() ? "Already in the product list. Nothing changes."
            : `This SKU already belongs to “${existing.name}”. Nothing changes.`);
          continue;
        }
        const owner = barcode && byBarcode.get(barcode);
        if (owner) throw new Error(`This barcode already belongs to ${owner.sku}, ${owner.name}.`);
        report(line, label, "add");
        ready.push({ line, add: async (tx) => {
          const { rows: [product] } = await tx.query<{ id: string }>(
            "INSERT INTO ops.products (sku,barcode,name,category,variant,reorder_point) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
            [sku, barcode, name, category, variant, reorderPoint]);
          if (price) await tx.query("INSERT INTO ops.checkout_prices (branch_id,product_id,unit_price) SELECT id,$1,$2 FROM ops.branches WHERE active", [product!.id, price]);
          return { recordId: product!.id };
        } });
      } catch (problem) { report(line, label, "error", (problem as Error).message); }
    }
  }

  if (upload.kind === "stock") {
    const branchId = upload.branchId!;
    // Opening stock is only for an item with no history here. After an undo the balance is 0 and the file can be used again.
    const known = new Map((await db.query<{ id: string; sku: string; name: string; used: boolean }>(
      `SELECT p.id,p.sku,p.name,EXISTS (SELECT 1 FROM ops.movements m WHERE m.branch_id=$1 AND m.product_id=p.id
           AND NOT EXISTS (SELECT 1 FROM ops.import_rows r WHERE (r.movement_id=m.id OR r.movement_id=m.corrects_id) AND r.undone_at IS NOT NULL)) AS used
       FROM ops.products p WHERE p.sku=ANY($2::text[])`, [branchId, upload.rows.map((row) => (row.values.sku ?? "").toUpperCase())])).rows
      .map((product) => [product.sku, product]));
    for (const { line, values } of upload.rows) {
      const product = known.get((values.sku ?? "").toUpperCase());
      const label = product ? `${product.sku} · ${product.name}` : values.sku ?? "";
      try {
        const sku = needed(values.sku, "SKU", 40).toUpperCase();
        const quantity = whole(needed(values.quantity, "Quantity on hand", 20), "Quantity on hand");
        once("sku " + sku, line, "This SKU");
        if (!product) throw new Error("This SKU is not in the product list. Import products first.");
        if (product.used) { report(line, label, "leave", "This branch already has stock history for this item. Use a stock count to change it."); continue; }
        if (!quantity) { report(line, label, "leave", "Nothing on hand, so there is nothing to add."); continue; }
        report(line, `${label} · ${quantity}`, "add");
        ready.push({ line, add: async (tx, batchId) => {
          await lockPosition(tx, branchId, product.id);
          const { rows: [movement] } = await tx.query<{ id: string }>(
            `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
             SELECT $1,$2,actor_id,'opening',$3,'Opening stock from a spreadsheet',$4 FROM ops.import_batches WHERE id=$5 RETURNING id`,
            [branchId, product.id, quantity, "IMPORT-" + batchId.slice(0, 8).toUpperCase(), batchId]);
          return { recordId: product.id, movementId: movement!.id };
        } });
      } catch (problem) { report(line, label, "error", (problem as Error).message); }
    }
  }

  if (upload.kind === "patients") {
    const branchId = upload.branchId!;
    const { today } = (await db.query<{ today: string }>("SELECT (now() AT TIME ZONE 'Asia/Manila')::date::text AS today")).rows[0]!;
    type Person = { line: number; label: string; firstName: string; lastName: string; middleName: string; birthDate: string; profile: Record<string, string> };
    const people: Person[] = [];
    for (const { line, values } of upload.rows) {
      const label = [values.lastName, values.firstName].filter(Boolean).join(", ");
      try {
        const lastName = needed(values.lastName, "Last name", 100);
        const firstName = needed(values.firstName, "First name", 100);
        const middleName = optional(values.middleName, "Middle name", 100);
        const birthDate = needed(values.birthDate, "Birth date", 40);
        const real = /^\d{4}-\d{2}-\d{2}$/.test(birthDate) && !Number.isNaN(Date.parse(birthDate + "T00:00:00Z"))
          && new Date(birthDate + "T00:00:00Z").toISOString().slice(0, 10) === birthDate;
        if (!real) throw new Error("Birth date must be a real date written as year-month-day, for example 1990-05-31.");
        if (birthDate > today || birthDate < "1900-01-01") throw new Error("Birth date must be between 1900 and today.");
        const sex = values.sex ? ({ f: "Female", female: "Female", m: "Male", male: "Male" } as Record<string, string>)[values.sex.toLowerCase()] : "";
        if (sex === undefined) throw new Error("Sex must be Female or Male, or left empty.");
        // Excel drops the first zero when a phone number is stored as a number.
        const mobile = optional(values.mobile, "Mobile number", 40).replace(/^9\d{9}$/, "0$&");
        const profile = Object.fromEntries(Object.entries({ sex, mobile, email: optional(values.email, "Email", 160), street: optional(values.street, "Street", 200),
          barangay: optional(values.barangay, "Barangay", 80), city: optional(values.city, "City or town", 80), province: optional(values.province, "Province", 80) })
          .filter(([, value]) => value));
        checkContact(profile);
        once([lastName, firstName, middleName, birthDate].join("|").toLowerCase(), line, "This person");
        people.push({ line, label, firstName, lastName, middleName, birthDate, profile });
      } catch (problem) { report(line, label, "error", (problem as Error).message); }
    }
    const matches = await likelyDuplicates(db, branchId, null, people);
    for (const person of people) {
      const found = matches.filter((match) => match.entry === people.indexOf(person) + 1);
      const same = found.find((match) => match.reason === "Same name and date of birth");
      const like = found[0];
      if (same) { report(person.line, person.label, "leave", `Already here as ${same.patientNumber}. Nothing changes.`); continue; }
      if (like) report(person.line, person.label, "check", `May be ${like.patientNumber}, ${like.lastName}, ${like.firstName}. ${like.reason}.`);
      else report(person.line, person.label, "add");
      if (like && !upload.addPossibleMatches) continue;
      ready.push({ line: person.line, add: async (tx) => {
        const { rows: [patient] } = await tx.query<{ id: string }>(
          "INSERT INTO ops.patients (first_name,last_name,middle_name,birth_date,profile,home_branch_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
          [person.firstName, person.lastName, person.middleName, person.birthDate, JSON.stringify(person.profile), branchId]);
        return { recordId: patient!.id };
      } });
    }
  }
  rows.sort((a, b) => a.line - b.line);
  ready.sort((a, b) => a.line - b.line);
  return { rows, ready };
}

const names: Record<ImportKind, string> = { products: "Products", stock: "Opening stock", patients: "Patients" };

export async function importTemplate(chosen: ImportKind): Promise<Buffer> {
  const columns = importColumns[chosen];
  const bold = (value: string) => ({ value, fontWeight: "bold" as const });
  return writeExcelFile([
    { sheet: names[chosen], stickyRowsCount: 1, columns: columns.map((column) => ({ width: Math.max(16, column.heading.length + 5) })),
      // Empty cells stored as text keep zeros at the front of barcodes and phone numbers.
      data: [columns.map((column) => bold(column.heading + (column.required ? " *" : ""))),
        ...Array.from({ length: 200 }, () => columns.map(() => ({ value: "", type: String, format: "@" })))] },
    { sheet: "How to fill this in", columns: [{ width: 22 }, { width: 12 }, { width: 80 }, { width: 24 }],
      data: [["Column", "Needed", "What to enter", "Example"].map(bold),
        ...columns.map((column) => [column.heading, column.required ? "Yes" : "No", column.note, column.example].map((value) => ({ value, type: String }))),
        [], [{ value: `Fill in the first sheet only, up to ${importLimit} rows in one file. Keep the headings in the first row.` }]] },
  ]).toBuffer();
}

export function registerImports(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Params: { kind: ImportKind } }>("/api/imports/template/:kind", { schema: { params: object({ kind }) } }, async (request, reply) => {
    await currentActor(request);
    return reply.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(await importTemplate(request.params.kind));
  });

  app.post<{ Body: Upload }>("/api/imports/preview", { bodyLimit, schema: body(uploadFields) }, async (request) => {
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await allow(db, actor, request.body);
      const { rows, ready } = await plan(db, request.body);
      return { rows, adding: ready.length };
    });
  });

  app.post<{ Body: Upload & { fileName: string; adding: number } }>("/api/imports", { bodyLimit, schema: body({
    ...uploadFields, fileName: text(160, 1), adding: { type: "integer", minimum: 1, maximum: importLimit },
  }) }, async (request) => {
    const actor = await currentActor(request);
    const upload = request.body;
    return createOnce(pool, request, actor, async (db) => {
      await allow(db, actor, upload);
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('spreadsheet import',67114))");
      const { ready } = await plan(db, upload);
      if (ready.length !== upload.adding) throw new OperationError(409, "Records changed since the preview. Check the file again before importing.");
      const { rows: [batch] } = await db.query<{ id: string }>(
        "INSERT INTO ops.import_batches (kind,branch_id,actor_id,file_name,left_out) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [upload.kind, upload.branchId, actor.id, upload.fileName.trim() || "Spreadsheet", upload.rows.length - ready.length]);
      for (const row of ready) {
        const { recordId, movementId } = await row.add(db, batch!.id);
        await db.query("INSERT INTO ops.import_rows (batch_id,line,record_id,movement_id) VALUES ($1,$2,$3,$4)", [batch!.id, row.line, recordId, movementId ?? null]);
      }
      return { id: batch!.id, added: ready.length };
    });
  });

  app.get("/api/imports", async (request) => {
    const actor = await currentActor(request);
    return (await pool.query(
      `SELECT i.id,i.kind,b.name AS branch,s.name AS "importedBy",i.file_name AS "fileName",i.created_at AS "createdAt",i.left_out AS "leftOut",
         count(r.line)::int AS added,count(r.undone_at)::int AS undone,i.undone_at AS "undoneAt",u.name AS "undoneBy"
       FROM ops.import_batches i JOIN ops.staff s ON s.id=i.actor_id LEFT JOIN ops.branches b ON b.id=i.branch_id
       LEFT JOIN ops.staff u ON u.id=i.undone_by LEFT JOIN ops.import_rows r ON r.batch_id=i.id
       WHERE $1 OR i.kind='patients' AND EXISTS (SELECT 1 FROM ops.memberships m WHERE m.staff_id=$2 AND m.branch_id=i.branch_id)
       GROUP BY i.id,b.name,s.name,u.name ORDER BY i.created_at DESC,i.id LIMIT 50`, [actor.owner, actor.id])).rows;
  });

  app.post<{ Params: { id: string } }>("/api/imports/:id/undo", { schema: idParams }, async (request) => {
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      const { rows: [batch] } = await db.query<{ kind: ImportKind; branchId: string | null }>(
        `SELECT kind,branch_id AS "branchId" FROM ops.import_batches WHERE id=$1 FOR UPDATE`, [request.params.id]);
      if (!batch) throw new OperationError(404, "Import not found.");
      await allow(db, actor, batch);
      const { rows } = await db.query<{ line: number; productId: string; movementId: string; quantity: number }>(
        `SELECT r.line,r.record_id AS "productId",r.movement_id AS "movementId",m.quantity_delta AS quantity
         FROM ops.import_rows r LEFT JOIN ops.movements m ON m.id=r.movement_id WHERE r.batch_id=$1 AND r.undone_at IS NULL ORDER BY r.line`, [request.params.id]);
      if (!rows.length) throw new OperationError(409, "This import has already been undone.");
      let undone = 0;
      for (const row of rows) {
        if (batch.kind !== "stock") {
          undone += Number((await db.query<{ done: boolean }>("SELECT ops.undo_import_row($1,$2) AS done", [request.params.id, row.line])).rows[0]!.done);
          continue;
        }
        // Posted stock is never erased. An unused opening quantity is taken back with a linked correction.
        const { reserved } = await lockPosition(db, batch.branchId!, row.productId);
        const later = await db.query("SELECT 1 FROM ops.movements WHERE branch_id=$1 AND product_id=$2 AND created_at>=(SELECT created_at FROM ops.movements WHERE id=$3) AND id<>$3 LIMIT 1",
          [batch.branchId, row.productId, row.movementId]);
        if (later.rowCount || reserved) continue;
        await db.query(`INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference,corrects_id)
          VALUES ($1,$2,$3,'count',$4,'Opening stock import undone',$5,$6)`,
        [batch.branchId, row.productId, actor.id, -row.quantity, "IMPORT-" + request.params.id.slice(0, 8).toUpperCase() + "-UNDO", row.movementId]);
        await db.query("UPDATE ops.import_rows SET undone_at=clock_timestamp() WHERE batch_id=$1 AND line=$2", [request.params.id, row.line]);
        undone++;
      }
      if (undone) await db.query("UPDATE ops.import_batches SET undone_at=clock_timestamp(),undone_by=$2 WHERE id=$1", [request.params.id, actor.id]);
      return { undone, kept: rows.length - undone };
    });
  });
}
