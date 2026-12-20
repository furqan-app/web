/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WordWithVerse } from "@/app/types/prisma";
import {
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HIDE_ACTIVE,
  MEMORIZATION_HIDE_ATTR,
  MEMORIZATION_MODE_ACTIVE,
  MEMORIZATION_MODE_ATTR,
  MEMORIZATION_REVEALED_CLASS,
  MEMORIZATION_TAJWEED_ERROR_CLASS,
} from "@/app/constants/recitation";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

import { QuranWord } from "./QuranWord";

const word = {
  location: "2:4:3",
  glyph: "\uFB51",
  qpc_uthmani_hafs: "أَنْعَمْتَ",
  verse_key: "2:4",
  char_type_name: "word",
  surah: 2,
  ayah: 4,
  word: 3,
} as unknown as WordWithVerse;

function makeEvent(options: {
  classes: string[];
  inMemorization: boolean;
  hiddenMask?: boolean;
}) {
  const classSet = new Set(options.classes);
  const currentTarget = {
    classList: { contains: (token: string) => classSet.has(token) },
    closest: (selector: string) => {
      if (
        selector.includes(MEMORIZATION_MODE_ATTR) &&
        selector.includes(MEMORIZATION_HIDE_ATTR) &&
        selector.includes(MEMORIZATION_HIDE_ACTIVE)
      ) {
        return options.hiddenMask ? {} : null;
      }
      if (
        selector.includes(MEMORIZATION_MODE_ATTR) &&
        selector.includes(MEMORIZATION_MODE_ACTIVE)
      ) {
        return options.inMemorization ? {} : null;
      }
      return null;
    },
  };
  return {
    currentTarget,
    stopPropagation: vi.fn(),
  } as any;
}

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
}

describe("QuranWord memorization feedback dispatch", () => {
  const dispatched: Event[] = [];
  const listener = (event: Event) => dispatched.push(event);

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    dispatched.length = 0;
    vi.stubGlobal("window", {
      dispatchEvent: (event: Event) => {
        listener(event);
        return true;
      },
    });
  });

  it("dispatches word feedback and suppresses onWordClicked for flag-word taps in active memorization", () => {
    const onWordClicked = vi.fn();
    const renderer = render(<QuranWord word={word} onWordClicked={onWordClicked} />);
    const onClick = renderer.root.findByType("div").props.onClick;

    for (const cls of [MEMORIZATION_ERROR_CLASS, MEMORIZATION_TAJWEED_ERROR_CLASS]) {
      const event = makeEvent({
        classes: [cls, MEMORIZATION_REVEALED_CLASS],
        inMemorization: true,
      });
      act(() => {
        onClick(event);
      });
      expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    }
    expect(onWordClicked).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(2);
    for (const event of dispatched) {
      expect((event as CustomEvent).type).toBe("fq:memorization-word-feedback");
      expect((event as CustomEvent).detail).toEqual({
        location: "2:4:3",
        text: "أَنْعَمْتَ",
      });
    }

    act(() => {
      renderer.unmount();
    });
  });

  it("keeps ordinary taps on unflagged words on the existing marked-word and overlay paths", () => {
    const onWordClicked = vi.fn();
    const renderer = render(<QuranWord word={word} onWordClicked={onWordClicked} />);
    const onClick = renderer.root.findByType("div").props.onClick;

    const ordinary = makeEvent({
      classes: [MEMORIZATION_REVEALED_CLASS],
      inMemorization: true,
    });
    act(() => {
      onClick(ordinary);
    });
    expect(dispatched).toHaveLength(0);
    expect(onWordClicked).toHaveBeenCalledTimes(1);
    expect(onWordClicked).toHaveBeenLastCalledWith(ordinary, word);

    const outside = makeEvent({
      classes: [MEMORIZATION_ERROR_CLASS, MEMORIZATION_REVEALED_CLASS],
      inMemorization: false,
    });
    act(() => {
      onClick(outside);
    });
    expect(dispatched).toHaveLength(0);
    expect(onWordClicked).toHaveBeenCalledTimes(2);

    renderer.unmount();

    const overlayClicked = vi.fn();
    const overlayRenderer = render(
      <QuranWord word={word} onWordClicked={overlayClicked} isOverlayMode />,
    );
    const overlayOnClick = overlayRenderer.root.findByType("div").props.onClick;
    const overlayOrdinary = makeEvent({
      classes: [MEMORIZATION_REVEALED_CLASS],
      inMemorization: true,
    });
    act(() => {
      overlayOnClick(overlayOrdinary);
    });
    expect(overlayClicked).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(0);

    const overlayFlagged = makeEvent({
      classes: [MEMORIZATION_TAJWEED_ERROR_CLASS],
      inMemorization: true,
    });
    act(() => {
      overlayOnClick(overlayFlagged);
    });
    expect(overlayFlagged.stopPropagation).toHaveBeenCalledTimes(1);
    expect(dispatched).toHaveLength(1);
    expect(overlayClicked).not.toHaveBeenCalled();

    overlayRenderer.unmount();
  });

  it("ignores taps on masked unrevealed words", () => {
    const onWordClicked = vi.fn();
    const renderer = render(<QuranWord word={word} onWordClicked={onWordClicked} />);
    const div = renderer.root.findByType("div");
    expect(div.props["data-fq-word-page"]).toBe(word.page_number || undefined);
    const onClick = div.props.onClick;
    const hidden = makeEvent({
      classes: [],
      inMemorization: true,
      hiddenMask: true,
    });
    act(() => {
      onClick(hidden);
    });
    expect(onWordClicked).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(0);
    renderer.unmount();
  });
});
