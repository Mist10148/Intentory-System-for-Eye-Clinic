import type { Session } from "./api";
import type { TaxRate } from "../../src/api/ops/tax";

export type CatalogItem = { id: string; sku: string; barcode: string | null; name: string; unitPrice: number | null;
  onHand: number; reserved: number; revision: string; category?: string };
export type Shift = { id: string; openedAt: string };
export type CaptureScope = { key: string; id: string; expiresAt: string; capturedAt: string; products: CatalogItem[];
  actorId: string; branchId: string; deviceId: string; shift: Shift | null; session: Session; tax?: TaxRate };
export type Intent = { key: string; actorId: string; branchId: string; createdAt: string; label: string;
  payload: { deviceId?: string | null; shiftId?: string; lines?: { productId?: string; quantity: number; unitPrice: number }[] };
  details?: string[]; status: "pending" | "synced" | "review" | "resolved";
  message?: string; resultId?: string; attemptedAt?: string };

type Store = "scopes" | "intents";
let handle: Promise<IDBDatabase> | undefined;
function database() {
  handle ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("optical-operations", 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        request.result.createObjectStore("scopes", { keyPath: "key" }).createIndex("actorId", "actorId");
        request.result.createObjectStore("intents", { keyPath: "key" }).createIndex("actorId", "actorId");
        return;
      }
      // Version 1 also held offline stock counts. Sales and their device grants stay.
      for (const name of ["scopes", "intents"]) {
        const cursor = request.transaction!.objectStore(name).openCursor();
        cursor.onsuccess = () => {
          if (!cursor.result) return;
          if (cursor.result.value.mode === "count") cursor.result.delete();
          cursor.result.continue();
        };
      }
    };
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close the other app tabs and retry local storage."));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => { request.result.close(); handle = undefined; };
      resolve(request.result);
    };
  }).catch((error) => {
    handle = undefined;
    throw error;
  });
  return handle;
}

async function transaction<T>(name: Store, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
    const request = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error || new Error("Local storage did not commit."));
  });
}

export const scopeKey = (actorId: string, branchId: string) => [actorId, branchId, "sale"].join(":");
export const readScope = (key: string) => transaction<CaptureScope | undefined>("scopes", "readonly", (store) => store.get(key));
export const saveScope = (value: CaptureScope) => transaction("scopes", "readwrite", (store) => store.put(value));
export const readIntents = (actorId: string) =>
  transaction<Intent[]>("intents", "readonly", (store) => store.index("actorId").getAll(actorId));
export const saveIntent = (intent: Intent) => transaction("intents", "readwrite", (store) => store.add(intent));

export async function clearCapturedShift(actorId: string, branchId: string, shiftId: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("scopes", "readwrite");
    const store = tx.objectStore("scopes");
    const request = store.get(scopeKey(actorId, branchId));
    request.onsuccess = () => {
      const scope: CaptureScope | undefined = request.result;
      if (scope?.shift?.id === shiftId) store.put({ ...scope, shift: null });
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Could not update the offline shift snapshot."));
  });
}

export function pendingShiftSales(entries: Intent[], branchId: string, shiftId?: string) {
  return entries.filter((entry) => shiftId && entry.branchId === branchId &&
    entry.payload.shiftId === shiftId && (entry.status === "pending" || entry.status === "review"));
}

// Units already promised by sales this device has not posted yet.
export function unsentUnits(entries: Intent[], branchId: string) {
  const units = new Map<string, number>();
  for (const entry of entries) {
    if (entry.branchId !== branchId || (entry.status !== "pending" && entry.status !== "review")) continue;
    for (const line of entry.payload.lines ?? []) if (line.productId) units.set(line.productId, (units.get(line.productId) ?? 0) + line.quantity);
  }
  return units;
}

// Finished records leave the device after 30 days. Anything waiting or under review stays until someone settles it.
export async function forgetFinished(actorId: string) {
  const before = Date.now() - 30 * 86_400_000;
  for (const entry of await readIntents(actorId)) {
    if (!["synced", "resolved"].includes(entry.status) || Date.parse(entry.createdAt) > before) continue;
    await transaction("intents", "readwrite", (store) => store.delete(entry.key));
  }
}

export async function updateIntent(key: string, next: Partial<Intent>, allowed: Intent["status"][]) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("intents", "readwrite", { durability: "strict" });
    const store = tx.objectStore("intents");
    const request = store.get(key);
    request.onsuccess = () => {
      const item: Intent | undefined = request.result;
      if (item && allowed.includes(item.status)) store.put({ ...item, ...next });
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Local storage did not commit."));
  });
}

export function enrolledDevice() {
  const key = "optical.device";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(key, id);
  return id;
}

export function currentDevice() {
  try { return localStorage.getItem("optical.device"); }
  catch { return null; }
}

export function eligibleScope(scope?: CaptureScope) {
  return scope && scope.deviceId === currentDevice() && Date.parse(scope.expiresAt) > Date.now() ? scope : undefined;
}

const sessionActorKey = "optical.offline-actor";
const sessionSignOutKey = "optical.offline-sign-out";
export const signOutKey = (actorId: string) => "optical.sign-out." + actorId;
function signOutMarker(actorId: string) {
  try { return localStorage.getItem(signOutKey(actorId)) ?? ""; }
  catch { return ""; }
}
export function rememberActor(id: string) {
  sessionStorage.setItem(sessionActorKey, id);
  sessionStorage.setItem(sessionSignOutKey, signOutMarker(id));
}
export const forgetActor = () => sessionStorage.removeItem(sessionActorKey);
export function sharedSignOut(actorId: string) {
  try { localStorage.setItem(signOutKey(actorId), crypto.randomUUID()); }
  catch { /* The current tab can still sign out. */ }
}
export function sessionEnded() {
  const actorId = sessionStorage.getItem(sessionActorKey);
  return Boolean(actorId && (sessionStorage.getItem(sessionSignOutKey) ?? "") !== signOutMarker(actorId));
}
export async function offlineSession(): Promise<Session | undefined> {
  const actorId = sessionStorage.getItem(sessionActorKey);
  if (!actorId || sessionEnded()) return;
  const cached = await transaction<CaptureScope[]>("scopes", "readonly", (store) => store.index("actorId").getAll(actorId));
  const active = cached.filter((scope) => eligibleScope(scope));
  if (!active.length) return;
  const branches = new Map<string, Session["branches"][number]>();
  for (const scope of active) {
    const branch = scope.session.branches.find((item) => item.id === scope.branchId);
    if (!branch) continue;
    const role = "counter";
    const roles = [...new Set([...(branches.get(branch.id)?.roles ?? []), role])];
    branches.set(branch.id, { ...branch, roles });
  }
  if (!branches.size) return;
  return { actor: { ...active[0].session.actor, owner: false }, branches: [...branches.values()] };
}
