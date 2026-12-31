import { isVisitDate, localVisitDate, visitStreak } from "./dates";

const PREFIX = "fq-visit-day:";
const OWNER_KEY = "fq-visit-owner";
const GUEST_CLAIM_KEY = "fq-visit-guest-claim";
const GUEST = "guest";
type Listener = () => void;
const listeners = new Set<Listener>();
let syncPromise: Promise<void> | null = null;
let syncRequested = false;

function owner(): string {
  if (typeof window === "undefined") return GUEST;
  try { return localStorage.getItem(OWNER_KEY) || GUEST; } catch { return GUEST; }
}
function dayKey(who: string, date: string): string { return `${PREFIX}${who}:${date}`; }
function notify() { listeners.forEach((listener) => listener()); }
function readDays(who: string): Array<{ key: string; date: string; pending: boolean }> {
  if (typeof window === "undefined") return [];
  try {
    const prefix = `${PREFIX}${who}:`;
    const rows: Array<{ key: string; date: string; pending: boolean }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const date = key.slice(prefix.length);
      if (isVisitDate(date)) rows.push({ key, date, pending: localStorage.getItem(key) === "pending" });
    }
    return rows;
  } catch { return []; }
}

export function subscribeVisits(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function currentVisitStreak(now = new Date()): number {
  return visitStreak(readDays(owner()).map((row) => row.date), localVisitDate(now));
}

export function visitSnapshot(): string {
  const who = owner();
  const dates = readDays(who).map((row) => row.date);
  return `${who}:${visitStreak(dates, localVisitDate())}`;
}
export function serverVisitSnapshot(): string { return "guest:0"; }

/** No existing date is overwritten: repeated visits never turn an acknowledged date pending. */
export function recordVisit(now = new Date()): void {
  if (typeof window === "undefined") return;
  try {
    recoverGuestClaim();
    const key = dayKey(owner(), localVisitDate(now));
    if (localStorage.getItem(key) === null) localStorage.setItem(key, "pending");
    notify();
  } catch (error) { console.warn("Unable to save visit day locally", error); }
}

/** Recover an interrupted transfer before another guest or account can reuse the partition. */
function recoverGuestClaim(): void {
  const claimedBy = localStorage.getItem(GUEST_CLAIM_KEY);
  if (!claimedBy || !/^\d+$/.test(claimedBy)) return;
  // Snapshot once so a concurrent tab writing a new guest date cannot have
  // its key deleted without being copied to the target account first.
  const guestRows = readDays(GUEST);
  for (const row of guestRows) {
    const target = dayKey(claimedBy, row.date);
    if (localStorage.getItem(target) === null) localStorage.setItem(target, "pending");
  }
  for (const row of guestRows) localStorage.removeItem(row.key);
  localStorage.removeItem(GUEST_CLAIM_KEY);
}

/** Only an observed authenticated user may claim guest dates. Account switches never merge accounts. */
export function claimVisits(userId: string): void {
  if (!/^\d+$/.test(userId) || typeof window === "undefined") return;
  try {
    recoverGuestClaim();
    const previous = owner();
    if (previous === userId) return;
    if (previous === GUEST) {
      localStorage.setItem(GUEST_CLAIM_KEY, userId);
      recoverGuestClaim();
    }
    localStorage.setItem(OWNER_KEY, userId);
    notify();
  } catch (error) { console.warn("Unable to associate local visits", error); }
}

/** A deliberate sign-out, not a failed session fetch, starts a new guest partition. */
export function signOutVisits(): void {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(OWNER_KEY, GUEST); notify(); } catch (error) { console.warn("Unable to change visit owner", error); }
}

async function reconcile(who: string): Promise<void> {
  try {
    if (owner() !== who) return;
    const pending = readDays(who).filter((row) => row.pending);
    for (let i = 0; i < pending.length; i += 366) {
      if (owner() !== who) return;
      const batch = pending.slice(i, i + 366);
      const response = await fetch("/api/visit-days", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: who, dates: batch.map((row) => row.date) }) });
      const envelope = await response.json();
      const accepted = envelope.data?.accepted;
      if (!envelope.success || !Array.isArray(accepted) || owner() !== who ||
          !batch.every((row) => accepted.includes(row.date))) return;
      for (const row of batch) localStorage.setItem(row.key, "synced");
    }
    const response = await fetch("/api/visit-days", { headers: { "content-type": "application/json" }, cache: "no-store" });
    const envelope = await response.json();
    if (!envelope.success || String(envelope.data?.userId) !== who || !Array.isArray(envelope.data?.dates) || owner() !== who) return;
    for (const date of envelope.data.dates) {
      if (!isVisitDate(date)) continue;
      const key = dayKey(who, date);
      if (localStorage.getItem(key) === null) localStorage.setItem(key, "synced");
    }
    notify();
  } catch { /* Offline or storage failure: keep pending dates for the next attempt. */ }
}

export function syncVisits(): Promise<void> {
  const who = owner();
  if (who === GUEST || typeof navigator === "undefined" || navigator.onLine === false) return Promise.resolve();
  if (syncPromise) {
    syncRequested = true;
    return syncPromise;
  }
  syncPromise = reconcile(who).finally(() => {
    syncPromise = null;
    const shouldRetry = syncRequested || owner() !== who;
    syncRequested = false;
    if (shouldRetry) void syncVisits();
  });
  return syncPromise;
}

export function visitsStorageChanged(event: StorageEvent): void {
  if (event.key === null || event.key === OWNER_KEY || event.key === GUEST_CLAIM_KEY || event.key.startsWith(PREFIX)) notify();
}
