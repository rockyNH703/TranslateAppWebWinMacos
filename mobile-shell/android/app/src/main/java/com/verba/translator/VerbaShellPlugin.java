package com.verba.translator;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.activity.result.ActivityResultLauncher;
import androidx.browser.auth.AuthTabIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The only native commands the hosted page can call (Capacitor injects them into the frontend origin only):
 * `info` (shell version, like the desktop's shell_info) and `signIn` (Google and others in the browser, returned
 * through the App Link). Web side: src/platform/shell.ts and src/platform/androidAuth.ts.
 */
@CapacitorPlugin(name = "VerbaShell")
public class VerbaShellPlugin extends Plugin {

    /** After a closed tab, how long an App Link return may still arrive (a Custom Tab closes before the link is delivered). */
    private static final long LATE_RETURN_MS = 1500;

    private final Handler main = new Handler(Looper.getMainLooper());
    private ShellPolicy policy;
    private ActivityResultLauncher<Intent> authTab;
    private PluginCall pending;
    private String pendingState;

    @Override
    public void load() {
        policy = new ShellPolicy(BuildConfig.VERBA_FRONTEND_URL);
        // Registered while the activity is being created, as the Activity Result API requires.
        authTab = AuthTabIntent.registerActivityResultLauncher(getActivity(), this::onAuthTabResult);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject info = new JSObject();
        info.put("version", BuildConfig.VERSION_NAME);
        info.put("platform", "android");
        call.resolve(info);
    }

    /**
     * Opens `<frontend>/desktop-sign-in?target=android&challenge&state[&provider]` in a Chrome Auth Tab (a Custom Tab
     * where Auth Tab is missing) and resolves with `{code, state}` once the page goes to this attempt's App Link.
     * The PKCE verifier stays in the page; this side only checks that the return is this attempt's.
     */
    @PluginMethod
    public void signIn(PluginCall call) {
        String state = call.getString("state");
        String url = policy.signInUrl(call.getString("challenge"), state, call.getString("provider"));
        if (url == null) {
            call.reject("This sign-in request isn't valid.", "BROWSER_SIGN_IN_FAILED");
            return;
        }
        end("cancelled"); // one attempt at a time: a newer one replaces it
        pending = call;
        pendingState = state;
        try {
            new AuthTabIntent.Builder().build().launch(authTab, Uri.parse(url), policy.host(), ShellPolicy.CALLBACK_PATH);
        } catch (ActivityNotFoundException e) {
            end("BROWSER_UNAVAILABLE");
        }
    }

    private void onAuthTabResult(AuthTabIntent.AuthResult result) {
        if (result.resultCode == AuthTabIntent.RESULT_OK && result.resultUri != null) {
            if (!deliver(result.resultUri.toString())) end("BROWSER_SIGN_IN_FAILED");
            return;
        }
        // Closed, or (no Auth Tab in this browser) a Custom Tab whose App Link return may come just after this result.
        String reason = result.resultCode == AuthTabIntent.RESULT_CANCELED ? "cancelled" : "BROWSER_SIGN_IN_FAILED";
        PluginCall call = pending;
        main.postDelayed(() -> {
            if (pending == call) end(reason);
        }, LATE_RETURN_MS);
    }

    /** The App Link (MainActivity is singleTask: a running app gets it here; a cold start has no attempt to finish). */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        Uri data = intent.getData();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && data != null && policy.isCallback(data.toString())) deliver(data.toString());
    }

    /** Resolves the waiting attempt when `url` is its return; anything else (another attempt, a crafted link) is ignored. */
    private boolean deliver(String url) {
        String code = pending == null ? null : policy.callbackCode(url, pendingState);
        if (code == null) return false;
        JSObject answer = new JSObject();
        answer.put("code", code);
        answer.put("state", pendingState);
        PluginCall call = pending;
        pending = null;
        pendingState = null;
        call.resolve(answer);
        return true;
    }

    private void end(String reason) {
        if (pending == null) return;
        PluginCall call = pending;
        pending = null;
        pendingState = null;
        call.reject(reason.equals("cancelled") ? "Sign-in in the browser was cancelled." : "Sign-in in the browser didn't finish.", reason);
    }
}
