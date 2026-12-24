// Adds a month of made-up activity to the local demo database. Every name, phone number and record is invented.
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { createPool, requireSyntheticDatabase } from "./pool.ts";
import { seedStaff } from "./seed-staff.ts";

if (requireSyntheticDatabase().pathname === "/optical_test") {
  throw new Error("Demo activity does not belong in optical_test. Checks expect only the small fixture there.");
}

type Row = Record<string, unknown>;
const DAY = 86_400_000;
const now = new Date();
const manilaToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
const midnight = Date.parse(manilaToday + "T00:00:00+08:00");

// A fixed sequence keeps the demo recognisable between resets.
let state = 20261224;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
const day = (offset: number) => new Date(midnight + offset * DAY + 8 * 3_600_000).toISOString().slice(0, 10);
/** A time on a past day, or earlier today. It is never in the future. */
function moment(offset: number, fraction: number) {
  if (offset === 0) return new Date(midnight + (now.getTime() - midnight) * fraction);
  return new Date(midnight + offset * DAY + (9.5 + fraction * 9) * 3_600_000);
}
const diopter = (value: number) => (value < 0 ? "-" : "+") + Math.abs(value).toFixed(2);

const products: [sku: string, name: string, variant: string, category: string, price: number, reorder: number, stock: number[]][] = [
  ["RB-5154", "Round acetate frame, tortoise", "49 mm", "Frames", 3200, 2, [6, 2, 9, 1]],
  ["AV-3025", "Aviator metal frame, gold", "58 mm", "Frames", 3900, 2, [4, 7, 0, 3]],
  ["BL-156", "Blue-light lens blank 1.56", "Pair", "Lenses", 1800, 6, [22, 14, 9, 18]],
  ["PG-167", "Progressive lens blank 1.67", "Pair", "Lenses", 6500, 3, [5, 3, 1, 4]],
  ["CL-30D", "Daily contacts, 30 pack", "8.6 / 14.2", "Contacts", 1250, 5, [18, 9, 4, 12]],
  ["SL-60", "Contact solution 60 ml", "60 ml", "Solutions", 220, 8, [31, 20, 26, 15]],
  ["CK-01", "Lens cleaning kit", "Spray and cloth", "Accessories", 180, 8, [40, 28, 12, 19]],
  ["CS-N", "Hard case, navy", "Standard", "Accessories", 250, 3, [3, 12, 15, 2]],
  ["SQ-2140", "Square acetate frame, black", "50 mm", "Frames", 2800, 3, [8, 6, 5, 7]],
  ["CE-7108", "Cat-eye frame, wine", "52 mm", "Frames", 2950, 2, [5, 4, 6, 3]],
  ["RL-8841", "Rimless titanium frame", "54 mm", "Frames", 5400, 2, [4, 3, 5, 6]],
  ["KD-0932", "Kids flexible frame, blue", "44 mm", "Frames", 1650, 3, [9, 7, 6, 8]],
  ["KD-0933", "Kids flexible frame, pink", "44 mm", "Frames", 1650, 3, [7, 8, 5, 6]],
  ["SP-4400", "Sports wrap frame, grey", "60 mm", "Frames", 3500, 2, [4, 5, 3, 4]],
  ["HF-6211", "Half-rim metal frame, silver", "53 mm", "Frames", 2400, 3, [6, 9, 7, 5]],
  ["OV-5183", "Oval metal frame, bronze", "48 mm", "Frames", 2250, 2, [5, 6, 4, 8]],
  ["TR-9001", "TR90 light frame, clear", "51 mm", "Frames", 1950, 3, [12, 10, 9, 11]],
  ["WD-3300", "Wood-look frame, walnut", "52 mm", "Frames", 2700, 2, [3, 4, 6, 5]],
  ["SG-7710", "Polarized sunglasses, black", "57 mm", "Frames", 2600, 2, [8, 9, 6, 7]],
  ["SV-150", "Single vision lens blank 1.50", "Pair", "Lenses", 900, 10, [40, 32, 28, 35]],
  ["SV-160", "Single vision lens blank 1.60", "Pair", "Lenses", 1600, 8, [24, 20, 18, 22]],
  ["SV-174", "High-index lens blank 1.74", "Pair", "Lenses", 5200, 2, [6, 4, 5, 3]],
  ["BF-150", "Bifocal lens blank 1.50", "Pair", "Lenses", 1700, 5, [12, 9, 10, 8]],
  ["PC-156", "Photochromic lens blank 1.56", "Pair", "Lenses", 3400, 4, [10, 8, 9, 11]],
  ["PL-159", "Polycarbonate lens blank 1.59", "Pair", "Lenses", 2100, 5, [14, 12, 9, 13]],
  ["PG-150", "Progressive lens blank 1.50", "Pair", "Lenses", 4200, 4, [9, 8, 7, 10]],
  ["CL-6M", "Monthly contacts, 6 pack", "8.4 / 14.0", "Contacts", 1450, 5, [15, 11, 9, 13]],
  ["CL-TOR", "Toric contacts, 6 pack", "8.7 / 14.5", "Contacts", 2350, 3, [7, 6, 5, 8]],
  ["CL-COL", "Colour contacts, brown", "Pair", "Contacts", 850, 5, [16, 14, 12, 10]],
  ["CL-MF", "Multifocal contacts, 6 pack", "8.5 / 14.1", "Contacts", 2900, 2, [5, 4, 6, 3]],
  ["SL-360", "Contact solution 360 ml", "360 ml", "Solutions", 540, 6, [18, 16, 14, 17]],
  ["SL-REW", "Rewetting drops 10 ml", "10 ml", "Solutions", 310, 6, [22, 19, 15, 20]],
  ["SL-SPR", "Lens cleaning spray 100 ml", "100 ml", "Solutions", 260, 6, [20, 18, 21, 16]],
  ["AC-CLO", "Microfibre cloth", "15 cm", "Accessories", 60, 15, [80, 65, 50, 72]],
  ["AC-CRD", "Spectacle cord, black", "70 cm", "Accessories", 120, 6, [25, 20, 18, 22]],
  ["AC-NOS", "Silicone nose pads", "Pair", "Accessories", 80, 10, [45, 38, 30, 41]],
  ["AC-SCR", "Repair screw set", "24 pieces", "Accessories", 150, 5, [12, 14, 10, 11]],
  ["AC-CCS", "Contact lens case", "Pair", "Accessories", 70, 8, [30, 26, 24, 28]],
];
const firstNames = ["Andrea", "Bianca", "Carlo", "Dennis", "Elena", "Francis", "Grace", "Hector", "Irene", "Jerome", "Karen",
  "Lorna", "Mario", "Nadine", "Oscar", "Paula", "Ramon", "Sofia", "Tomas", "Vivian", "Wendell", "Yolanda", "Arnel", "Celia",
  "Dante", "Evelyn", "Gilbert", "Helen", "Isabel", "Joel"];
const lastNames = ["Aguilar", "Bautista", "Castillo", "Dela Cruz", "Espinosa", "Flores", "Garcia", "Hernandez", "Ibarra", "Jimenez",
  "Lopez", "Mendoza", "Navarro", "Ocampo", "Padilla", "Quinto", "Ramos", "Salazar", "Torres", "Uy", "Valdez", "Yap", "Zamora",
  "Fernandez", "Gonzales", "Villanueva", "Soriano", "Mercado"];
const places = ["Jaro", "Molo", "La Paz", "Mandurriao", "Arevalo", "City Proper"];

async function insert(db: PoolClient, table: string, columns: string, rows: Row[]) {
  for (let start = 0; start < rows.length; start += 500) {
    await db.query(`INSERT INTO ops.${table} (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::ops.${table}, $1)`,
      [JSON.stringify(rows.slice(start, start + 500))]);
  }
}

const pool = createPool();
const db = await pool.connect();
try {
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout = 0");
  await db.query("SELECT pg_advisory_xact_lock(653427042)");
  const { rows: found } = await db.query<{ id: string; code: string }>("SELECT id,code FROM ops.branches");
  if (found.some(({ code }) => code === "JARO-DEMO")) {
    console.log("Demo activity is already loaded. Run npm run db:local:reset for a fresh copy.");
    await db.query("ROLLBACK");
  } else {
    const city = found.find(({ code }) => code === "ILOILO-CITY-DEMO")?.id;
    const pavia = found.find(({ code }) => code === "PAVIA-DEMO")?.id;
    if (!city || !pavia) throw new Error("Run npm run db:seed first.");
    const [jaro, molo] = [randomUUID(), randomUUID()];
    const branches = [city, pavia, jaro, molo];
    await insert(db, "branches", "id,code,name,address,active", [
      { id: jaro, code: "JARO-DEMO", name: "Jaro · Demo", address: "Iloilo · synthetic location", active: true },
      { id: molo, code: "MOLO-DEMO", name: "Molo · Demo", address: "Iloilo · synthetic location", active: true },
    ]);

    const { rows: accounts } = await db.query<{ id: string; name: string }>("SELECT id,name FROM ops.staff WHERE provider='demo'");
    const account = (name: string) => accounts.find((entry) => entry.name === name)!.id;
    const [owner, clerk, optometrist] = ["Demo Owner", "Demo Counter Staff", "Demo Optometrist"].map(account);
    const cashiers = [account("Demo Cashier"), randomUUID(), randomUUID(), randomUUID()];
    // Each branch has a cashier who posts its history. They are inactive so the sign-in page shows one account per role.
    await db.query("UPDATE ops.staff SET name='Iloilo City cashier',active=false WHERE id=$1", [cashiers[0]]);
    await insert(db, "staff", "id,provider,subject,name,owner,active", ["Pavia", "Jaro", "Molo"].map((place, index) => ({
      id: cashiers[index + 1], provider: "demo", subject: `demo-history-${place.toLowerCase()}`, name: `${place} cashier`, owner: false, active: false,
    })));
    for (const [staff, role] of [[owner, "counter"], [clerk, "counter"], [optometrist, "optometrist"]]) {
      await db.query(`INSERT INTO ops.memberships (staff_id,branch_id,role) SELECT $1,unnest($2::uuid[]),$3 ON CONFLICT DO NOTHING`,
        [staff, branches, role]);
    }
    await insert(db, "memberships", "staff_id,branch_id,role", cashiers.slice(1).map((staff_id, index) =>
      ({ staff_id, branch_id: branches[index + 1], role: "counter" })));

    // Catalogue. The two small fixture items stay, with readable names.
    await db.query("UPDATE ops.products SET name='Classic square frame, navy' WHERE sku='FRAME-DEMO-01'");
    await db.query("UPDATE ops.products SET name='Standard lens blank, clear' WHERE sku='LENS-DEMO-01'");
    const items = products.map(([sku, name, variant, category, price, reorder, stock], index) => ({
      id: randomUUID(), sku, name, variant, category, reorder_point: reorder, price: price * 100, stock,
      barcode: `89000000${String(index + 1).padStart(4, "0")}`,
    }));
    await insert(db, "products", "id,sku,barcode,name,variant,category,reorder_point", items);
    const everywhere = branches.flatMap((branch_id) => items.map((item) => ({ branch_id, product_id: item.id, unit_price: item.price })));
    await insert(db, "stock_positions", "branch_id,product_id,revision", everywhere.map((row) => ({ ...row, revision: 0 })));
    await insert(db, "checkout_prices", "branch_id,product_id,unit_price", everywhere);
    for (const [sku, stock, price] of [["FRAME-DEMO-01", 6, 120000], ["LENS-DEMO-01", 11, 50000]] as const) {
      for (const branch of [jaro, molo]) {
        await db.query("INSERT INTO ops.stock_positions (branch_id,product_id) SELECT $1,id FROM ops.products WHERE sku=$2", [branch, sku]);
        await db.query("INSERT INTO ops.checkout_prices (branch_id,product_id,unit_price) SELECT $1,id,$3 FROM ops.products WHERE sku=$2", [branch, sku, price]);
        await db.query(`INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference,created_at)
          SELECT $1,id,$3,'opening',$4,'Opening stock','DEMO-OPENING',$5 FROM ops.products WHERE sku=$2`, [branch, sku, owner, stock, moment(-60, 0)]);
      }
    }

    const movements: Row[] = [];
    const change = new Map<string, number>();
    const key = (branch: string, product: string) => branch + product;
    function move(branch: string, product: string, actor_id: string, kind: string, delta: number, reason: string, reference: string, at: Date) {
      const id = randomUUID();
      movements.push({ id, branch_id: branch, product_id: product, actor_id, kind, quantity_delta: delta, reason, reference, created_at: at });
      change.set(key(branch, product), (change.get(key(branch, product)) ?? 0) + delta);
      return id;
    }

    // Patients. The first four match the approved demo.
    const known = [
      ["Maria", "Santos", "1972-03-14", "Female", "Wears progressives. Prefers lightweight metal frames. Contact lens fitting due in June."],
      ["Daniel", "Reyes", "1974-08-02", "Male", "Works long hours at a screen."],
      ["Aisha", "Khan", "2017-06-21", "Female", "Attends with a parent. Annual recall."],
      ["Pedro", "Cruz", "1960-11-28", "Male", "Driver. Reports glare at night."],
    ] as const;
    const patients = Array.from({ length: 2400 }, (_, index) => {
      const sample = known[index];
      const first_name = sample?.[0] ?? pick(firstNames);
      const last_name = sample?.[1] ?? pick(lastNames);
      const home = index < 4 ? 0 : between(0, 3);
      return { id: randomUUID(), home, home_branch_id: branches[home]!, first_name, last_name, middle_name: "",
        birth_date: sample?.[2] ?? day(-between(6 * 365, 82 * 365)),
        created_at: moment(index < 4 ? -900 : -between(31, 1000), random()),
        profile: { sex: sample?.[3] ?? pick(["Female", "Male"]), mobile: `+63 900 ${String(100 + Math.floor(index / 1000))} ${String(index % 1000).padStart(3, "0")}1`,
          email: `patient${index + 1}@example.com`, street: `${between(1, 240)} Sample Street`, barangay: pick(places), city: "Iloilo City", province: "Iloilo",
          contactMethod: pick(["sms", "email", "call"]), notes: sample?.[4] ?? "" } };
    });
    patients.sort((a, b) => (known.some(([first, last]) => first === b.first_name && last === b.last_name) ? 1 : 0)
      - (known.some(([first, last]) => first === a.first_name && last === a.last_name) ? 1 : 0));
    await insert(db, "patients", "id,home_branch_id,first_name,last_name,middle_name,birth_date,profile,created_at", patients);

    // Eye exams and prescriptions. Fourteen patients have only an expired prescription, as in the approved demo.
    const encounters: Row[] = [], versions: Row[] = [], prescriptions: Row[] = [], consents: Row[] = [];
    const currentRx = new Map<string, string>();
    const { rows: [issuer] } = await db.query<{ name: string; license: string }>(
      "SELECT s.name,i.license FROM ops.staff s JOIN ops.clinical_issuers i ON i.staff_id=s.id WHERE s.id=$1", [optometrist]);
    for (const [index, patient] of patients.slice(0, 700).entries()) {
      const expired = index >= 20 && index < 34;
      const visits = index === 0 ? [-745, -200, -12] : expired ? [-between(760, 880)]
        : Array.from({ length: between(1, 3) }, (_, count) => -between(5 + count * 200, 190 + count * 200)).sort((a, b) => a - b);
      const base = { OD: between(-20, 8) / 4, OS: between(-20, 8) / 4, cylinder: -between(0, 6) / 4, axis: between(1, 18) * 10 };
      const age = new Date(midnight).getUTCFullYear() - Number(patient.birth_date.slice(0, 4));
      consents.push({ id: randomUUID(), patient_id: patient.id, branch_id: patient.home_branch_id, actor_id: optometrist,
        consent_date: day(visits[0]!), storage_allowed: true, recall_allowed: random() > 0.2, created_at: moment(visits[0]!, 0.1) });
      for (const [order, offset] of visits.entries()) {
        const drift = order * 0.25;
        const eye = (side: "OD" | "OS") => {
          const cylinder = base.cylinder - (order && random() > 0.6 ? 0.25 : 0);
          return { sphere: diopter(base[side] - drift), cylinder: diopter(cylinder), axis: cylinder ? String(base.axis) : "" };
        };
        const [od, os] = index === 0
          ? [{ sphere: order === 2 ? "+1.25" : "+1.00", cylinder: "-0.75", axis: order === 2 ? "175" : "180" },
            { sphere: order === 2 ? "+1.00" : "+0.75", cylinder: "-0.50", axis: "10" }] : [eye("OD"), eye("OS")];
        const add = index === 0 ? (order === 2 ? "+2.00" : "+1.75") : age >= 42 ? diopter(1 + Math.min(2, (age - 42) / 10 - ((age - 42) / 10) % 0.25)) : "";
        const values: Record<string, string> = {
          visitType: index === 0 && order === 1 ? "Contact lens fitting" : order ? "Follow-up" : "New exam",
          complaint: pick(["Blurred distance vision", "Reading is harder at night", "Eye strain at the computer", "Routine check"]),
          vaDistanceUnaidedOD: pick(["6/12", "6/18", "6/24"]), vaDistanceUnaidedOS: pick(["6/12", "6/18", "6/24"]),
          vaDistanceBestcorrectedOD: "6/6", vaDistanceBestcorrectedOS: "6/6",
          newODSphere: od!.sphere, newODCylinder: od!.cylinder, newODAxis: od!.axis, newODAdd: add,
          newOSSphere: os!.sphere, newOSCylinder: os!.cylinder, newOSAxis: os!.axis, newOSAdd: add,
          newTotalPd: index === 0 ? "62" : String(between(56, 68)), newLens: add ? "Progressive" : "Single vision", followUp: "12",
        };
        const encounter = randomUUID(), prescription = randomUUID(), at = moment(offset, 0.3 + random() * 0.5);
        encounters.push({ id: encounter, patient_id: patient.id, branch_id: patient.home_branch_id, clinician_id: optometrist,
          visit_date: day(offset), status: "finalized", version: 1 });
        versions.push({ encounter_id: encounter, version: 1, actor_id: optometrist, data: { values, diagnoses: [] }, reason: "Draft created", created_at: at });
        prescriptions.push({ id: prescription, encounter_id: encounter, encounter_version: 1, patient_id: patient.id, branch_id: patient.home_branch_id,
          clinician_id: optometrist, version: 1, issuer_name: issuer!.name, issuer_license: issuer!.license,
          valid_until: day(offset + 730), follow_up_due: day(offset + 365), created_at: at,
          snapshot: Object.fromEntries(Object.entries(values).filter(([name]) => name.startsWith("new"))) });
        if (offset > -720) currentRx.set(patient.id, prescription);
      }
    }
    await insert(db, "encounters", "id,patient_id,branch_id,clinician_id,visit_date,status,version", encounters);
    await insert(db, "encounter_versions", "encounter_id,version,actor_id,data,reason,created_at", versions);
    await insert(db, "prescriptions", "id,encounter_id,encounter_version,patient_id,branch_id,clinician_id,version,issuer_name,issuer_license,valid_until,follow_up_due,snapshot,created_at", prescriptions);
    await insert(db, "patient_consents", "id,patient_id,branch_id,actor_id,consent_date,storage_allowed,recall_allowed,created_at", consents);

    // Transfers happen before the sales month so stock never dips below zero.
    const transfers: Row[] = [], transferLines: Row[] = [], transferEvents: Row[] = [], eventLines: Row[] = [];
    for (const [from, to, sku, quantity, status, offset] of [
      [0, 1, "SV-150", 6, "received", -36], [1, 3, "CK-01", 5, "received", -34], [0, 2, "SL-60", 8, "received", -33],
      [1, 2, "AV-3025", 2, "in_transit", -1], [0, 3, "RB-5154", 1, "draft", 0],
    ] as const) {
      const id = randomUUID(), product = items.find((item) => item.sku === sku)!, at = moment(offset, 0.4);
      transfers.push({ id, source_id: branches[from], destination_id: branches[to], notes: "Branch top-up", created_by: clerk, created_at: at,
        status, version: status === "draft" ? 1 : status === "in_transit" ? 2 : 3 });
      transferLines.push({ transfer_id: id, product_id: product.id, quantity });
      for (const [action, branch, delta, kind] of [["dispatch", from, -quantity, "transfer_dispatch"], ["receive", to, quantity, "transfer_receipt"]] as const) {
        if (status === "draft" || (status === "in_transit" && action === "receive")) continue;
        const event = randomUUID(), when = action === "dispatch" ? at : new Date(at.getTime() + 20 * 3_600_000);
        transferEvents.push({ id: event, transfer_id: id, action, actor_id: clerk, reason: action === "dispatch" ? "Dispatched" : "Received", created_at: when });
        eventLines.push({ event_id: event, transfer_id: id, product_id: product.id, quantity,
          movement_id: move(branches[branch]!, product.id, clerk!, kind, delta, "Branch transfer", id, when) });
      }
    }

    // Sales, payments, optical jobs and closed shifts for the last 30 days, plus today so far.
    const shifts: Row[] = [], reviews: Row[] = [], sales: Row[] = [], lines: Row[] = [], payments: Row[] = [];
    const jobs: Row[] = [], components: Row[] = [], events: Row[] = [], reservations: Row[] = [], handoffs: Row[] = [];
    const reserved = new Map<string, number>();
    const retail = items.filter((item) => !["Lenses"].includes(item.category));
    const frames = items.filter((item) => item.category === "Frames"), lenses = items.filter((item) => item.category === "Lenses");
    const drawer = new Map<string, { row: Row; cash: number; count: number; tenders: Map<string, number> }>();
    const shiftFor = (branch: number, offset: number) => {
      const name = `${branch}:${offset}`;
      if (!drawer.has(name)) {
        const row: Row = { id: randomUUID(), branch_id: branches[branch], cashier_id: cashiers[branch], opened_at: moment(offset, 0), opening_cash: 200000 };
        shifts.push(row);
        drawer.set(name, { row, cash: 0, count: 0, tenders: new Map() });
      }
      return drawer.get(name)!;
    };
    let receipt = 0;
    const pay = (branch: number, offset: number, sale_id: string, amount: number, at: Date) => {
      const shift = shiftFor(branch, offset);
      const tender = pick(["cash", "cash", "card", "ewallet"] as const);
      payments.push({ id: randomUUID(), sale_id, shift_id: shift.row.id, actor_id: cashiers[branch], tender, amount, posted_at: at,
        cash_received: tender === "cash" ? Math.ceil(amount / 10000) * 10000 : null, reference: tender === "cash" ? null : `DEMO-${++receipt}` });
      shift.tenders.set(tender, (shift.tenders.get(tender) ?? 0) + amount);
      if (tender === "cash") shift.cash += amount;
    };
    // [branch, days ago ordered, lab days so far, status, promised in days] for the jobs still open today.
    const open: [number, number, "reserved" | "at_lab" | "ready", number][] = [
      [0, 0, "reserved", 6], [2, -1, "reserved", 5], [0, -3, "at_lab", 3], [1, -7, "at_lab", -1], [3, -4, "at_lab", 2],
      [0, -6, "ready", 0], [1, -5, "ready", 1],
    ];
    const byBranch = branches.map((_, index) => patients.filter((patient) => patient.home === index && currentRx.has(patient.id)));
    const order = (branch: number, offset: number, status: string, promised: number, fixed?: number) => {
      const patient = fixed === undefined ? pick(byBranch[branch]!) : byBranch[branch]![fixed]!;
      const prescription_id = currentRx.get(patient.id)!;
      const frame = pick(frames), lens = pick(lenses), id = randomUUID(), job = randomUUID();
      const at = moment(offset, 0.2 + random() * 0.6), total = frame.price + lens.price, deposit = Math.ceil(total / 2);
      const shift = shiftFor(branch, offset), branch_id = branches[branch]!, actor = cashiers[branch]!;
      shift.count++;
      sales.push({ id, branch_id, cashier_id: actor, shift_id: shift.row.id, patient_id: patient.id, prescription_id, subtotal: total, discount: 0,
        discount_basis: {}, created_at: at });
      handoffs.push({ id: randomUUID(), patient_id: patient.id, prescription_id, branch_id, actor_id: optometrist, created_at: at });
      pay(branch, offset, id, deposit, at);
      const collected = status === "collected";
      const later = (days: number) => new Date(Math.min(at.getTime() + days * DAY, now.getTime() - 60_000));
      jobs.push({ id: job, branch_id, actor_id: actor, patient_id: patient.id, prescription_id, sale_id: id, lab: "Sample Optical Lab", supplier: "",
        instructions: "", promised_on: day(offset + (collected ? 6 : promised - offset)), status, created_at: at,
        version: { reserved: 1, at_lab: 2, ready: 3, collected: 4 }[status], at_lab_at: status === "reserved" ? null : later(1),
        ready_at: status === "ready" || collected ? later(4) : null });
      const reached = ["reserved", "at_lab", "ready", "collected"].slice(0, ["reserved", "at_lab", "ready", "collected"].indexOf(status) + 1);
      reached.forEach((kind, step) => events.push({ id: randomUUID(), job_id: job, actor_id: step ? clerk : actor, kind, reason: "",
        created_at: step ? later([0, 1, 4, 5][step]!) : at }));
      for (const item of [frame, lens]) {
        const reservation = randomUUID();
        reservations.push({ id: reservation, branch_id, product_id: item.id, reference: job, quantity: 1, released_at: collected ? later(5) : null });
        if (!collected) reserved.set(key(branch_id, item.id), (reserved.get(key(branch_id, item.id)) ?? 0) + 1);
        components.push({ job_id: job, product_id: item.id, reservation_id: reservation,
          issue_id: collected ? move(branch_id, item.id, clerk!, "issue", -1, "Job collected", job, later(5)) : null });
        lines.push({ id: randomUUID(), sale_id: id, product_id: item.id, sku: item.sku, name: item.name, quantity: 1, unit_price: item.price, discount: 0, job_id: job });
      }
      if (collected && total > deposit) pay(branch, Math.min(offset + 5, 0), id, total - deposit, later(5));
    };
    for (let offset = -30; offset <= 0; offset++) {
      for (let branch = 0; branch < 4; branch++) {
        const busy = [6, 5, 4, 3][branch]! + ([0, 6].includes(new Date(midnight + offset * DAY + 8 * 3_600_000).getUTCDay()) ? 2 : 0);
        for (let count = between(busy - 2, busy + 2); count > 0; count--) {
          const id = randomUUID(), at = moment(offset, random()), shift = shiftFor(branch, offset), branch_id = branches[branch]!;
          const chosen = [...new Set(Array.from({ length: between(1, 3) }, () => pick(retail)))];
          const sold = chosen.map((item) => ({ item, quantity: item.price < 60000 ? between(1, 2) : 1 }));
          const subtotal = sold.reduce((sum, { item, quantity }) => sum + item.price * quantity, 0);
          shift.count++;
          sales.push({ id, branch_id, cashier_id: cashiers[branch], shift_id: shift.row.id, patient_id: random() > 0.5 ? pick(byBranch[branch]!).id : null,
            subtotal, discount: 0, discount_basis: {}, created_at: at });
          for (const { item, quantity } of sold) {
            lines.push({ id: randomUUID(), sale_id: id, product_id: item.id, sku: item.sku, name: item.name, quantity, unit_price: item.price, discount: 0,
              issue_id: move(branch_id, item.id, cashiers[branch]!, "issue", -quantity, "Ready-stock sale", id, at) });
          }
          pay(branch, offset, id, subtotal, at);
        }
        if (offset < -8 && random() > 0.55) order(branch, offset, "collected", 0);
      }
    }
    open.forEach(([branch, offset, status, promised], index) => order(branch, offset, status, promised, index === 0 ? 0 : undefined));

    for (const [name, shift] of drawer) {
      const [branch, offset] = name.split(":").map(Number) as [number, number];
      const expected = 200000 + shift.cash;
      // Today's shift stays open for the demo cashier. A few older ones were short, and the latest still needs review.
      if (offset === 0) continue;
      const short = branch === 1 && [-3, -12].includes(offset) ? -20000 : 0;
      Object.assign(shift.row, { closed_at: moment(offset, 1.05), expected_cash: expected, cash_count: expected + short,
        close_summary: { openingCash: 200000, saleCount: shift.count, tenders: [...shift.tenders].map(([tender, received]) => ({ tender, received, refunded: 0 })) } });
      if (short && offset === -12) reviews.push({ shift_id: shift.row.id, actor_id: owner, reason: "Change given twice. Cashier reminded.", created_at: moment(offset + 1, 0.2) });
    }

    // Opening stock is worked back from the quantities the demo should show today.
    const opening: Row[] = [];
    for (const [index, branch_id] of branches.entries()) {
      for (const item of items) {
        const position = key(branch_id, item.id);
        const quantity = item.stock[index]! + (reserved.get(position) ?? 0) - (change.get(position) ?? 0);
        if (quantity < 0) throw new Error(`Opening stock would be negative for ${item.sku}.`);
        if (quantity > 0) opening.push({ id: randomUUID(), branch_id, product_id: item.id, actor_id: owner, kind: "opening", quantity_delta: quantity,
          reason: "Opening stock", reference: "DEMO-OPENING", created_at: moment(-60, 0) });
      }
    }
    const byTime = (column: string) => (a: Row, b: Row) => Number(a[column]) - Number(b[column]);
    await insert(db, "movements", "id,branch_id,product_id,actor_id,kind,quantity_delta,reason,reference,created_at", [...opening, ...movements.sort(byTime("created_at"))]);
    await insert(db, "transfers", "id,source_id,destination_id,notes,created_by,created_at,status,version", transfers);
    await insert(db, "transfer_lines", "transfer_id,product_id,quantity", transferLines);
    await insert(db, "transfer_events", "id,transfer_id,action,actor_id,reason,created_at", transferEvents);
    await insert(db, "transfer_event_lines", "event_id,transfer_id,product_id,quantity,movement_id", eventLines);
    await insert(db, "counter_shifts", "id,branch_id,cashier_id,opened_at,closed_at,opening_cash,cash_count,expected_cash,close_summary", shifts);
    await insert(db, "shift_reviews", "shift_id,actor_id,reason,created_at", reviews);
    await insert(db, "counter_sales", "id,branch_id,cashier_id,shift_id,patient_id,prescription_id,subtotal,discount,discount_basis,created_at", sales.sort(byTime("created_at")));
    await insert(db, "optical_jobs", "id,branch_id,actor_id,patient_id,prescription_id,sale_id,lab,supplier,instructions,promised_on,status,version,created_at,at_lab_at,ready_at", jobs.sort(byTime("created_at")));
    await insert(db, "reservations", "id,branch_id,product_id,reference,quantity,released_at", reservations);
    await insert(db, "optical_job_components", "job_id,product_id,reservation_id,issue_id", components);
    await insert(db, "optical_job_events", "id,job_id,actor_id,kind,reason,created_at", events.sort(byTime("created_at")));
    await insert(db, "counter_sale_lines", "id,sale_id,product_id,sku,name,quantity,unit_price,discount,job_id,issue_id", lines);
    await insert(db, "counter_payment_events", "id,sale_id,shift_id,actor_id,tender,amount,cash_received,reference,posted_at", payments.sort(byTime("posted_at")));
    await insert(db, "dispensing_handoffs", "id,patient_id,prescription_id,branch_id,actor_id,created_at",
      [...new Map(handoffs.map((row) => [`${row.prescription_id}${row.branch_id}`, row])).values()]);

    // Purchasing, targets and bookings.
    const suppliers = branches.map((branch_id) => ({ id: randomUUID(), branch_id, name: "Sample Optical Supply", contact: "orders@example.com", updated_by: owner }));
    await insert(db, "suppliers", "id,branch_id,name,contact,updated_by,updated_at", suppliers.map((row) => ({ ...row, updated_at: moment(-60, 0) })));
    const purchase = randomUUID();
    await insert(db, "purchase_orders", "id,branch_id,supplier_id,supplier_name,expected_date,notes,created_by,created_at,version", [{
      id: purchase, branch_id: jaro, supplier_id: suppliers[2]!.id, supplier_name: "Sample Optical Supply", expected_date: day(4), notes: "",
      created_by: clerk, created_at: moment(-2, 0.5), version: 1 }]);
    await insert(db, "purchase_lines", "order_id,product_id,quantity,unit_cost", ["AV-3025", "PG-167"].map((sku) => {
      const item = items.find((entry) => entry.sku === sku)!;
      return { order_id: purchase, product_id: item.id, quantity: 6, unit_cost: Math.round(item.price * 0.55) };
    }));
    await insert(db, "sales_targets", "branch_id,month,target,actor_id,updated_at", branches.map((branch_id, index) => ({
      branch_id, month: manilaToday.slice(0, 7) + "-01", target: [62000000, 52000000, 42000000, 36000000][index], actor_id: owner, updated_at: moment(-20, 0) })));
    const slots = branches.flatMap((branch_id) => [1, 2, 3, 4, 5].flatMap((offset) => [10, 11, 14, 15].map((hour) => ({
      id: randomUUID(), branch_id, starts_at: new Date(midnight + offset * DAY + hour * 3_600_000), capacity: 2, created_by: optometrist }))));
    await insert(db, "appointment_slots", "id,branch_id,starts_at,capacity,created_by", slots);
    await insert(db, "appointments", "id,slot_id,branch_id,request_key,contact_name,contact_number,created_at", slots.filter((_, index) => index % 5 === 0)
      .map((slot, index) => ({ id: randomUUID(), slot_id: slot.id, branch_id: slot.branch_id, request_key: randomUUID(),
        contact_name: `${firstNames[index]} ${lastNames[index]}`, contact_number: `+63 900 200 ${String(index).padStart(3, "0")}1`, created_at: moment(-1, 0.5) })));

    const { rows: [bad] } = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM ops.position_balances WHERE on_hand<reserved OR on_hand<0");
    if (bad!.count) throw new Error("Demo stock does not reconcile.");
    await db.query("COMMIT");
    await db.query("ANALYZE");
    console.log(`Loaded ${patients.length} patients, ${sales.length} sales and ${jobs.length} jobs across ${branches.length} demo branches.`);
  }
  const staff = await seedStaff(pool);
  if (staff) console.log(`Loaded ${staff} demo staff records.`);
} catch (error) {
  await db.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  db.release();
  await pool.end();
}
