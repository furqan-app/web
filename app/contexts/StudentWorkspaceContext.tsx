"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { GrantPermissions } from "@/app/lib/mushaf/permissions";
import { getQueryClient } from "@/app/utils/queryClient";
import {
  getGrantDetail,
  redirectToRemovedGrant,
  setPermissionDeniedHandler,
} from "@/app/server/actions/mushaf/accessGrants";

export type StudentWorkspaceValue = {
  grantId: string;
  ownerName: string | null;
  permissions: GrantPermissions;
  refreshPermissions: () => Promise<void>;
};

const StudentWorkspaceContext = createContext<StudentWorkspaceValue | null>(null);

const FOCUS_REFRESH_THROTTLE_MS = 15_000;

type StudentWorkspaceProviderProps = {
  grantId: string;
  ownerName: string | null;
  permissions: GrantPermissions;
  children: ReactNode;
};

export const StudentWorkspaceProvider = ({
  grantId,
  ownerName: initialOwnerName,
  permissions: initialPermissions,
  children,
}: StudentWorkspaceProviderProps) => {
  const [state, setState] = useState<{
    grantId: string;
    ownerName: string | null;
    permissions: GrantPermissions;
  }>({
    grantId,
    ownerName: initialOwnerName,
    permissions: initialPermissions,
  });

  const inFlightRef = useRef<Promise<void> | null>(null);
  const lastRefreshAtRef = useRef<number>(Date.now());
  const activeGrantIdRef = useRef<string>(grantId);
  activeGrantIdRef.current = grantId;

  // Sync local state when server props change (e.g. navigating to a different grantId).
  useEffect(() => {
    setState({
      grantId,
      ownerName: initialOwnerName,
      permissions: initialPermissions,
    });
    lastRefreshAtRef.current = Date.now();
  }, [grantId, initialOwnerName, initialPermissions]);

  const refreshPermissions = useCallback(async () => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    const targetGrantId = activeGrantIdRef.current;
    const promise = (async () => {
      try {
        const res = await getGrantDetail(targetGrantId);
        // Ignore stale response if the provider switched to a different grant mid-flight.
        if (activeGrantIdRef.current !== targetGrantId) return;

        lastRefreshAtRef.current = Date.now();

        if (!res.ok) {
          if (res.revoked) {
            redirectToRemovedGrant();
          }
          return;
        }

        setState({
          grantId: targetGrantId,
          ownerName: res.ownerName,
          permissions: res.permissions,
        });

        const queryClient = getQueryClient();
        void queryClient.invalidateQueries({ queryKey: ["/mushaf", targetGrantId] });
        void queryClient.invalidateQueries({ queryKey: ["mushaf", targetGrantId] });
        void queryClient.invalidateQueries({ queryKey: ["/marks"] });
      } finally {
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastRefreshAtRef.current < FOCUS_REFRESH_THROTTLE_MS) {
        return;
      }
      void refreshPermissions();
    };

    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshPermissions]);

  useEffect(() => {
    setPermissionDeniedHandler(() => {
      void refreshPermissions();
    });
    return () => {
      setPermissionDeniedHandler(null);
    };
  }, [refreshPermissions]);

  const value = useMemo<StudentWorkspaceValue>(
    () => ({
      grantId: state.grantId,
      ownerName: state.ownerName,
      permissions: state.permissions,
      refreshPermissions,
    }),
    [state.grantId, state.ownerName, state.permissions, refreshPermissions],
  );

  return (
    <StudentWorkspaceContext.Provider value={value}>
      {children}
    </StudentWorkspaceContext.Provider>
  );
};

/**
 * Returns the active student workspace context when rendered inside a grant
 * workspace route, or `null` everywhere else so shared components can safely
 * consume it.
 */
export const useStudentWorkspace = (): StudentWorkspaceValue | null =>
  useContext(StudentWorkspaceContext);
