import React from "react";
import { describe, expect, it, vi } from "vitest";
import { create, act } from "react-test-renderer";
import { ReciterCombobox } from "@/app/components/recitation/ReciterCombobox";
import { Reciter } from "@/app/types/recitation";

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback: string) => fallback,
}));

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="popover">{children}</div>
  ),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="popover-trigger">{children}</div>
  ),
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="popover-content">{children}</div>
  ),
}));

const SAMPLE_RECITERS: Reciter[] = [
  {
    id: 7,
    name: "Mishari Rashid al-`Afasy",
    translatedName: "مشاري راشد العفاسي",
    style: "Murattal",
    munfasilRule: "madd",
    avatar: "/images/reciters/afasy.webp",
  },
  {
    id: 3,
    name: "Abdur-Rahman as-Sudais",
    translatedName: "عبد الرحمن السديس",
    style: "Murattal",
    munfasilRule: "qasr",
    avatar: "/images/reciters/sudais.webp",
  },
  {
    id: 1004,
    name: "Hatem Fareed Alwaer",
    translatedName: "حاتم فريد الواعر",
    style: "Murattal",
    munfasilRule: "qasr",
    avatar: null,
  },
];

describe("ReciterCombobox", () => {
  it("groups reciters into Madd al-Munfasil and Qasr al-Munfasil sections and invokes onChange", () => {
    const onChange = vi.fn();
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <ReciterCombobox
          reciters={SAMPLE_RECITERS}
          value={7}
          onChange={onChange}
          portalContainer={null}
          trigger={({ selected, open }) => (
            <button type="button" aria-expanded={open}>
              {selected?.translatedName ?? "Select"}
            </button>
          )}
        />,
      );
    });

    const groups = tree.root.findAll(
      (node) => node.type === "div" && node.props.role === "group",
    );
    expect(groups.length).toBe(2);

    const maddButtons = groups[0].findAllByType("button");
    const qasrButtons = groups[1].findAllByType("button");
    expect(maddButtons.length).toBe(1);
    expect(qasrButtons.length).toBe(2);

    act(() => {
      qasrButtons[1].props.onClick();
    });
    expect(onChange).toHaveBeenCalledWith(1004);
  });

  it("renders portrait img when avatar is provided and falls back to icon on image error", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <ReciterCombobox
          reciters={SAMPLE_RECITERS}
          value={7}
          onChange={vi.fn()}
          portalContainer={null}
          trigger={({ selected }) => (
            <button type="button">{selected?.translatedName}</button>
          )}
        />,
      );
    });

    const imgsBefore = tree.root.findAllByType("img");
    expect(imgsBefore.length).toBe(2);

    act(() => {
      imgsBefore[0].props.onError();
    });

    const imgsAfter = tree.root.findAllByType("img");
    expect(imgsAfter.length).toBe(1);
  });
});
