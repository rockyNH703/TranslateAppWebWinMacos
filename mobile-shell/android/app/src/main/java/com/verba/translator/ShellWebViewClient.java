package com.verba.translator;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.Logger;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Capacitor's WebView client with Verba's rules (docs/ANDROID.md): the hosted app stays in the WebView, other http(s)
 * addresses open in the browser, everything else goes nowhere; a page of the app that fails to load (no network, DNS,
 * TLS, HTTP 5xx from the edge or tunnel) shows the bundled "Can't reach Verba" page, which returns to it once the
 * service answers. Capacitor's internal file routes are refused: the hosted page never reads app files through them.
 */
class ShellWebViewClient extends BridgeWebViewClient {

    /** The bundled error page's files (www/, copied from src-tauri/shell by scripts/android-build.mjs); null: none. */
    private static String localFileType(String path) {
        switch (path) {
            case "/index.html":
                return "text/html";
            case "/loader.css":
                return "text/css";
            case "/loader.js":
            case "/config.js":
                return "text/javascript";
            default:
                return null;
        }
    }

    private final ShellPolicy policy;
    private final String localCsp;
    /** Failed loads of the app in a row (the error page waits longer each time); 0 after a page loads. */
    private int failures = 0;
    private boolean currentLoadFailed = false;

    ShellWebViewClient(Bridge bridge, ShellPolicy policy) {
        super(bridge);
        this.policy = policy;
        // The error page may only run its own files and ask the service's health check.
        this.localCsp =
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src " +
            policy.frontend() +
            "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        String url = request.getUrl().toString();
        ShellPolicy.Navigation where = policy.classify(url);
        // A frame never opens the browser (only the page itself does, after a tap); it may only stay on the app.
        if (!request.isForMainFrame()) return where != ShellPolicy.Navigation.APP;
        switch (where) {
            case APP:
                return false;
            case BROWSER:
                openInBrowser(view, request.getUrl());
                return true;
            default:
                Logger.warn("Verba", "Blocked navigation to a non-web address");
                return true;
        }
    }

    private static void openInBrowser(WebView view, Uri url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            view.getContext().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Logger.warn("Verba", "No app opens web links");
        }
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath() == null ? "" : url.getPath();
        if ("https".equals(url.getScheme()) && "localhost".equals(url.getHost())) return localFile(view, path);
        // Capacitor's file/content/HTTP proxy routes: not used by Verba, and a way around the app sandbox for page script.
        if (path.startsWith("/_capacitor_")) return response(403, "text/plain", null);
        return super.shouldInterceptRequest(view, request);
    }

    private WebResourceResponse localFile(WebView view, String path) {
        String type = localFileType(path);
        if (type == null) return response(404, "text/plain", null);
        try {
            return response(200, type, view.getContext().getAssets().open("public" + path));
        } catch (IOException e) {
            return response(404, "text/plain", null);
        }
    }

    private WebResourceResponse response(int status, String type, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", localCsp);
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        String reason = status == 200 ? "OK" : status == 403 ? "Forbidden" : "Not Found";
        return new WebResourceResponse(type, "UTF-8", status, reason, headers, body != null ? body : new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public void onPageStarted(WebView view, String url, Bitmap favicon) {
        super.onPageStarted(view, url, favicon);
        currentLoadFailed = false;
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        if (!currentLoadFailed && policy.isApp(url)) failures = 0;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        super.onReceivedError(view, request, error); // Capacitor's listeners (no errorPath is set, so it loads nothing)
        if (request.isForMainFrame()) showErrorPage(view, request.getUrl().toString());
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
        super.onReceivedHttpError(view, request, response);
        if (request.isForMainFrame() && response.getStatusCode() >= 500) showErrorPage(view, request.getUrl().toString());
    }

    /** Only for loads of the app itself: a link the guard sent to the browser, or the error page, never counts. */
    private void showErrorPage(WebView view, String failedUrl) {
        if (!policy.isApp(failedUrl)) return;
        currentLoadFailed = true;
        failures += 1;
        view.loadUrl(policy.errorPage(failedUrl, failures));
    }
}
