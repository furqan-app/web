/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";
import type { ActiveMistake } from "@/app/lib/recitation-tracker";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockAudioPlay = vi.fn(async () => undefined);
const mockAudioPause = vi.fn();
const audioSources: string[] = [];
let mockLatestMistake: ActiveMistake | null = null;
const eventTarget = new EventTarget();
const fakeWindow = {
  addEventListener: eventTarget.addEventListener.bind(eventTarget),
  removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
};
let mockSummary: MemorizationContextValue["sessionSummary"] = null;

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () =>
    ({
      latestMistake: mockLatestMistake,
      sessionSummary: mockSummary,
    }) as Partial<MemorizationContextValue> as MemorizationContextValue,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/app/constants/word-audio", () => ({
  getWordAudioUrl: (path: string) => `https://audio.test/${path}`,
}));

vi.mock("lucide-react", () => ({
  Volume2: (props: any) => <span data-icon="volume" {...props} />,
  X: (props: any) => <span data-icon="x" {...props} />,
}));

const audioInstances: FakeAudio[] = [];

class FakeAudio {
  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(src: string) {
    this.src = src;
    audioSources.push(src);
    audioInstances.push(this);
  }
  play = mockAudioPlay;
  pause = mockAudioPause;
}

import {
  MEMORIZATION_WORD_FEEDBACK_EVENT,
  MemorizationWordFeedbackPopover,
} from "./MemorizationWordFeedbackPopover";

function render(): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<MemorizationWordFeedbackPopover />);
  });
  return renderer;
}

function dispatchFeedback(
  location: string,
  text?: string,
  mistake?: ActiveMistake,
): void {
  const event = new Event(MEMORIZATION_WORD_FEEDBACK_EVENT);
  Object.defineProperty(event, "detail", { value: { location, text, mistake } });
  act(() => {
    eventTarget.dispatchEvent(event);
  });
}

function dispatchEscape(): void {
  const event = new Event("keydown");
  Object.defineProperty(event, "key", { value: "Escape" });
  act(() => {
    eventTarget.dispatchEvent(event);
  });
}

function byTestId(renderer: ReactTestRenderer, id: string): ReactTestInstance {
  return renderer.root.find((node) => node.props["data-testid"] === id);
}

describe("MemorizationWordFeedbackPopover", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    audioSources.length = 0;
    mockLatestMistake = null;
    mockSummary = null;
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("window", fakeWindow);
  });

  it("opens on the QuranWord feedback event, plays the word audio, closes, and handles Escape", () => {
    mockLatestMistake = {
      id: "t1",
      errorClass: "tajweed_ikhfa",
      location: "2:4:3",
      ref: { surah: 2, ayah: 4, word: 3 },
      expected: "أَنْعَمْتَ",
      confidence: 0.8,
      severity: "tajweed",
      detail: { ruleKey: "ikhfa" },
    };
    const renderer = render();
    dispatchFeedback("2:4:3", "أَنْعَمْتَ");
    const dialog = byTestId(renderer, "memorization-word-feedback-popover");
    expect(dialog).toBeDefined();
    expect(JSON.stringify(renderer.toJSON())).toContain("أَنْعَمْتَ");
    expect(JSON.stringify(renderer.toJSON())).toContain("Ikhfa");

    act(() => {
      byTestId(renderer, "memorization-word-feedback-listen").props.onClick();
    });
    expect(mockAudioPlay).toHaveBeenCalledTimes(1);
    expect(audioSources).toEqual(["https://audio.test/wbw/002_004_003.mp3"]);

    act(() => {
      byTestId(renderer, "memorization-word-feedback-listen").props.onClick();
    });
    expect(mockAudioPause).toHaveBeenCalledTimes(1);

    dispatchEscape();
    expect(renderer.toJSON()).toBeNull();

    dispatchFeedback("2:4:3", "أَنْعَمْتَ");
    act(() => {
      byTestId(renderer, "memorization-word-feedback-close").props.onClick();
    });
    expect(renderer.toJSON()).toBeNull();
    expect(mockAudioPause).toHaveBeenCalled();
  });

  it("resolves words from the ended session summary and ignores unmatched locations", () => {
    mockSummary = {
      recitedWordCount: 4,
      memorizationMistakes: [],
      tajweedMistakes: [
        {
          id: "t-old",
          errorClass: "tajweed_qalqalah",
          location: "1:1:4",
          ref: { surah: 1, ayah: 1, word: 4 },
          expected: "قَوَارِيرَا",
          confidence: 0.9,
          severity: "tajweed",
        },
      ],
      totalMistakes: 1,
      engine: "tajweedformer",
      endedAt: 1,
    };
    const renderer = render();
    dispatchFeedback("1:1:4");
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("قَوَارِيرَا");
    expect(text).toContain("Qalqalah");

    dispatchFeedback("99:99:99", "×");
    expect(renderer.toJSON()).toBeNull();
  });

  it("stops audio on Escape, ignores superseded clip onended, and accepts detail.mistake", () => {
    audioInstances.length = 0;
    mockAudioPause.mockClear();
    mockSummary = null;
    mockLatestMistake = null;
    const inlineMistake: ActiveMistake = {
      id: "m-inline",
      errorClass: "short_vowel",
      location: "2:2:1",
      ref: { surah: 2, ayah: 2, word: 1 },
      expected: "ذَٰلِكَ",
      confidence: 0.9,
      severity: "major",
    };
    const renderer = render();
    dispatchFeedback("2:2:1", "ذَٰلِكَ", inlineMistake);
    expect(byTestId(renderer, "memorization-word-feedback-popover")).toBeDefined();

    // Play clip 1, then immediately start clip 2; clip 1 ending must not clear Playing...
    act(() => {
      byTestId(renderer, "memorization-word-feedback-listen").props.onClick();
    });
    const firstClip = audioInstances[0];
    act(() => {
      byTestId(renderer, "memorization-word-feedback-listen").props.onClick();
    });
    expect(audioInstances[1]).toBeDefined();
    act(() => {
      firstClip.onended?.();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain("Playing...");

    const pausesBeforeEsc = mockAudioPause.mock.calls.length;
    dispatchEscape();
    expect(renderer.toJSON()).toBeNull();
    expect(mockAudioPause.mock.calls.length).toBeGreaterThan(pausesBeforeEsc);
  });
});
