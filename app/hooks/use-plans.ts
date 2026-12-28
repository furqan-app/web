import { useMutation, useQuery } from "@tanstack/react-query";
import {
  enrollCustomPlan,
  enrollInPlan,
  getMyPlans,
  updateCustomPlan,
  updatePlanParams,
  updatePlanStatus,
} from "../server/actions/plans";
import { getQueryClient } from "../utils/queryClient";

/**
 * The caller's (or a shared student's when `grantId` is set) plan enrollments.
 * Shares the "/plans" (or ["/mushaf", grantId, "plans"]) query-key prefix with
 * useTodayAssignments so any mutation invalidates both.
 */
export const usePlans = ({
  enabled = true,
  grantId,
}: { enabled?: boolean; grantId?: string } = {}) => {
  const queryClient = getQueryClient();
  const queryKey = grantId ? ["/mushaf", grantId, "plans", "list"] : ["/plans", "list"];

  const query = useQuery({
    queryKey,
    queryFn: () => getMyPlans(grantId),
    enabled,
    // See use-marks.ts: staleTime Infinity + default refetchOnMount means an
    // invalidation-then-mount refetches while plain re-navigation does not.
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchIntervalInBackground: false,
  });

  const reload = () => {
    if (grantId) {
      queryClient.invalidateQueries({ queryKey: ["/mushaf", grantId, "plans"] });
      queryClient.invalidateQueries({ queryKey: ["/mushaf", grantId, "streak"] });
      queryClient.invalidateQueries({ queryKey: ["/mushaf", grantId, "progress"] });
      queryClient.invalidateQueries({ queryKey: ["mushaf", grantId, "memorization-map"] });
    } else {
      queryClient.invalidateQueries({ queryKey: ["/plans"] });
      queryClient.invalidateQueries({ queryKey: ["memorization-map"] });
    }
  };

  const enroll = useMutation({
    mutationFn: (input: Parameters<typeof enrollInPlan>[0]) =>
      enrollInPlan({ ...input, grantId: input.grantId ?? grantId }),
    onSuccess: reload,
  });

  const enrollCustom = useMutation({
    mutationFn: (body: Parameters<typeof enrollCustomPlan>[0]) =>
      enrollCustomPlan(body, grantId),
    onSuccess: reload,
  });

  const setStatus = useMutation({
    mutationFn: (input: Parameters<typeof updatePlanStatus>[0]) =>
      updatePlanStatus({ ...input, grantId: input.grantId ?? grantId }),
    onSuccess: reload,
  });

  const updateParams = useMutation({
    mutationFn: (input: Parameters<typeof updatePlanParams>[0]) =>
      updatePlanParams({ ...input, grantId: input.grantId ?? grantId }),
    onSuccess: reload,
  });

  const updateCustom = useMutation({
    mutationFn: (input: Parameters<typeof updateCustomPlan>[0]) =>
      updateCustomPlan(input, grantId),
    onSuccess: reload,
  });

  return { ...query, reload, enroll, enrollCustom, setStatus, updateParams, updateCustom };
};
