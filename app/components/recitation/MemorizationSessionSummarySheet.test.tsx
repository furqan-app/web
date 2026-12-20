/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";
import type { SessionSummaryData } from "@/app/lib/recitation-tracker";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockDismiss = vi.fn();
const mockJumpTo = vi.fn();
const mockAudioPlay = vi.fn(async () => undefined);
const mockAudioPause = vi.fn();
const audioSources: string[] = [];
let mockSessionSummary: SessionSummaryData | null = null;
let mockStatus: MemorizationContextValue["status"] = "idle";

class FakeAudio {
  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(src: string) {
    this.src = src;
    audioSources.push(src);
  }
  play = mockAudioPlay;
  pause = mockAudioPause;
}

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () =>
    ({
      status: mockStatus,
      sessionSummary: mockSessionSummary,
      dismissSessionSummary: mockDismiss,
    }) as Partial<MemorizationContextValue> as MemorizationContextValue,
}));

vi.mock("@/app/hooks/use-close-on-back-gesture", () => ({
  useCloseOnBackGesture: vi.fn(),
}));

vi.mock("@/app/hooks/use-verse-pages", () => ({
  useVersePages: () => ({ data: { "1:1": 1 } }),
}));

vi.mock("@/app/contexts/ReaderNavigationContext", () => ({
  useReaderNavigation: () => ({ jumpTo: mockJumpTo }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (key: string, fallback?: string) => fallback ?? key,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));

vi.mock("lucide-react", () => ({
  Volume2: (props: any) => <span data-icon="volume" {...props} />,
  CheckCircle2: (props: any) => <span data-icon="check" {...props} />,
}));

import { MemorizationSessionSummarySheet } from "./MemorizationSessionSummarySheet";

function summaryFixture(): SessionSummaryData {
  return {
    recitedWordCount: 25,
    memorizationMistakes: [
      {
        id: "m1",
        errorClass: "wrong_word",
        location: "1:1:2",
        ref: { surah: 1, ayah: 1, word: 2 },
        expected: "ٱللَّهِ",
        confidence: 0.9,
        severity: "major",
      },
    ],
    tajweedMistakes: [
      {
        id: "t1",
        errorClass: "tajweed_ikhfa",
        location: "1:1:1",
        ref: { surah: 1, ayah: 1, word: 1 },
        expected: "بِسْمِ",
        confidence: 0.8,
        severity: "tajweed",
      },
    ],
    totalMistakes: 2,
    engine: "tajweedformer",
    endedAt: 1,
  };
}

function render(): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<MemorizationSessionSummarySheet />);
  });
  return renderer;
}

function byTestId(renderer: ReactTestRenderer, id: string): ReactTestInstance {
  return renderer.root.find(
    (node) => node.props["data-testid"] === id,
  );
}

function countByTestId(renderer: ReactTestRenderer, id: string): number {
  return renderer.root.findAll((node) => node.props["data-testid"] === id).length;
}

describe("MemorizationSessionSummarySheet", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    audioSources.length = 0;
    mockSessionSummary = summaryFixture();
    mockStatus = "idle";
    vi.stubGlobal("Audio", FakeAudio);
  });

  it("renders KPI counts, ordered mistakes, filters, audio playback, jump, and disclaimer", () => {
    const renderer = render();
    expect(byTestId(renderer, "memorization-summary-words").props.children).toBe("25");
    expect(byTestId(renderer, "memorization-summary-filter-recall").props.children[1].props.children).toBe("1");
    expect(byTestId(renderer, "memorization-summary-filter-tajweed").props.children[1].props.children).toBe("1");
    expect(countByTestId(renderer, "memorization-summary-mistake-0")).toBe(1);
    expect(countByTestId(renderer, "memorization-summary-mistake-1")).toBe(1);
    // Recall appears before tajweed; words within each category follow reading order.
    const firstMistake = byTestId(renderer, "memorization-summary-mistake-0");
    expect(
      firstMistake.findAll((node) => node.props.children === "ٱللَّهِ").length,
    ).toBeGreaterThan(0);

    act(() => {
      byTestId(renderer, "memorization-summary-listen-0").props.onClick();
    });
    expect(mockAudioPlay).toHaveBeenCalledTimes(1);
    expect(audioSources[0]).toContain("wbw/001_001_002.mp3");

    act(() => {
      byTestId(renderer, "memorization-summary-word-0").props.onClick();
    });
    expect(mockJumpTo).toHaveBeenCalledWith(1);
    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(countByTestId(renderer, "memorization-summary-jump-0")).toBe(0);

    act(() => {
      byTestId(renderer, "memorization-summary-filter-tajweed").props.onClick();
    });
    expect(countByTestId(renderer, "memorization-summary-mistake-0")).toBe(1);
    expect(countByTestId(renderer, "memorization-summary-mistake-1")).toBe(0);

    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Automated feedback may make mistakes");
  });

  it("separates pronunciation from recall and tajweed", () => {
    const original = summaryFixture();
    mockSessionSummary = { ...original, memorizationMistakes: [
      ...original.memorizationMistakes,
      { ...original.memorizationMistakes[0], id: "v1", errorClass: "short_vowel", location: "1:1:3", ref: { surah: 1, ayah: 1, word: 3 } },
    ] };
    const renderer = render();
    expect(byTestId(renderer, "memorization-summary-filter-pronunciation").props.children[1].props.children).toBe("1");
    act(() => { byTestId(renderer, "memorization-summary-filter-pronunciation").props.onClick(); });
    expect(countByTestId(renderer, "memorization-summary-mistake-0")).toBe(1);
    expect(countByTestId(renderer, "memorization-summary-mistake-1")).toBe(0);
    expect(JSON.stringify(renderer.toJSON())).toContain("Short vowel");
  });

  it("shows the empty state when no mistakes were detected", () => {
    mockSessionSummary = {
      ...summaryFixture(),
      memorizationMistakes: [],
      tajweedMistakes: [],
      totalMistakes: 0,
    };
    const renderer = render();
    expect(countByTestId(renderer, "memorization-summary-empty")).toBe(1);
    expect(countByTestId(renderer, "memorization-summary-filter-tajweed")).toBe(0);
  });

  it("rejects raw phonetic tokens like ءiنa and shows live title while listening", () => {
    mockStatus = "listening";
    mockSessionSummary = {
      ...summaryFixture(),
      memorizationMistakes: [
        {
          id: "m-phonetic",
          errorClass: "omitted_word",
          location: "33:57:1",
          ref: { surah: 33, ayah: 57, word: 1 },
          expected: "ءiنa",
          confidence: 0.9,
          severity: "major",
        },
      ],
      tajweedMistakes: [],
      totalMistakes: 1,
    };
    const renderer = render();
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Session mistakes");
    expect(text).not.toContain("ءiنa");
  });

  it("classifies judge cons_sub findings with wrong_word errorClass under pronunciation rather than recall", () => {
    const original = summaryFixture();
    mockSessionSummary = {
      ...original,
      memorizationMistakes: [
        {
          id: "tajweed:s:3:42:1:site-cons_sub",
          errorClass: "wrong_word",
          location: "3:42:1",
          ref: { surah: 3, ayah: 42, word: 1 },
          expected: "وَإِذۡ",
          confidence: 0.85,
          severity: "major",
          detail: {
            ruleKey: "cons_sub",
            severity: "major",
            expectedUnit: "و",
            heardUnit: "ر",
          },
        },
      ],
      tajweedMistakes: [],
      totalMistakes: 1,
    };
    const renderer = render();
    expect(
      byTestId(renderer, "memorization-summary-filter-pronunciation").props
        .children[1].props.children,
    ).toBe("1");
    expect(
      byTestId(renderer, "memorization-summary-filter-recall").props
        .children[1].props.children,
    ).toBe("0");
  });

  it("renders a Corrected badge for self-corrected mistakes while keeping them in their category", () => {
    const original = summaryFixture();
    mockSessionSummary = {
      ...original,
      memorizationMistakes: [
        {
          ...original.memorizationMistakes[0],
          resolved: true,
          resolvedReason: "self-corrected",
        },
      ],
      tajweedMistakes: [],
      totalMistakes: 1,
    };
    const renderer = render();
    expect(
      byTestId(renderer, "memorization-summary-filter-recall").props.children[1]
        .props.children,
    ).toBe("1");
    const badge = byTestId(renderer, "memorization-summary-corrected-0");
    expect(badge.findAll((n) => n.props.children === "Corrected").length).toBe(1);
  });

  it("jumps to mistake.pageNumber for split verses and dispatches post-session word feedback", () => {
    const dispatched: CustomEvent[] = [];
    const origWindow = (globalThis as any).window;
    const origDocument = (globalThis as any).document;
    (globalThis as any).window = {
      dispatchEvent: (e: CustomEvent) => {
        dispatched.push(e);
        return true;
      },
    };
    (globalThis as any).document = {
      querySelector: () => null,
    };
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;

    try {
      const original = summaryFixture();
      mockSessionSummary = {
        ...original,
        memorizationMistakes: [
          {
            ...original.memorizationMistakes[0],
            pageNumber: 50,
          },
        ],
        tajweedMistakes: [],
        totalMistakes: 1,
      };
      const renderer = render();
      act(() => {
        byTestId(renderer, "memorization-summary-word-0").props.onClick();
      });
      expect(mockJumpTo).toHaveBeenCalledWith(50);
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0].detail.mistake.pageNumber).toBe(50);
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).document = origDocument;
      globalThis.requestAnimationFrame = origRaf;
    }
  });
});
