import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { claimVisits, currentVisitStreak, recordVisit, signOutVisits, syncVisits, visitSnapshot } from "./store";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.get(key) ?? null; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
}

beforeEach(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("localStorage", new MemoryStorage());
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("local visit dates", () => {
  it("reads a snapshot using one owner even if another tab switches accounts mid-read", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 12));
    claimVisits("12"); recordVisit(); claimVisits("13");
    const original = localStorage.getItem.bind(localStorage);
    let ownerReads = 0;
    vi.spyOn(localStorage, "getItem").mockImplementation((key) => {
      if (key === "fq-visit-owner") return ++ownerReads === 1 ? "12" : "13";
      return original(key);
    });
    expect(visitSnapshot()).toBe("12:1");
    vi.useRealTimers();
  });
  it("records once, carries guest days to the first account, and keeps accounts separate", () => {
    recordVisit(new Date(2026, 11, 27));
    recordVisit(new Date(2026, 11, 28));
    recordVisit(new Date(2026, 11, 28));
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(2);
    claimVisits("12");
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(2);
    claimVisits("13");
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(0);
    recordVisit(new Date(2026, 11, 28));
    signOutVisits();
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(0);
    claimVisits("12");
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(2);
  });
  it("recovers an interrupted guest transfer without moving those dates to another account", () => {
    recordVisit(new Date(2026, 11, 28));
    localStorage.setItem("fq-visit-guest-claim", "12");
    claimVisits("13");
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(0);
    claimVisits("12");
    expect(currentVisitStreak(new Date(2026, 11, 28))).toBe(1);
  });
  it("retains pending offline dates and unions remote dates without double counting", async () => {
    claimVisits("12");
    recordVisit(new Date(2026, 11, 29));
    vi.stubGlobal("navigator", { onLine: false });
    await syncVisits();
    expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("pending");
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ json: async () => ({ success: true, data: { accepted: ["2026-12-29"] } }) })
      .mockResolvedValueOnce({ json: async () => ({ success: true, data: { userId: "12", dates: ["2026-12-28", "2026-12-29"] } }) }));
    await syncVisits();
    expect(currentVisitStreak(new Date(2026, 11, 29))).toBe(2);
    expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("synced");
  });
  it("runs another sync for a visit recorded during an in-flight sync", async () => {
    claimVisits("12");
    recordVisit(new Date(2026, 11, 28));
    let finish!: (response: { json: () => Promise<unknown> }) => void;
    vi.stubGlobal("fetch", vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce({ json: async () => ({ success: true, data: { userId: "12", dates: ["2026-12-28"] } }) })
      .mockResolvedValueOnce({ json: async () => ({ success: true, data: { accepted: ["2026-12-29"] } }) })
      .mockResolvedValueOnce({ json: async () => ({ success: true, data: { userId: "12", dates: ["2026-12-28", "2026-12-29"] } }) }));
    const first = syncVisits();
    recordVisit(new Date(2026, 11, 29));
    void syncVisits();
    finish({ json: async () => ({ success: true, data: { accepted: ["2026-12-28"] } }) });
    await first;
    await vi.waitFor(() => expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("synced"));
  });
  it("keeps the original account pending if the account changes while a push is in flight", async () => {
    claimVisits("12");
    recordVisit(new Date(2026, 11, 29));
    let finish!: (response: { json: () => Promise<unknown> }) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { finish = resolve; })));
    const pending = syncVisits();
    claimVisits("13");
    vi.stubGlobal("navigator", { onLine: false });
    finish({ json: async () => ({ success: true, data: { accepted: ["2026-12-29"] } }) });
    await pending;
    expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("pending");
    expect(localStorage.getItem("fq-visit-day:13:2026-12-29")).toBeNull();
  });
  it("keeps dates pending when a success response fails to acknowledge the batch", async () => {
    claimVisits("12");
    recordVisit(new Date(2026, 11, 29));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ json: async () => ({ success: true, data: { accepted: [] } }) }));
    await syncVisits();
    expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("pending");
  });
  it("does not acknowledge pending data when the server rejects the request", async () => {
    claimVisits("12");
    recordVisit(new Date(2026, 11, 29));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ json: async () => ({ success: false, code: 409 }) }));
    await syncVisits();
    expect(localStorage.getItem("fq-visit-day:12:2026-12-29")).toBe("pending");
  });
  it("handles localStorage failures gracefully without throwing or inventing visits", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = {
      get length() { throw new Error("SecurityError"); },
      clear() { throw new Error("SecurityError"); },
      getItem() { throw new Error("SecurityError"); },
      key() { throw new Error("SecurityError"); },
      removeItem() { throw new Error("SecurityError"); },
      setItem() { throw new Error("QuotaExceededError"); },
    } as unknown as Storage;
    vi.stubGlobal("localStorage", broken);
    expect(() => recordVisit(new Date(2026, 11, 29))).not.toThrow();
    expect(() => claimVisits("12")).not.toThrow();
    expect(() => signOutVisits()).not.toThrow();
    expect(visitSnapshot()).toBe("guest:0");
    expect(currentVisitStreak(new Date(2026, 11, 29))).toBe(0);
    warn.mockRestore();
  });
  it("preserves a concurrent guest date written mid-transfer instead of deleting it uncopied", () => {
    recordVisit(new Date(2026, 11, 28));
    const originalSetItem = localStorage.setItem.bind(localStorage);
    let injected = false;
    vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      originalSetItem(key, value);
      if (!injected && key === "fq-visit-day:12:2026-12-28") {
        injected = true;
        originalSetItem("fq-visit-day:guest:2026-12-29", "pending");
      }
    });
    claimVisits("12");
    expect(localStorage.getItem("fq-visit-day:12:2026-12-28")).toBe("pending");
    expect(localStorage.getItem("fq-visit-day:guest:2026-12-29")).toBe("pending");
  });
});
