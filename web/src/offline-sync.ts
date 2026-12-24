import { useEffect, useRef, useState } from "react";
import { ApiError, api, write } from "./api";
import { currentDevice, forgetFinished, readIntents, updateIntent, type Intent } from "./offline-store";

type CountStatus = { id: string; reviewedAt: string | null; reviewedQuantity: number | null; movementId: string | null };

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
    async function request<T>(path: string, init: RequestInit = {}) {
      const controller = new AbortController();
      const stop = () => controller.abort();
      if (abort.signal.aborted) stop();
      else abort.signal.addEventListener("abort", stop, { once: true });
      const timer = window.setTimeout(stop, 12_000);
      try { return await api<T>(path, token, { ...init, signal: controller.signal }); }
      finally {
        window.clearTimeout(timer);
        abort.signal.removeEventListener("abort", stop);
      }
    }

    async function refresh() {
      const found = await readIntents(actorId);
      if (alive) setEntries(found.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key)));
      return found;
    }
    async function replay(onReachable: () => void) {
      let queue: Intent[] | undefined;
      try { queue = await refresh(); }
      catch { if (alive) setError("Device storage is unavailable. Online operations can still be used."); }
      if (!alive) return;
      if (!navigator.onLine) { setConnection("offline"); return; }
      if (Date.now() < nextAttempt) return;
      const probe = await request<{ actor: { id: string } }>("/session");
      if (!alive) return;
      if (!probe?.actor?.id) throw new Error("Staff session unavailable");
      if (probe.actor.id !== actorId) { setConnection("sign-in"); return; }
      onReachable();
      setConnection("online");
      if (!queue) return;
      const byBranch = new Map<string, Intent[]>();
      for (const entry of queue) {
        if (entry.status !== "pending" && entry.status !== "staged") continue;
        const branch = byBranch.get(entry.branchId) ?? [];
        branch.push(entry);
        byBranch.set(entry.branchId, branch);
      }
      async function replayBranch(branch: Intent[]) {
        const staged = branch.filter((item) => item.status === "staged" && item.mode === "count" && item.resultId);
        for (let offset = 0; offset < staged.length; offset += 50) {
          if (!alive) return;
          const page = staged.slice(offset, offset + 50);
          const params = new URLSearchParams(page.map((item) => ["ids", item.resultId!]));
          try {
            const counts = await request<CountStatus[]>(`/operations/${page[0]!.branchId}/counts?${params}`);
            const byId = new Map(counts.map((count) => [count.id, count]));
            for (const item of page) {
              const result = byId.get(item.resultId!);
              if (!result?.reviewedAt) continue;
              await updateIntent(item.key, { status: "reviewed", reviewedAt: result.reviewedAt,
                reviewedQuantity: result.reviewedQuantity ?? undefined, movementId: result.movementId }, ["staged"]);
            }
            channel?.postMessage("refresh");
          } catch (problem) {
            if (!(problem instanceof ApiError) || problem.status !== 403) throw problem;
          }
        }
        for (const entry of branch.filter((item) => item.status === "pending")) {
          if (!alive) return;
          const attemptedAt = new Date().toISOString();
          try {
            if (!entry.payload.deviceId || entry.payload.deviceId !== currentDevice()) {
              throw new ApiError(409, "The original device registration is unavailable. Keep this record for reconciliation.");
            }
            const result = await request<{ id: string }>(`/operations/${entry.branchId}/${entry.mode === "sale" ? "sales" : "counts"}`,
              write("POST", { ...entry.payload, requestKey: entry.key }));
            if (!result?.id) throw new Error("The server did not confirm the result.");
            await updateIntent(entry.key, { status: entry.mode === "sale" ? "synced" : "staged", resultId: result.id, attemptedAt },
              ["pending", "review"]);
            callback.current();
          } catch (problem) {
            if (!alive) return;
            if (problem instanceof ApiError && [400, 403, 404, 409, 422].includes(problem.status)) {
              await updateIntent(entry.key, { status: "review", message: problem.message, attemptedAt }, ["pending"]);
            } else {
              await updateIntent(entry.key, { attemptedAt }, ["pending"]);
              throw problem;
            }
          }
          channel?.postMessage("refresh");
        }
      }
      const lanes = [...byBranch.values()];
      const failures: unknown[] = [];
      for (let offset = 0; offset < lanes.length; offset += 2) {
        const batch = await Promise.allSettled(lanes.slice(offset, offset + 2).map(replayBranch));
        for (const outcome of batch) if (outcome.status === "rejected") failures.push(outcome.reason);
      }
      await refresh();
      if (failures.length) throw failures.find((error) => error instanceof ApiError && error.status === 401) ?? failures[0];
      backoff = 1500;
      nextAttempt = 0;
      if (alive) setError("");
    }
    async function sync() {
      if (!alive || syncing) return;
      syncing = true;
      let reachedApi = false;
      const run = () => replay(() => { reachedApi = true; });
      try {
        if (navigator.locks) await navigator.locks.request(`optical-replay-${actorId}`, { ifAvailable: true }, async (lock) => {
          if (lock) await run();
          else await refresh();
        });
        else await run();
      } catch (problem) {
        if (!alive) return;
        if (problem instanceof ApiError && problem.status === 401) setConnection("sign-in");
        else {
          setConnection(reachedApi ? "online" : "offline");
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
    void forgetFinished(actorId).catch(() => undefined).then(() => sync());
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
