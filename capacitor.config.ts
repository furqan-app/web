import type { CapacitorConfig } from "@capacitor/cli";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

// Furqan native shell (ADR 0072, plan mobile-app-capacitor): HTTPS-hosted
// hybrid — the shell loads the live web app, never a bundled static export
// and never `capacitor://`. `server.url` is per environment via
// CAP_SERVER_URL or LOCAL_DEV_SERVER so dev / TestFlight / prod each point at their own host;
// allowNavigation always covers the active host plus production.
const PROD_HOST = "furqan.athar-group.com";

// Normalize server URL to a clean origin: trailing slashes, paths, or query
// parameters break Android's addWebMessageListener origin rules and root-relative redirects.
const serverOrigin = (() => {
  const devFlag = process.env.LOCAL_DEV_SERVER?.trim();
  const raw =
    devFlag === "true" || devFlag === "1"
      ? "http://10.0.2.2:3000"
      : devFlag || process.env.CAP_SERVER_URL?.trim();
  if (!raw) return `https://${PROD_HOST}`;
  try {
    const parsed = new URL(raw);
    return parsed.origin === "null" ? `https://${PROD_HOST}` : parsed.origin;
  } catch {
    return `https://${PROD_HOST}`;
  }
})();

// `allowNavigation` must cover whichever host `server.url` points at —
// otherwise internal navigation opens the external browser on dev/staging
// builds. `cleartext` follows the URL scheme for plain-HTTP LAN dev
// (Android side; iOS LAN dev additionally needs an ATS exception, a
// device-stage concern, not a config one).
const serverHost = (() => {
  try {
    return new URL(serverOrigin).hostname;
  } catch {
    return PROD_HOST;
  }
})();

const config: CapacitorConfig = {
  // Pre-release value — cheap to change before the first store upload,
  // frozen once the apps are published (OS identity + push credentials).
  appId: "app.furqan",
  appName: "Furqan",
  // Unused while hosted (no static export per ADR 0072) but required by the
  // CLI — points at the near-empty native-shell-web placeholder dir so
  // `cap sync`/`copy` never fail on a missing folder and never bundle the
  // ~260 MB of public/ web assets into native builds (plan
  // slim-native-shell-assets). Never bake Quran/font assets here — bulk
  // content downloads post-install per edition with sentinel + verify-and-heal.
  webDir: "native-shell-web",
  server: {
    url: serverOrigin,
    // Cold launch routes through /launch.html to resume the last-read Quran page
    // before first paint (ADR 0042 / Issue #683).
    // Note: Capacitor iOS (CAPBridgeViewController.swift) checks that appStartPath exists
    // locally in webDir (native-shell-web/) before loading the remote URL, calling
    // fatalLoadError() if absent. native-shell-web/launch.html satisfies this check.
    appStartPath: "/launch.html",
    allowNavigation: Array.from(
      new Set([
        PROD_HOST,
        serverHost,
        ...(serverOrigin !== `https://${PROD_HOST}`
          ? ["localhost", "127.0.0.1", "10.0.2.2"]
          : []),
      ]),
    ),
    cleartext: !serverOrigin.startsWith("https://"),
    androidScheme: "https",
  },
  // Only Google is enabled; the Facebook SDK adds the AD_ID permission.
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchFadeOutDuration: 250,
      backgroundColor: "#101318",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
      logLevel: 1,
    },
  },
};

export default config;
