import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ComponentType, ReactNode } from "react";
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
  OfflineDownloadPanel: ({
    state,
    title,
    TitleComponent,
  }: {
    state: string;
    title: string;
    TitleComponent?: ComponentType<{ className?: string; children?: ReactNode }>;
  }) => {
    const Heading = TitleComponent ?? "h2";
    return (
      <div data-panel-state={state}>
        {state === "idle" && <Heading className="text-sm font-semibold">{title}</Heading>}
      </div>
    );
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => (
    <div data-dialog>{children}</div>
  ),
  DialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({
    children,
    className,
  }: {
    children: ReactNode;
    className?: string;
  }) => <h2 className={className}>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => (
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

  it("renders a single visible DialogTitle heading and dismisses native splash when idle", async () => {
    mockPrecacheState = "idle";
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<OfflineSetupGate />);
    });

    const headings = renderer?.root.findAllByType("h2") ?? [];
    expect(headings).toHaveLength(1);
    expect(headings[0].props.className).not.toContain("sr-only");
    expect(mockHideNativeSplash).toHaveBeenCalledWith(true);
    renderer?.unmount();
  });

  it("renders an sr-only DialogTitle for non-idle states", async () => {
    mockPrecacheState = "offline";
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<OfflineSetupGate />);
    });

    const headings = renderer?.root.findAllByType("h2") ?? [];
    expect(headings).toHaveLength(1);
    expect(headings[0].props.className).toContain("sr-only");
    expect(mockHideNativeSplash).toHaveBeenCalledWith(true);
    renderer?.unmount();
  });
});
