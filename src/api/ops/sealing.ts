import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

// AES-256-GCM. A sealed value is a 12-byte nonce, a 16-byte tag, then the encrypted bytes.
// The purpose (table and record) is authenticated, so a value copied to another record does not open.
type Keys = { current: number; byVersion: Map<number, Buffer> };
let loaded: { source: string; keys: Keys } | undefined;

// DATA_ENCRYPTION_KEYS holds "1:<base64 of 32 bytes>", comma separated. The highest version seals new values;
// keep older versions listed until npm run db:encrypt has moved every record to the new one.
export function encryptionKeys(): Keys {
  const local = ["local", "test"].includes(process.env.APP_ENV ?? "");
  const source = process.env.DATA_ENCRYPTION_KEYS || (local ? "synthetic" : "");
  if (loaded?.source === source) return loaded.keys;
  const byVersion = new Map<number, Buffer>();
  if (source === "synthetic") {
    // Not a secret. It only protects made-up records on a developer's computer.
    byVersion.set(1, createHash("sha256").update("synthetic development records").digest());
  } else {
    for (const entry of source.split(",").filter(Boolean)) {
      const [, version, encoded] = /^\s*(\d{1,4}):([A-Za-z0-9+/]{43}=)\s*$/.exec(entry) ?? [];
      if (!version || !encoded || Number(version) < 1 || byVersion.has(Number(version))) {
        throw new Error("DATA_ENCRYPTION_KEYS needs entries like 1:<base64 of 32 random bytes>, each version once.");
      }
      byVersion.set(Number(version), Buffer.from(encoded, "base64"));
    }
  }
  if (!byVersion.size) throw new Error("Set DATA_ENCRYPTION_KEYS before starting the API.");
  const keys = { current: Math.max(...byVersion.keys()), byVersion };
  loaded = { source, keys };
  return keys;
}

function keyFor(version: number) {
  const key = encryptionKeys().byVersion.get(version);
  if (!key) throw new Error(`Encryption key version ${version} is not configured.`);
  return key;
}

export function seal(plain: Buffer | string, purpose: string) {
  const version = encryptionKeys().current;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(version), nonce);
  cipher.setAAD(Buffer.from(purpose));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { version, sealed: Buffer.concat([nonce, cipher.getAuthTag(), encrypted]) };
}

// A null version marks a record saved before encryption was added.
export function unseal(stored: Buffer, version: number | null, purpose: string) {
  if (version === null) return stored;
  const decipher = createDecipheriv("aes-256-gcm", keyFor(version), stored.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(stored.subarray(12, 28));
  return Buffer.concat([decipher.update(stored.subarray(28)), decipher.final()]);
}

export const sealPurpose = {
  identifier: (employeeId: string, field: string) => `staff_identifiers:${employeeId.toLowerCase()}:${field}`,
  staffFile: (id: string) => `staff_documents:${id.toLowerCase()}`,
  clinicalFile: (id: string) => `clinical_documents:${id.toLowerCase()}`,
};

const lastFour = (value: string) => value.length > 4 ? value.slice(-4) : "";
export function sealIdentifier(value: string, employeeId: string, field: string) {
  return { ...seal(value, sealPurpose.identifier(employeeId, field)), lastFour: lastFour(value) };
}

function signature(text: string, version: number) {
  const key = Buffer.from(hkdfSync("sha256", keyFor(version), Buffer.alloc(0), "file links", 32));
  return createHmac("sha256", key).update(text).digest();
}

export function signLink(claims: object, expiresAt: number) {
  const version = encryptionKeys().current;
  const text = Buffer.from(JSON.stringify({ ...claims, expiresAt, version })).toString("base64url");
  return `${text}.${signature(text, version).toString("base64url")}`;
}

export function readLink<T extends object>(token: string): T | null {
  const [text = "", given = ""] = token.split(".");
  try {
    const claims = JSON.parse(Buffer.from(text, "base64url").toString()) as T & { expiresAt: number; version: number };
    const expected = signature(text, claims.version);
    const actual = Buffer.from(given, "base64url");
    return actual.length === expected.length && timingSafeEqual(actual, expected) && claims.expiresAt > Date.now() ? claims : null;
  } catch {
    return null;
  }
}
