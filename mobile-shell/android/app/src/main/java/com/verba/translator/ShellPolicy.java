package com.verba.translator;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The shell's rules, in plain Java so they are unit-tested off the device (ShellPolicyTest): which addresses stay in
 * the app, the browser sign-in address and its App Link return, and the bundled error page. Mirrors the Windows guard
 * (src-tauri/src/shell.rs `classify`) and the auth service's hand-off rules (gateway auth/src/desktopHandoff.ts).
 */
final class ShellPolicy {

    enum Navigation {
        /** The hosted Verba web app: stays in the WebView. */
        APP,
        /** Another http(s) address: the system browser. */
        BROWSER,
        /** Anything else (other schemes, the shell's own pages, unreadable addresses): goes nowhere. */
        BLOCK,
    }

    /** The App Link the auth service sends the code to (target "android"); the manifest claims exactly this path. */
    static final String CALLBACK_PATH = "/app/android-callback";
    /** Origin of the bundled error page (assets/public), served by ShellWebViewClient, never by the network. */
    static final String LOCAL_ORIGIN = "https://localhost";

    private static final Pattern ORIGIN = Pattern.compile("https://[a-z0-9.-]+");
    private static final Pattern CHALLENGE = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final Pattern STATE = Pattern.compile("[A-Za-z0-9_-]{16,128}");
    private static final Pattern CODE = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final int MAX_ATTEMPT = 4;

    private final String frontend;
    private final String host;

    /** @param frontendUrl the hosted web app's origin, e.g. https://verba.example.com (no port, path or trailing slash) */
    ShellPolicy(String frontendUrl) {
        if (frontendUrl == null || !ORIGIN.matcher(frontendUrl).matches()) {
            throw new IllegalArgumentException("The frontend must be an https origin without port or path");
        }
        this.frontend = frontendUrl;
        this.host = frontendUrl.substring("https://".length());
    }

    String frontend() {
        return frontend;
    }

    String host() {
        return host;
    }

    Navigation classify(String url) {
        URI uri = parse(url);
        if (uri == null || uri.getScheme() == null) return Navigation.BLOCK;
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        if (scheme.equals("blob")) {
            // The app's own blob: URLs (downloads it made); never another origin's.
            return isApp(parse(url.substring("blob:".length()))) ? Navigation.APP : Navigation.BLOCK;
        }
        if (!scheme.equals("https") && !scheme.equals("http")) return Navigation.BLOCK;
        if (isApp(uri)) return Navigation.APP;
        if (uri.getHost() == null || isLocal(uri)) return Navigation.BLOCK;
        return Navigation.BROWSER;
    }

    /** True for an address of the hosted app: https, this host exactly, default port, no user info. */
    boolean isApp(URI uri) {
        return (
            uri != null &&
            "https".equalsIgnoreCase(uri.getScheme()) &&
            host.equalsIgnoreCase(uri.getHost()) &&
            (uri.getPort() == -1 || uri.getPort() == 443) &&
            uri.getRawUserInfo() == null
        );
    }

    boolean isApp(String url) {
        return isApp(parse(url));
    }

    static boolean isLocal(URI uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "localhost".equalsIgnoreCase(uri.getHost());
    }

    /** The bundled error page for a failed load of `failedUrl` (an app address), after `attempt` failures in a row. */
    String errorPage(String failedUrl, int attempt) {
        String retry = isApp(failedUrl) ? failedUrl : frontend + "/";
        int shown = Math.max(1, Math.min(attempt, MAX_ATTEMPT));
        return LOCAL_ORIGIN + "/index.html?retry=" + encode(retry) + "&attempt=" + shown;
    }

    /**
     * The page the browser opens for a sign-in (the hosted /desktop-sign-in, which sends the code to the App Link), or
     * null when the request breaks the auth service's rules. The verifier is not part of it: it stays in the WebView.
     */
    String signInUrl(String challenge, String state, String provider) {
        if (challenge == null || !CHALLENGE.matcher(challenge).matches() || state == null || !STATE.matcher(state).matches()) return null;
        if (provider != null && !provider.equals("google")) return null;
        String url = frontend + "/desktop-sign-in?target=android&challenge=" + challenge + "&state=" + state;
        return provider == null ? url : url + "&provider=google";
    }

    /** True when `url` is the App Link return (any query): https, this host, exactly the callback path. */
    boolean isCallback(String url) {
        URI uri = parse(url);
        return isApp(uri) && CALLBACK_PATH.equals(uri.getRawPath()) && uri.getRawFragment() == null;
    }

    /** The one-time code of an App Link return for the attempt with `state`; null for anything else. */
    String callbackCode(String url, String state) {
        if (state == null || !isCallback(url)) return null;
        String query = parse(url).getRawQuery();
        if (query == null) return null;
        String code = null;
        String returnedState = null;
        for (String pair : query.split("&")) {
            int equals = pair.indexOf('=');
            String name = equals < 0 ? pair : pair.substring(0, equals);
            String value = equals < 0 ? "" : pair.substring(equals + 1);
            if (name.equals("code") && code == null) code = value;
            else if (name.equals("state") && returnedState == null) returnedState = value;
            else return null; // repeated or unknown parameters: not the auth service's address
        }
        if (code == null || !CODE.matcher(code).matches() || !state.equals(returnedState)) return null;
        return code;
    }

    /** java.net.URI, also for addresses Chromium leaves partly unescaped (`|`, `[` in a query): those get quoted. */
    private static URI parse(String url) {
        if (url == null) return null;
        try {
            return new URI(url);
        } catch (URISyntaxException strict) {
            int colon = url.indexOf(':');
            if (colon < 1) return null;
            int hash = url.indexOf('#', colon);
            String rest = hash < 0 ? url.substring(colon + 1) : url.substring(colon + 1, hash);
            try {
                return new URI(url.substring(0, colon), rest, hash < 0 ? null : url.substring(hash + 1));
            } catch (URISyntaxException lenient) {
                return null;
            }
        }
    }

    private static String encode(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8"); // the Charset overload needs API 33
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
