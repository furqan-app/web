import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ record: vi.fn(), claim: vi.fn(), signOut: vi.fn(), sync: vi.fn().mockResolvedValue(undefined), change: vi.fn(), status: "unauthenticated", userId: undefined as number | undefined }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: mock.status, data: mock.userId ? { user: { id: mock.userId } } : null }) }));
vi.mock("@/app/lib/visits/store", () => ({ recordVisit: mock.record, claimVisits: mock.claim, signOutVisits: mock.signOut, syncVisits: mock.sync, visitsStorageChanged: mock.change }));
import { VisitSync } from "./VisitSync";

let page: EventTarget & { visibilityState: string };
let browser: EventTarget & { location?: { pathname: string } };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 28, 12));
  vi.clearAllMocks();
  mock.status = "unauthenticated"; mock.userId = undefined;
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  browser = Object.assign(new EventTarget(), { location: { pathname: "/ar" } });
  vi.stubGlobal("document", page); vi.stubGlobal("window", browser);
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("visit lifecycle", () => {
  it("records an entry, a visible return and a new local day", () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<VisitSync />); });
    expect(mock.signOut).toHaveBeenCalledTimes(1);
    expect(mock.record).toHaveBeenCalledTimes(1);
    act(() => { page.visibilityState = "hidden"; page.dispatchEvent(new Event("visibilitychange")); });
    expect(mock.record).toHaveBeenCalledTimes(1);
    act(() => { page.visibilityState = "visible"; page.dispatchEvent(new Event("visibilitychange")); });
    expect(mock.record).toHaveBeenCalledTimes(2);
    act(() => { vi.advanceTimersByTime(12 * 60 * 60 * 1000 + 1000); });
    expect(mock.record).toHaveBeenCalledTimes(3);
    act(() => tree.unmount());
  });
  it("does not record while hidden on cold launch until visible", () => {
    page.visibilityState = "hidden";
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<VisitSync />); });
    expect(mock.record).not.toHaveBeenCalled();
    act(() => { page.visibilityState = "visible"; page.dispatchEvent(new Event("visibilitychange")); });
    expect(mock.record).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
  it("waits for online session resolution before recording, but records immediately offline", () => {
    mock.status = "loading";
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<VisitSync />); });
    expect(mock.record).not.toHaveBeenCalled();
    act(() => tree.unmount());

    vi.stubGlobal("navigator", { onLine: false });
    act(() => { tree = create(<VisitSync />); });
    expect(mock.record).toHaveBeenCalledTimes(1);
    expect(mock.signOut).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
  it("claims a guest only on observed authentication", () => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<VisitSync />); });
    expect(mock.claim).not.toHaveBeenCalled();
    act(() => { mock.status = "authenticated"; mock.userId = 42; tree.update(<VisitSync />); });
    expect(mock.claim).toHaveBeenCalledWith("42");
    act(() => tree.unmount());
  });
});
