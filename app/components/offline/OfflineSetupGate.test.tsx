import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import { OfflineSetupGate } from "./OfflineSetupGate";
import type { PrecacheState } from "@hooks/use-pwa-precache";

let mockPrecacheState: PrecacheState = "unknown";
let mockIsStandalone = true;
let mockDismissed = false;

const mockHideNativeSplash = vi.fn();

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@hooks/use-pwa-precache", () => ({
  usePwaPrecache: () => ({
    isStandalone: mockIsStandalone,
    state: mockPrecacheState,
    cached: 0,
    total: 604,
    failed: 0,
    dismissed: mockDismissed,
    start: vi.fn(),
    cancel: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock("@/app/utils/platform", () => ({
  hideNativeSplash: (instant?: boolean) => mockHideNativeSplash(instant),
}));

vi.mock("@components/offline/OfflineDownloadPanel", () => ({
  OfflineDownloadPanel: ({ state }: { state: string }) => (
    <div data-panel-state={state} />
  ),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => (
    <div data-dialog>{children}</div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
}));

describe("OfflineSetupGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrecacheState = "unknown";
    mockIsStandalone = true;
    mockDismissed = false;
  });

  it("renders null and keeps native splash up while precache state is unknown", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<OfflineSetupGate />);
    });

    expect(renderer?.toJSON()).toBeNull();
    expect(mockHideNativeSplash).not.toHaveBeenCalled();
    renderer?.unmount();
  });

  it("renders dialog and dismisses native splash immediately when state is idle", async () => {
    mockPrecacheState = "idle";
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<OfflineSetupGate />);
    });

    expect(renderer?.toJSON()).not.toBeNull();
    expect(mockHideNativeSplash).toHaveBeenCalledWith(true);
    renderer?.unmount();
  });
});
