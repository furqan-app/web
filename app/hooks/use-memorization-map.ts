"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type {
  MemorizationApiResponse,
  BatchMemorizationUpdatePayload,
} from "@/app/lib/plans/memorization-service";
import { handleGrantApiError } from "@/app/server/actions/mushaf/accessGrants";
import {
  buildMemorizationMap,
  deriveGlobalMemorizationStats,
  type MemorizationMap,
  type UserMemorizationRecord,
} from "@/app/lib/plans/memorization-derivation";

const MEMORIZATION_QUERY_KEY = ["memorization-map"] as const;

type Envelope<T> = {
  success?: boolean;
  code?: number;
  error?: unknown;
  data?: T;
  message?: string;
};

async function fetchMemorizationMap(
  grantId?: string
): Promise<UserMemorizationRecord[]> {
  const endpoint = grantId
    ? `/api/mushaf/${grantId}/heart`
    : "/api/plans/memorization";
  const res = await fetch(endpoint);
  if (!res.ok) {
    throw new Error("Failed to fetch memorization map");
  }
  const json = (await res.json()) as Envelope<MemorizationApiResponse>;
  if (grantId && json.code === 403) {
    handleGrantApiError(json);
    throw new Error(json.message || "Failed to fetch memorization map");
  }
  if (json.code === 401 || json.success === false) {
    throw new Error(json.message || "Failed to fetch memorization map");
  }
  return json.data?.records ?? [];
}

async function postBatchMemorization(
  payload: BatchMemorizationUpdatePayload,
  grantId?: string
): Promise<void> {
  const endpoint = grantId
    ? `/api/mushaf/${grantId}/heart/batch`
    : "/api/plans/memorization/batch";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as Envelope<unknown>;
  if (grantId && json.code === 403) {
    handleGrantApiError(json);
    throw new Error(json.message || "Failed to update memorization");
  }
  if (
    !res.ok ||
    json.success === false ||
    (typeof json.code === "number" && json.code >= 400)
  ) {
    throw new Error(json.message || "Failed to update memorization");
  }
}

export function useMemorizationMap(options?: {
  enabled?: boolean;
  grantId?: string;
}) {
  const queryClient = useQueryClient();
  const grantId = options?.grantId;
  const queryKey = useMemo(
    () =>
      grantId
        ? (["mushaf", grantId, "memorization-map"] as const)
        : MEMORIZATION_QUERY_KEY,
    [grantId]
  );

  const {
    data: records = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: () => fetchMemorizationMap(grantId),
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled: options?.enabled ?? true,
  });

  const mutation = useMutation({
    mutationFn: (payload: BatchMemorizationUpdatePayload) =>
      postBatchMemorization(payload, grantId),
    onMutate: async (newUpdate: BatchMemorizationUpdatePayload) => {
      await queryClient.cancelQueries({ queryKey });
      const previousRecords =
        queryClient.getQueryData<UserMemorizationRecord[]>(queryKey);

      queryClient.setQueryData<UserMemorizationRecord[]>(
        queryKey,
        (old = []) => {
          const updateMap = new Map<
            number,
            "mastered" | "needs_review" | "unmemorized"
          >();
          for (const u of newUpdate.updates) {
            updateMap.set(u.page_number, u.status);
          }

          const filtered = old.filter((r) => {
            if (r.chapter_id !== newUpdate.chapter_id) return true;
            const status = updateMap.get(r.page_number);
            if (status === undefined) return true;
            // Drop if unmemorized or being replaced
            return false;
          });

          for (const u of newUpdate.updates) {
            if (u.status === "mastered" || u.status === "needs_review") {
              filtered.push({
                chapter_id: newUpdate.chapter_id,
                page_number: u.page_number,
                status: u.status,
              });
            }
          }

          return filtered;
        }
      );

      return { previousRecords };
    },
    onError: (_err, _newUpdate, context) => {
      if (context?.previousRecords) {
        queryClient.setQueryData(queryKey, context.previousRecords);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const memorizationMap: MemorizationMap = useMemo(
    () => buildMemorizationMap(records),
    [records]
  );

  const globalStats = useMemo(
    () => deriveGlobalMemorizationStats(memorizationMap),
    [memorizationMap]
  );

  return {
    records,
    memorizationMap,
    globalStats,
    isLoading,
    isError,
    error,
    refetch,
    updateBatch: mutation.mutate,
    updateBatchAsync: mutation.mutateAsync,
    isUpdating: mutation.isPending,
  };
}
