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
let mockRecitationStatus: "idle" | "playing" | "paused" | "loading" = "idle";
let mockRecitationSettings = { reciterId: 1, perAyahRepeatCount: 1, playbackSpeed: 1 };

vi.mock("@/app/contexts/RecitationContext", () => ({
  useRecitation: () => ({
    status: mockRecitationStatus,
    currentVerseKey: mockRecitationStatus === "idle" ? null : "2:255",
    recitedPage: mockRecitationStatus === "idle" ? null : 42,
    chapters: [],
    reciters: [],
    settings: mockRecitationSettings,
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
  Headphones: (props: any) => <span {...props} />,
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
    mockRecitationStatus = "idle";
    mockRecitationSettings = { reciterId: 1, perAyahRepeatCount: 1, playbackSpeed: 1 };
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

  it("renders icons-only controls in idle mode without visible text labels beneath icons (ADR 0083)", () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecitationPlayerBar />);
    });
    const memTrigger = renderer.root.find(
      (node) => node.type === "button" && node.props["data-testid"] === "memorization-start-button",
    );
    expect(memTrigger.props["aria-label"]).toBe("Start memorization");
    expect(memTrigger.children.every((c) => typeof c !== "string")).toBe(true);
    expect(
      renderer.root.findAll(
        (node) => typeof node.props.className === "string" && node.props.className.includes("fq-recitation-mem-label"),
      ),
    ).toHaveLength(0);
    expect(
      renderer.root.findAll(
        (node) => typeof node.props.className === "string" && node.props.className.includes("fq-tray-grip"),
      ),
    ).toHaveLength(1);
    // Idle transport wrapper must stay a real flex box (never display:contents) so E2E layout measurements work.
    const transportZone = renderer.root.find(
      (node) =>
        node.type === "div" &&
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-rail-transport"),
    );
    expect(transportZone.props.className).not.toContain("contents");
    // Idle Play button uses bare outline chrome styling rather than the active tonal circle.
    const listenBtn = renderer.root.find(
      (node) => node.type === "button" && node.props["data-state"] === "idle",
    );
    expect(listenBtn.props.className).toContain("fq-chrome-btn-live");
    expect(listenBtn.props.className).not.toContain("fq-recitation-play");
  });

  it("elevates Play/Pause into fq-recitation-play with progress ring and highlights active repeat/speed while playing", () => {
    mockRecitationStatus = "playing";
    mockRecitationSettings = { reciterId: 1, perAyahRepeatCount: 3, playbackSpeed: 1.25 };
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecitationPlayerBar />);
    });
    const pauseBtn = renderer.root.find(
      (node) => node.type === "button" && node.props["data-state"] === "playing",
    );
    expect(pauseBtn.props.className).toContain("fq-recitation-play");
    expect(pauseBtn.props["aria-pressed"]).toBe(true);
    expect(
      renderer.root.findAll(
        (node) => typeof node.props.className === "string" && node.props.className.includes("fq-recitation-play-ring"),
      ),
    ).toHaveLength(1);

    const tonalActiveButtons = renderer.root.findAll(
      (node) =>
        node.type === "button" &&
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-chrome-tonal-active"),
    );
    expect(tonalActiveButtons).toHaveLength(2);
  });
});
