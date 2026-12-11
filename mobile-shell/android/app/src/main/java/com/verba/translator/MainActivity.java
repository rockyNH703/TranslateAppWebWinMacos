package com.verba.translator;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/**
 * Verba for Android: a WebView on the hosted Verba web app (capacitor.config.json server.url, written by
 * scripts/android-build.mjs from VERBA_FRONTEND_URL), locked to that origin by ShellWebViewClient, with one native
 * plugin (VerbaShellPlugin; NoWebViewPlugin replaces Capacitor's live-update plugin). The session is the web's
 * HttpOnly cookie in the WebView's cookie store (app sandbox).
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(VerbaShellPlugin.class);
        registerPlugin(NoWebViewPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) return; // no WebView on this device: Capacitor shows its own message

        // Inspectable over adb only in debug builds (Capacitor's default too; stated here so a release can't drift).
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebView webView = bridge.getWebView();
        WebSettings settings = webView.getSettings();
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false); // window.open / target=_blank go through the navigation guard
        bridge.setWebViewClient(new ShellWebViewClient(bridge, new ShellPolicy(BuildConfig.VERBA_FRONTEND_URL)));

        // Back goes back in the web app's history; at its start, Android's default (leave the app).
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack();
                        return;
                    }
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        );
    }

    @Override
    public void onPause() {
        super.onPause();
        // The WebView writes cookies to disk on a timer (about 30 s): leaving the app right after signing in and
        // then having it killed (swiped away, low memory) would lose the session. Write them now.
        CookieManager.getInstance().flush();
    }
}
