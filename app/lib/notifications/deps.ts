import webpush from "web-push";
import { getLogger } from "@/lib/fq-logger";
import type { FqLogger } from "@/lib/fq-logger";
import { appPrisma } from "@/app/utils/db";
import { createNotificationStore } from "@/app/lib/notifications/repository";
import { createChannelRegistry } from "@/app/lib/notifications/channels/registry";
import { createFcmSender } from "@/app/lib/notifications/channels/fcm-sender";
import { buildRenderContext } from "@/app/lib/notifications/render-context";
import type { DispatchDeps } from "@/app/lib/notifications/dispatch";

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:support@furqan.app",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

/**
 * Composition root — the only place wiring appPrisma + web-push + FCM
 * together. Only ever called from within a Route Handler (request scope),
 * so `getLogger()` (request-id-correlated) is safe to use here, unlike in
 * the pure-function modules below it.
 */
export const getNotificationDeps = async (): Promise<DispatchDeps> => {
  const requestLogger: FqLogger = await getLogger();
  const store = createNotificationStore(appPrisma, requestLogger);
  // Native push sender (ADR 0076): built only when FCM credentials are set —
  // absent credentials keep the channel's deliberate no_sender skip path.
  const fcmSender = createFcmSender({ store, logger: requestLogger });
  const registry = createChannelRegistry({
    store,
    webpush,
    nativePushSender: fcmSender ?? undefined,
    logger: requestLogger,
  });

  return {
    store,
    registry,
    clock: () => new Date(),
    logger: requestLogger,
    renderContext: buildRenderContext,
  };
};
