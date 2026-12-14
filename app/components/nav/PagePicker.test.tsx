import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import PagePicker from "./PagePicker";

const mockSetOpen = vi.fn();
const mockJumpTo = vi.fn();
let currentJumpTo: ((page: number) => void) | null = mockJumpTo;

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => "ar",
}));

vi.mock("@/app/contexts/SidebarContext", () => ({
  useSidebar: () => ({ setOpen: mockSetOpen }),
}));

vi.mock("@/app/contexts/ReaderNavigationContext", () => ({
  useReaderNavigation: () => ({ jumpTo: currentJumpTo }),
}));

describe("PagePicker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentJumpTo = mockJumpTo;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  it("renders all 604 pages and marks current page with aria-current", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={42} />);
    });

    const pageButtons = renderer!.root.findAll(
      (node) => node.type === "button" && node.props["data-page-number"] !== undefined,
    );
    expect(pageButtons).toHaveLength(604);

    const currentBtn = renderer!.root.findByProps({ "data-page-number": 42 });
    expect(currentBtn.props["aria-current"]).toBe("page");
  });

  it("navigates and closes sheet when tapping a page chip directly", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={1} />);
    });

    const chip250 = renderer!.root.findByProps({ "data-page-number": 250 });
    await act(async () => {
      chip250.props.onClick();
    });

    expect(mockJumpTo).toHaveBeenCalledWith(250);
    expect(mockSetOpen).toHaveBeenCalledWith(false);
  });

  it("filters page chips live (including Eastern Arabic and leading zeros) and jumps via Go button or Enter", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={1} />);
    });

    const input = renderer!.root.findByType("input");
    await act(async () => {
      input.props.onChange({ target: { value: "٠٦٠" } });
    });

    const filteredButtons = renderer!.root.findAll(
      (node) => node.type === "button" && node.props["data-page-number"] !== undefined,
    );
    expect(filteredButtons.map((b) => b.props["data-page-number"])).toEqual([
      60, 600, 601, 602, 603, 604,
    ]);

    const goButton = renderer!.root.findByProps({ "aria-label": "goAction" });
    expect(goButton.props.disabled).toBe(false);

    await act(async () => {
      goButton.props.onClick();
    });

    expect(mockJumpTo).toHaveBeenCalledWith(60);
    expect(mockSetOpen).toHaveBeenCalledWith(false);

    vi.clearAllMocks();
    await act(async () => {
      input.props.onChange({ target: { value: "604" } });
    });
    await act(async () => {
      renderer!.root.findByType("input").props.onKeyDown({
        key: "Enter",
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });
    });

    expect(mockJumpTo).toHaveBeenCalledWith(604);
    expect(mockSetOpen).toHaveBeenCalledWith(false);
  });

  it("shows formatted max hint and disables Go button for out-of-range or invalid input", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={1} />);
    });

    const input = renderer!.root.findByType("input");
    for (const invalid of ["0", "605", "700"]) {
      await act(async () => {
        input.props.onChange({ target: { value: invalid } });
      });

      const goButton = renderer!.root.findByProps({ "aria-label": "goAction" });
      expect(goButton.props.disabled).toBe(true);

      const status = renderer!.root.findByProps({ role: "status" });
      expect(status.children.join("")).toContain("٦٠٤");
    }

    await act(async () => {
      renderer!.root.findByType("input").props.onKeyDown({
        key: "Enter",
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });
    });
    expect(mockJumpTo).not.toHaveBeenCalled();
  });

  it("clears non-empty input on Escape and lets empty Escape bubble", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={1} />);
    });

    const emptyPrevent = vi.fn();
    const emptyStop = vi.fn();
    await act(async () => {
      renderer!.root.findByType("input").props.onKeyDown({
        key: "Escape",
        preventDefault: emptyPrevent,
        stopPropagation: emptyStop,
      });
    });
    expect(emptyPrevent).not.toHaveBeenCalled();
    expect(emptyStop).not.toHaveBeenCalled();

    await act(async () => {
      renderer!.root.findByType("input").props.onChange({ target: { value: "25" } });
    });

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    await act(async () => {
      renderer!.root.findByType("input").props.onKeyDown({
        key: "Escape",
        preventDefault,
        stopPropagation,
      });
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(renderer!.root.findByType("input").props.value).toBe("");
    expect(mockSetOpen).not.toHaveBeenCalled();
  });

  it("disables chips and Go button when ReaderNavigationContext.jumpTo is unavailable", async () => {
    currentJumpTo = null;
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<PagePicker currentPage={1} />);
    });

    await act(async () => {
      renderer!.root.findByType("input").props.onChange({ target: { value: "10" } });
    });

    expect(renderer!.root.findByProps({ "aria-label": "goAction" }).props.disabled).toBe(true);
    expect(renderer!.root.findByProps({ "data-page-number": 10 }).props.disabled).toBe(true);
  });
});
