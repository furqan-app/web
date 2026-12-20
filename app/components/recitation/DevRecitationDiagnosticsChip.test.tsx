/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let mockStatus: MemorizationContextValue["status"] = "idle";
let mockHasTrace = true;
const mockMistakeCounts = { major: 0, tajweed: 0 };

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () =>
    ({
      engine: "tajweedformer",
      status: mockStatus,
      mistakeCounts: mockMistakeCounts,
      blockedError: null,
    }) as Partial<MemorizationContextValue> as MemorizationContextValue,
}));

vi.mock("@/app/lib/recitation-tracker/tajweedformer-dev-trace", () => ({
  isDevTraceEnabled: () => true,
  getDevDebugUiSnapshot: () => ({
    hasTrace: mockHasTrace,
    bookmarkCount: 1,
    audioEnabled: true,
    audioRecording: mockStatus === "listening",
  }),
  subscribeDevDebugUi: () => () => {},
  downloadDevTraceBundle: vi.fn(),
  recordDevTraceBookmark: vi.fn(),
  setDevAudioCaptureEnabled: vi.fn(),
  startDevAudioCapture: vi.fn(),
  stopDevAudioCapture: vi.fn(),
}));

vi.mock("lucide-react", () => ({
  Bookmark: (props: any) => <span data-icon="bookmark" {...props} />,
  Download: (props: any) => <span data-icon="download" {...props} />,
  Radio: (props: any) => <span data-icon="radio" {...props} />,
}));

import { DevRecitationDiagnosticsChip } from "./DevRecitationDiagnosticsChip";

describe("DevRecitationDiagnosticsChip", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockStatus = "idle";
    mockHasTrace = true;
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays hidden when status is idle even if a previous trace exists", () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<DevRecitationDiagnosticsChip />);
    });
    expect(renderer.toJSON()).toBeNull();
    act(() => {
      renderer.unmount();
    });
  });

  it("renders during active recitation sessions", () => {
    mockStatus = "listening";
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<DevRecitationDiagnosticsChip />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "memorization-dev-diagnostics",
      }),
    ).toBeDefined();
    act(() => {
      renderer.unmount();
    });
  });
});
