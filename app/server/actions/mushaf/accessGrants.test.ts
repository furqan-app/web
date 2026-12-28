import { describe, it, expect, vi, afterEach } from "vitest";
import {
  handleGrantApiError,
  setPermissionDeniedHandler,
} from "./accessGrants";

describe("handleGrantApiError", () => {
  afterEach(() => {
    setPermissionDeniedHandler(null);
    vi.unstubAllGlobals();
  });

  it("invokes permissionDeniedHandler on permission_denied without redirecting", () => {
    const onDenied = vi.fn();
    const replace = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/ar/mushaf/g1/plans", replace },
    });
    setPermissionDeniedHandler(onDenied);

    const result = handleGrantApiError({ code: 403, error: "permission_denied" });

    expect(result).toBe("permission_denied");
    expect(onDenied).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("redirects on grant_revoked and does not invoke permissionDeniedHandler", () => {
    const onDenied = vi.fn();
    const replace = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/en/mushaf/g1/pages/2", replace },
    });
    setPermissionDeniedHandler(onDenied);

    const result = handleGrantApiError({ code: 403, error: "grant_revoked" });

    expect(result).toBe("revoked");
    expect(replace).toHaveBeenCalledWith("/en/mushaf?removed=1");
    expect(onDenied).not.toHaveBeenCalled();
  });

  it("returns null for non-grant errors", () => {
    const onDenied = vi.fn();
    setPermissionDeniedHandler(onDenied);

    expect(handleGrantApiError({ code: 422, error: "invalid" })).toBeNull();
    expect(handleGrantApiError({ code: 500 })).toBeNull();
    expect(onDenied).not.toHaveBeenCalled();
  });
});
