/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";

type TrackerStatus = MemorizationContextValue["status"];

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockPrewarmOnIntent = vi.fn();
let mockMemorizationStatus: TrackerStatus = "idle";
let mockOverlay = { isOverlayMode: true, overlayVisible: false };

vi.mock("@/app/contexts/RecitationContext", () => ({
  useRecitation: () => ({
    status: "idle",
    currentVerseKey: null,
    recitedPage: null,
    chapters: [],
    reciters: [],
    settings: { reciterId: 1, perAyahRepeatCount: 1, playbackSpeed: 1 },
    updateSettings: vi.fn(),
    pageFirstVerseKey: "1:1",
    play: vi.fn(),
    togglePlayPause: vi.fn(),
    stop: vi.fn(),
    skipToNextVerse: vi.fn(),
    skipToPreviousVerse: vi.fn(),
    canSkipNext: false,
    canSkipPrevious: false,
    skipToNextWord: vi.fn(),
    skipToPreviousWord: vi.fn(),
    canSkipNextWord: false,
    canSkipPreviousWord: false,
    resetPerAyahRepeat: vi.fn(),
    openSettings: vi.fn(),
    playbackError: null,
  }),
}));

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () => ({
    status: mockMemorizationStatus,
    requestStart: vi.fn(),
    prewarmOnIntent: mockPrewarmOnIntent,
  }),
}));

vi.mock("@/app/contexts/NavOverlayContext", () => ({
  useNavOverlay: () => mockOverlay,
}));

vi.mock("@/app/hooks/use-is-reader-route", () => ({
  useIsReaderRoute: () => true,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/app/components/recitation/ReciterCombobox", () => ({
  ReciterCombobox: ({ trigger }: any) => trigger({ open: false }),
}));

vi.mock("@/app/components/recitation/MemorizationControlsBar", () => ({
  MemorizationControlsBar: () => <div data-testid="mem-controls" />,
}));

vi.mock("@/app/components/recitation/MemorizationConsentDialog", () => ({
  MemorizationConsentDialog: () => null,
}));

vi.mock("lucide-react", () => ({
  ChevronLeft: (props: any) => <span {...props} />,
  ChevronRight: (props: any) => <span {...props} />,
  ChevronsUpDown: (props: any) => <span {...props} />,
  CircleUserRound: (props: any) => <span {...props} />,
  Mic: (props: any) => <span {...props} />,
  Pause: (props: any) => <span {...props} />,
  Play: (props: any) => <span {...props} />,
  Repeat: (props: any) => <span {...props} />,
  Settings: (props: any) => <span {...props} />,
  Speech: (props: any) => <span {...props} />,
  SkipBack: (props: any) => <span {...props} />,
  SkipForward: (props: any) => <span {...props} />,
  Square: (props: any) => <span {...props} />,
}));

import { RecitationPlayerBar } from "./RecitationPlayerBar";

function renderBarClassName(): string {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<RecitationPlayerBar />);
  });
  const bar = renderer.root.find(
    (node) =>
      node.type === "div" &&
      typeof node.props.className === "string" &&
      node.props.className.includes("fq-recitation-bar"),
  );
  return bar.props.className as string;
}

describe("RecitationPlayerBar overlay toggle during memorization", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockMemorizationStatus = "idle";
    mockOverlay = { isOverlayMode: true, overlayVisible: false };
  });

  it("hides with overlay when memorization is idle", () => {
    expect(renderBarClassName()).toContain("translate-y-full");
  });

  it("hides with overlay when memorization is listening", () => {
    mockMemorizationStatus = "listening";
    expect(renderBarClassName()).toContain("translate-y-full");
  });

  it("shows with overlay when memorization is listening and overlayVisible is true", () => {
    mockMemorizationStatus = "listening";
    mockOverlay = { isOverlayMode: true, overlayVisible: true };
    expect(renderBarClassName()).not.toContain("translate-y-full");
  });

  it.each<TrackerStatus>(["downloading", "warming-up", "error"])(
    "stays pinned visible on overlay when memorization status is %s",
    (status) => {
      mockMemorizationStatus = status;
      expect(renderBarClassName()).not.toContain("translate-y-full");
    },
  );

  it("never applies translate-y-full outside overlay mode (desktop rail)", () => {
    mockMemorizationStatus = "listening";
    mockOverlay = { isOverlayMode: false, overlayVisible: false };
    expect(renderBarClassName()).not.toContain("translate-y-full");
  });

  it("warms the tracker on pointerdown of the Memorize trigger, before the click starts it", () => {
    mockPrewarmOnIntent.mockClear();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecitationPlayerBar />);
    });
    const trigger = renderer.root.find(
      (node) => node.type === "button" && node.props["data-testid"] === "memorization-start-button",
    );
    act(() => {
      trigger.props.onPointerDown();
    });
    expect(mockPrewarmOnIntent).toHaveBeenCalledTimes(1);
  });
});
