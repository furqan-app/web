import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { withAuth } from "./app/middlewares/auth-middleware";
import { withIntl } from "./app/middlewares/intl-middleware";
import { withReaderPageGate } from "./app/middlewares/reader-page-gate-middleware";
import { withRequestId } from "./app/middlewares/request-id-middleware";
import { CustomMiddleware, pipeMiddlewares } from "./app/middlewares/pipe";

const withInit =
  (middleware: CustomMiddleware) => (req: NextRequest, event: NextFetchEvent) =>
    middleware(req, event, NextResponse.next());

export default pipeMiddlewares([
  withInit,
  withRequestId,
  withReaderPageGate,
  withIntl,
  withAuth,
]);

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|icon\\.svg|sitemap.xml|robots.txt|images/*|fonts/*|icons/*|quran/*|mushaf-previews/*|ort/*|manifest\\.webmanifest|sw\\.js|launch\\.html|offline-[a-z-]+\\.html|\\.well-known/(?:apple-app-site-association|assetlinks\\.json)).*)",
  ],
};

