import { useEffect, useState } from "react";

const origin = import.meta.env.VITE_API_ORIGIN || "";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, token = "", init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(origin + "/api" + path, { ...init, headers, cache: "no-store" });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, body?.message || "Could not load this view.");
  return body as T;
}

export async function download(path: string, token: string, filename: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(origin + "/api" + path, { ...init, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.message || "Could not download the file.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Private files open through a link that stops working after two minutes.
export async function fileUrl(path: string, token: string) {
  const { url } = await api<{ url: string }>(path + "/link", token, { method: "POST" });
  return origin + "/api" + url;
}

export async function downloadFile(path: string, token: string, filename: string) {
  const link = document.createElement("a");
  link.href = await fileUrl(path, token);
  link.download = filename;
  link.click();
}

export function useData<T>(path: string | null, token = "", revision = 0) {
  const key = JSON.stringify([path, token, revision]);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    api<T>(path, token, { signal: abort.signal }).then(
      (data) => { if (!abort.signal.aborted) setResult({ key, data }); },
      (error) => { if (!abort.signal.aborted) setResult({ key, error: error instanceof ApiError ? error.message
        : "Could not reach the clinic server. Check the connection, then reload this page." }); },
    );
    return () => abort.abort();
  }, [path, token, key]);
  return result?.key === key ? result : undefined;
}

// The retry key lets the server recognise a repeated create after a lost reply.
export function write(method: string, data?: object, retryKey?: string): RequestInit {
  return { method, body: data && JSON.stringify(data), headers: retryKey ? { "Idempotency-Key": retryKey } : undefined };
}

export type Branch = { id: string; code: string; name: string; active: boolean; roles: string[] };
export type Session = { actor: { id: string; name: string; owner: boolean }; branches: Branch[]; demo?: boolean };
export type BranchSummary = Omit<Branch, "roles"> & { address: string; onHand: number | null; openReservations: number | null };
export type Stock = {
  branchId: string; branchName: string; active: boolean; productId: string; sku: string; barcode: string | null;
  name: string; variant: string; category: string; productReorderPoint: number; reorderPoint: number;
  reorderOverride: number | null; onHand: number; reserved: number; available: number; low: boolean; unitPrice: number | null;
};
export type Movement = {
  id: string; branchId: string; branchName: string; productId: string; sku: string; name: string;
  actor: string; kind: string; delta: number; reason: string; reference: string; correctsId: string | null; createdAt: string;
};

export function query(params: Record<string, string>) {
  return new URLSearchParams(Object.entries(params).filter(([, value]) => value !== "")).toString();
}

export const stockRoles = ["counter"];
export const categoryNames = ["Frames", "Lenses", "Contacts", "Solutions", "Accessories"];
export const roleNames: Record<string, string> = {
  owner: "Owner", counter: "Counter staff", optometrist: "Optometrist",
};
