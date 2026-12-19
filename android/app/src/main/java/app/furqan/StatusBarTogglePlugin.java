package app.furqan;

import android.app.Activity;
import android.graphics.Color;
import android.view.View;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// SPIKE (#766): hand-rolled status-bar toggle for the reader focus mode — no
// new dependency. The web side calls hide/show through the injected Capacitor
// bridge (see setStatusBarVisible in app/utils/platform.ts). Sticky behavior:
// a hidden bar reappears only as a transient edge-swipe, never pinned by an
// ordinary tap — the behavior the installed PWA cannot get from the web. Only
// the status bar's visibility is toggled; both status and navigation bar colors
// (plus decor/content background and light/dark system-bar icons) track the
// active theme and surface ("chrome" | "paper", ADR 0083), while the
// insets-consumption contract (systemBars/displayCutout dispatched as
// Insets.NONE so the WebView sees zero insets) stays unchanged.
@CapacitorPlugin(name = "StatusBarToggle")
public class StatusBarTogglePlugin extends Plugin {

    // Single source of truth for the bar's visibility, read by MainActivity's
    // insets listener below. Without this the listener re-applies the stale
    // full top padding after an explicit hide (its getInsets() does not track
    // visibility on this path), resurrecting the empty navy band.
    private static volatile boolean statusBarVisible = true;

    public static boolean isStatusBarVisible() {
        return statusBarVisible;
    }

    private static Integer parseHexColor(String hex) {
        if (hex == null || !hex.matches("^#[0-9A-Fa-f]{6}$")) {
            return null;
        }
        return Color.parseColor(hex);
    }

    // Band + icon colors track the active surface (ADR 0083):
    // - "chrome" (chrome visible / non-reader routes) mirrors web --chrome so the
    //   status bar and bottom gesture/nav bar flow seamlessly into the navbar and
    //   recitation tray.
    // - "paper" (reader focus mode, overlay hidden) mirrors web --mushaf-paper so
    //   clean reading has zero seam.
    // Optional validated hex `overrideColor` and `overrideLightBars` from JS keep
    // installed APKs aligned with future web palette changes without drift (#858).
    private void applyColors(
        String theme,
        String surface,
        Integer overrideColor,
        Boolean overrideLightBars,
        WindowInsetsControllerCompat controller,
        View decorView,
        android.view.Window window
    ) {
        int bg;
        boolean lightBars;
        boolean useChrome = "chrome".equals(surface);
        if ("gold".equals(theme)) {
            bg = useChrome ? 0xFFE8DCC6 : 0xFFF2E8D5;
            lightBars = true;
        } else if ("light".equals(theme)) {
            bg = useChrome ? 0xFFE7EBF0 : 0xFFF6F7F8;
            lightBars = true;
        } else {
            bg = useChrome ? 0xFF101318 : 0xFF15191F;
            lightBars = false;
        }
        if (overrideColor != null) {
            bg = overrideColor;
        }
        if (overrideLightBars != null) {
            lightBars = overrideLightBars;
        }
        decorView.setBackgroundColor(bg);
        // The padding zones belong to the content view, which carries the
        // theme's own navy android:background (styles.xml) — painting only the
        // decor leaves them navy. Paint both.
        View content = decorView.findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(bg);
        }
        window.setStatusBarColor(bg);
        window.setNavigationBarColor(bg);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (controller != null) {
            controller.setAppearanceLightStatusBars(lightBars);
            controller.setAppearanceLightNavigationBars(lightBars);
        }
    }

    private String optTheme(PluginCall call) {
        String theme = call.getString("theme");
        if (theme == null) {
            theme = "dark";
        }
        return theme;
    }

    private String optSurface(PluginCall call, boolean fallbackVisible) {
        String surface = call.getString("surface");
        if ("chrome".equals(surface) || "paper".equals(surface)) {
            return surface;
        }
        return fallbackVisible ? "chrome" : "paper";
    }

    private void apply(final boolean visible, final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity attached");
            return;
        }
        activity.runOnUiThread(() -> {
            View decorView = activity.getWindow().getDecorView();
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(activity.getWindow(), decorView);
            if (controller == null) {
                call.reject("No window insets controller");
                return;
            }
            statusBarVisible = visible;
            applyColors(
                optTheme(call),
                optSurface(call, visible),
                parseHexColor(call.getString("color")),
                call.getBoolean("lightBars"),
                controller,
                decorView,
                activity.getWindow()
            );
            if (visible) {
                controller.show(WindowInsetsCompat.Type.statusBars());
            } else {
                controller.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.statusBars());
            }
            // Re-run MainActivity's insets listener so contentView padding tracks
            // the new visibility. The system does not reliably re-dispatch here
            // (the listener consumes systemBars as Insets.NONE), and without
            // this the hidden bar leaves a stale navy band top and bottom.
            // Padding math itself (flag-gated top, always-cleared cutout) lives
            // in the listener — the single owner — so this only retriggers it.
            View root = activity.findViewById(android.R.id.content);
            if (root != null) {
                root.requestApplyInsets();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void hide(PluginCall call) {
        apply(false, call);
    }

    @PluginMethod
    public void show(PluginCall call) {
        apply(true, call);
    }

    // Theme-only sync (no visibility change): called when the user switches
    // theme mid-session so the bands follow without waiting for a toggle.
    @PluginMethod
    public void applyTheme(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity attached");
            return;
        }
        activity.runOnUiThread(() -> {
            View decorView = activity.getWindow().getDecorView();
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(activity.getWindow(), decorView);
            applyColors(
                optTheme(call),
                optSurface(call, statusBarVisible),
                parseHexColor(call.getString("color")),
                call.getBoolean("lightBars"),
                controller,
                decorView,
                activity.getWindow()
            );
            call.resolve();
        });
    }
}
