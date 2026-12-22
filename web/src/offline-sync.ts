import { useEffect, useRef, useState } from "react";
import { ApiError, api, write } from "./api";
import { readIntents, updateIntent, type Intent } from "./offline-store";

export function useOfflineSync(actorId: string, token: string, confirmed: () => void) {
  const [entries, setEntries] = useState<Intent[]>([]);
  const [connection, setConnection] = useState<"checking" | "online" | "offline" | "sign-in">("checking");
  const [error, setError] = useState("");
  const rerun = useRef<() => void>(() => {});
  const callback = useRef(confirmed);
  callback.current = confirmed;

  useEffect(() => {
    let alive = true;
    let syncing = false;
    let nextAttempt = 0;
    let backoff = 1500;
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("optical-offline-queue") : undefined;
    const abort = new AbortController();

    async function refresh() {
      const found = await readIntents(actorId);
      if (alive) setEntries(found.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key)));
      return found;
    }
    async function replay() {
      let queue: Intent[] | undefined;
      try { queue = await refresh(); }
      catch { if (alive) setError("Device storage is unavailable. Online operations can still be used."); }
      if (!alive) return;
      if (!navigator.onLine) { setConnection("offline"); return; }
      if (Date.now() < nextAttempt) return;
      const probe = await api<{ actor: { id: string } }>("/session", token, { signal: abort.signal });
      if (!alive) return;
      if (probe?.actor?.id !== actorId) { setConnection("sign-in"); return; }
      setConnection("online");
      if (!queue) return;
      const pending = queue.filter((item) => item.status === "pending");
      for (const entry of pending) {
        if (!alive) break;
        const attemptedAt = new Date().toISOString();
        try {
          const result = await api<{ id: string }>(`/operations/${entry.branchId}/${entry.mode === "sale" ? "sales" : "counts"}`,
            token, { ...write("POST", { ...entry.payload, requestKey: entry.key }), signal: abort.signal });
          if (!result?.id) throw new Error("The server did not confirm the result.");
          await updateIntent(entry.key, { status: entry.mode === "sale" ? "synced" : "staged", resultId: result.id, attemptedAt },
            ["pending", "review"]);
          callback.current();
        } catch (problem) {
          if (!alive) break;
          if (problem instanceof ApiError && [400, 403, 404, 409, 422].includes(problem.status)) {
            await updateIntent(entry.key, { status: "review", message: problem.message, attemptedAt }, ["pending"]);
          } else {
            await updateIntent(entry.key, { attemptedAt }, ["pending"]);
            throw problem;
          }
        }
        channel?.postMessage("refresh");
        await refresh();
      }
      backoff = 1500;
      nextAttempt = 0;
      if (alive) setError("");
    }
    async function sync() {
      if (!alive || syncing) return;
      syncing = true;
      try {
        if (navigator.locks) await navigator.locks.request(`optical-replay-${actorId}`, { ifAvailable: true }, async (lock) => {
          if (lock) await replay();
          else await refresh();
        });
        else await replay();
      } catch (problem) {
        if (!alive) return;
        if (problem instanceof ApiError && problem.status === 401) setConnection("sign-in");
        else {
          setConnection("offline");
          setError("Sync is waiting for the service or local storage. Pending work stays visible.");
          nextAttempt = Date.now() + backoff + Math.random() * 500;
          backoff = Math.min(backoff * 2, 45000);
        }
      } finally { syncing = false; }
    }
    const wake = () => { nextAttempt = 0; void sync(); };
    rerun.current = wake;
    const onMessage = () => { void refresh().catch(() => {}); };
    const onVisibility = () => { if (!document.hidden) wake(); };
    channel?.addEventListener("message", onMessage);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(() => { if (!document.hidden) void sync(); }, 5000);
    void sync();
    return () => {
      alive = false;
      abort.abort();
      window.clearInterval(interval);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", onVisibility);
      channel?.close();
    };
  }, [actorId, token]);

  return { entries: entries.filter((entry) => entry.actorId === actorId), connection, error, retry: () => rerun.current() };
}
