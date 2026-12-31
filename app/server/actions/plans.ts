// NOTE: like the other files in app/server/actions/, these run in the
// BROWSER (no "use server" directive; relative fetch paths; called from
// React Query hooks in client components).

import type { UserPlanListItem } from "@/app/api/plans/route";
import type { TodayPlanAssignments } from "@/app/api/plans/today/route";
import type { PlanProgressHistoryEntry } from "@/app/api/plans/[planId]/progress/route";
import type { StreakResult } from "@/app/lib/plans/streak";
import type { AwradDashboardData } from "@/app/lib/plans/dashboard";
import type { UserPlanParams, UserPlanStatus } from "@/app/constants/plans";
import type {
  CreateCustomPlanBody,
  PatchCustomPlanBody,
} from "@/app/lib/plans/validate-custom-definition";
import { handleGrantApiError } from "@/app/server/actions/mushaf/accessGrants";

export type {
  UserPlanListItem,
  TodayPlanAssignments,
  PlanProgressHistoryEntry,
  StreakResult,
  AwradDashboardData,
};

const JSON_HEADERS = { "Content-Type": "application/json" };

const plansBaseUrl = (grantId?: string) =>
  grantId ? `/api/mushaf/${grantId}/plans` : "/api/plans";

const checkGrantError = (json: unknown, grantId?: string) => {
  if (grantId && json && typeof json === "object") {
    handleGrantApiError(json as { code?: number; error?: unknown });
  }
};

export const getMyPlans = async (grantId?: string): Promise<UserPlanListItem[]> => {
  try {
    const json = await fetch(plansBaseUrl(grantId), {
      headers: JSON_HEADERS,
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success && data ? data : [];
  } catch (e) {
    console.error(e);
    return [];
  }
};

export const enrollInPlan = async ({
  templateKey,
  params,
  startDate,
  targetJuzStart,
  targetJuzEnd,
  name,
  grantId,
}: {
  templateKey: string;
  params?: UserPlanParams;
  startDate?: string;
  /** Husun's hifz target range — resolved to pages server-side (D3). */
  targetJuzStart?: number;
  targetJuzEnd?: number;
  name?: string;
  grantId?: string;
}): Promise<UserPlanListItem | null> => {
  try {
    const json = await fetch(plansBaseUrl(grantId), {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        template_key: templateKey,
        params,
        name,
        start_date: startDate,
        target_juz_start: targetJuzStart,
        target_juz_end: targetJuzEnd,
      }),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success ? data : null;
  } catch (e) {
    console.error(e);
    return null;
  }
};

export const updatePlanStatus = async ({
  planId,
  status,
  grantId,
}: {
  planId: number;
  status: UserPlanStatus;
  grantId?: string;
}): Promise<boolean> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ status }),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    return Boolean(json.success);
  } catch (e) {
    console.error(e);
    return false;
  }
};

/**
 * Edit an active plan's params (quantities / husun's target juz range) — a
 * full replace, not a merge (the caller always sends the complete shape).
 * Never retro-applies to past PlanProgressEntry rows.
 */
export const updatePlanParams = async ({
  planId,
  params,
  targetJuzStart,
  targetJuzEnd,
  name,
  grantId,
}: {
  planId: number;
  params: UserPlanParams;
  targetJuzStart?: number;
  targetJuzEnd?: number;
  name?: string;
  grantId?: string;
}): Promise<boolean> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        params,
        name,
        target_juz_start: targetJuzStart,
        target_juz_end: targetJuzEnd,
      }),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    return Boolean(json.success);
  } catch (e) {
    console.error(e);
    return false;
  }
};

export type EnrollCustomPlanResult = {
  plan: UserPlanListItem | null;
  /** Server's `message` on failure (e.g. a 422 range error); null when the body carries none. */
  errorMessage: string | null;
};

export type UpdateCustomPlanResult = {
  success: boolean;
  /** Server's `message` on failure (e.g. a 422 range error); null when the body carries none. */
  errorMessage: string | null;
};

const readErrorMessage = (body: unknown): string | null => {
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.length > 0 ? message : null;
};

export const enrollCustomPlan = async (
  body: CreateCustomPlanBody,
  grantId?: string
): Promise<EnrollCustomPlanResult> => {
  try {
    const json = await fetch(plansBaseUrl(grantId), {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success
      ? { plan: data, errorMessage: null }
      : { plan: null, errorMessage: readErrorMessage(json) };
  } catch (e) {
    console.error(e);
    return { plan: null, errorMessage: null };
  }
};

export const updateCustomPlan = async (
  { planId, ...body }: { planId: number } & PatchCustomPlanBody,
  grantId?: string
): Promise<UpdateCustomPlanResult> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    const ok = Boolean(json.success);
    return {
      success: ok,
      errorMessage: ok ? null : readErrorMessage(json),
    };
  } catch (e) {
    console.error(e);
    return { success: false, errorMessage: null };
  }
};

/** Local-midnight day boundary (ADR 0030): the browser's own date. */
export const getLocalDateString = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

export const getTodayAssignments = async (
  date: string,
  grantId?: string
): Promise<TodayPlanAssignments[]> => {
  try {
    const json = await fetch(
      `${plansBaseUrl(grantId)}/today?date=${encodeURIComponent(date)}`,
      { headers: JSON_HEADERS }
    ).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success && data ? data : [];
  } catch (e) {
    console.error(e);
    return [];
  }
};

export const getPlanHistory = async (
  planId: number,
  grantId?: string
): Promise<PlanProgressHistoryEntry[]> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}/progress`, {
      headers: JSON_HEADERS,
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success && data ? data : [];
  } catch (e) {
    console.error(e);
    return [];
  }
};

export const getPlanStreak = async (
  date: string,
  grantId?: string
): Promise<StreakResult> => {
  try {
    const url = grantId
      ? `/api/mushaf/${grantId}/streak?date=${encodeURIComponent(date)}`
      : `/api/plans/streak?date=${encodeURIComponent(date)}`;
    const json = await fetch(url, { headers: JSON_HEADERS }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success && data ? data : { streakLength: 0, longestStreak: 0, week: [] };
  } catch (e) {
    console.error(e);
    return { streakLength: 0, longestStreak: 0, week: [] };
  }
};

export const getPlanDashboard = async (
  date: string,
  grantId?: string
): Promise<AwradDashboardData | null> => {
  try {
    const url = grantId
      ? `/api/mushaf/${grantId}/progress?date=${encodeURIComponent(date)}`
      : `/api/plans/dashboard?date=${encodeURIComponent(date)}`;
    const json = await fetch(url, { headers: JSON_HEADERS }).then((r) => r.json());
    checkGrantError(json, grantId);
    const { data, success } = json;
    return success && data ? data : null;
  } catch (e) {
    console.error(e);
    return null;
  }
};

export const checkOffTrack = async ({
  planId,
  trackKey,
  date,
  rangeStart,
  rangeEnd,
  grantId,
}: {
  planId: number;
  trackKey: string;
  date: string;
  rangeStart: number;
  rangeEnd: number;
  grantId?: string;
}): Promise<boolean> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}/progress`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        track_key: trackKey,
        date,
        range_start: rangeStart,
        range_end: rangeEnd,
      }),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    return Boolean(json.success);
  } catch (e) {
    console.error(e);
    return false;
  }
};

/** Undo a check-off — removes the one PlanProgressEntry for { track_key, date }. */
export const uncheckTrack = async ({
  planId,
  trackKey,
  date,
  grantId,
}: {
  planId: number;
  trackKey: string;
  date: string;
  grantId?: string;
}): Promise<boolean> => {
  try {
    const json = await fetch(`${plansBaseUrl(grantId)}/${planId}/progress`, {
      method: "DELETE",
      headers: JSON_HEADERS,
      body: JSON.stringify({ track_key: trackKey, date }),
    }).then((r) => r.json());
    checkGrantError(json, grantId);
    return Boolean(json.success);
  } catch (e) {
    console.error(e);
    return false;
  }
};
