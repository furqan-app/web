import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import { MushafLayoutRow } from "./MushafLayoutRow";

const mockSetMushafId = vi.fn();
const mockStart = vi.fn();
let mockIsStandalone = false;

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@contexts/QuranMushafContext", () => ({
  useQuranMushaf: () => ({
    mushafId: 2,
    setMushafId: mockSetMushafId,
  }),
}));

vi.mock("@hooks/use-pwa-precache", () => ({
  usePwaPrecache: () => ({
    isStandalone: mockIsStandalone,
    state: "idle",
    cached: 0,
    total: 604,
    failed: 0,
    start: mockStart,
  }),
}));

describe("MushafLayoutRow", () => {
  beforeEach(() => {
    mockSetMushafId.mockReset();
    mockStart.mockReset();
    mockIsStandalone = false;
  });

  it("renders a full-row radio button covering the row and radio indicator", () => {
    const onSelect = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<MushafLayoutRow mushafId={19} onSelect={onSelect} />);
    });

    const radioBtn = renderer.root.find((n) => n.type === "button" && n.props.role === "radio");
    expect(radioBtn.props["aria-checked"]).toBe(false);
    expect(radioBtn.props.className).toContain("inset-0");

    act(() => {
      radioBtn.props.onClick();
    });

    expect(mockSetMushafId).toHaveBeenCalledWith(19);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("keeps the offline download button interactive separately and stops propagation", () => {
    mockIsStandalone = true;
    const onSelect = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<MushafLayoutRow mushafId={19} onSelect={onSelect} />);
    });

    const downloadBtn = renderer.root.find(
      (n) => n.type === "button" && n.props["aria-label"] === "Download",
    );
    const stopPropagation = vi.fn();
    act(() => {
      downloadBtn.props.onClick({ stopPropagation });
    });

    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockSetMushafId).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
