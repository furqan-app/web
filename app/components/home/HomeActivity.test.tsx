import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ streak: 2, owner: "3", rows: [] as Array<{ completed: boolean }>, userId: 3, status: "authenticated" as "authenticated" | "unauthenticated" | "loading" }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, string | number>) => `${key}:${values?.done ?? ""}:${values?.total ?? ""}`,
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: state.status, data: state.status === "authenticated" ? { user: { id: state.userId } } : null }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: state.rows.length ? [{ assignments: state.rows }] : [] }) }));
vi.mock("@/i18n/routing", () => ({ Link: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/app/lib/visits/store", () => ({ subscribeVisits: () => () => {}, visitSnapshot: () => `${state.owner}:${state.streak}`, serverVisitSnapshot: () => "guest:0" }));
import { HomeActivity } from "./HomeActivity";

beforeEach(() => { state.streak = 2; state.owner = "3"; state.userId = 3; state.status = "authenticated"; state.rows = []; vi.stubGlobal("navigator", { onLine: true }); });
const reading = () => <HomeActivity heading={<h1>Reading</h1>}><div>Resume reading</div></HomeActivity>;
function render() { let tree!: ReactTestRenderer; act(() => { tree = create(reading()); }); return tree; }
describe("home activity", () => {
  it("shows the visit streak and hides awrad with no assignments", () => {
    const tree = render();
    expect(tree.root.findAllByType("a")).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain("visitStreak");
    expect(tree.root.findByProps({ "data-active": true }).props.className).toContain("text-destructive");
  });
  it("keeps the flame neutral for a one-day streak", () => {
    state.streak = 1;
    const tree = render();
    expect(tree.root.findByProps({ "data-active": false }).props.className).not.toContain("text-destructive");
  });
  it("does not show the previous account's streak after the session changes", () => {
    state.userId = 4;
    const tree = render();
    expect(JSON.stringify(tree.toJSON())).not.toContain("visitStreak");
    expect(JSON.stringify(tree.toJSON())).toContain("Resume reading");
    act(() => { state.owner = "4"; tree.update(reading()); });
    expect(JSON.stringify(tree.toJSON())).toContain("visitStreak");
  });
  it("shows daily completion only when there are assignments", () => {
    state.rows = [{ completed: true }, { completed: false }, { completed: false }];
    const tree = render();
    expect(tree.root.findByType("a").props.href).toBe("/plans");
    expect(tree.root.findByType("progress").props).toMatchObject({ value: 1, max: 3 });
    expect(JSON.stringify(tree.toJSON())).toContain("dailyProgress:1:3");
    act(() => { state.rows = [{ completed: true }]; tree.update(reading()); });
    expect(JSON.stringify(tree.toJSON())).toContain("dailyComplete");
  });
  it("hides a previous account's streak when online and unauthenticated, but keeps provisional streak offline", () => {
    state.status = "unauthenticated";
    state.owner = "3";
    const tree = render();
    expect(JSON.stringify(tree.toJSON())).not.toContain("visitStreak");
    vi.stubGlobal("navigator", { onLine: false });
    act(() => { tree.update(reading()); });
    expect(JSON.stringify(tree.toJSON())).toContain("visitStreak");
  });
});
