package com.verba.translator;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import com.verba.translator.ShellPolicy.Navigation;
import org.junit.Test;

public class ShellPolicyTest {

    private static final String HOST = "verba.example.com";
    private static final String FRONTEND = "https://" + HOST;
    private static final String CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    private static final String STATE = "state_0123456789-abc";
    private static final String CODE = "C0de_0123456789-abcdefghijklmnopqrstuvwxyzA";
    private final ShellPolicy policy = new ShellPolicy(FRONTEND);

    @Test
    public void acceptsOnlyAnHttpsOriginAsTheFrontend() {
        assertEquals(HOST, policy.host());
        for (String bad : new String[] { null, "", "http://verba.example.com", "https://verba.example.com/", "https://verba.example.com:8443", "https://a@b.com" }) {
            assertThrows(String.valueOf(bad), IllegalArgumentException.class, () -> new ShellPolicy(bad));
        }
    }

    @Test
    public void keepsOnlyTheHostedAppInTheWebView() {
        assertEquals(Navigation.APP, policy.classify(FRONTEND + "/"));
        assertEquals(Navigation.APP, policy.classify(FRONTEND + "/settings?x=1#top"));
        assertEquals(Navigation.APP, policy.classify("https://VERBA.example.com:443/history"));
        assertEquals(Navigation.APP, policy.classify("blob:" + FRONTEND + "/0b6f2d1c-1d6e-4a7a-9b0a-3e1f2c3d4e5f"));
        // Characters Chromium leaves unescaped in a query, which java.net.URI alone refuses.
        assertEquals(Navigation.APP, policy.classify(FRONTEND + "/history?q=[a]|b^c"));
    }

    @Test
    public void sendsOtherWebAddressesToTheBrowser() {
        assertEquals(Navigation.BROWSER, policy.classify("https://accounts.google.com/o/oauth2/auth"));
        assertEquals(Navigation.BROWSER, policy.classify("http://verba.example.com/"));
        assertEquals(Navigation.BROWSER, policy.classify("https://verba.example.com:8443/"));
        assertEquals(Navigation.BROWSER, policy.classify("https://evil.example/?next=" + FRONTEND));
        assertEquals(Navigation.BROWSER, policy.classify("https://verba.example.com.evil.example/"));
        assertEquals(Navigation.BROWSER, policy.classify("https://user@verba.example.com/"));
        assertEquals(Navigation.BROWSER, policy.classify("https://evil.example/a b|c"));
        assertEquals(Navigation.BLOCK, policy.classify("https://evil.example|verba.example.com/"));
    }

    @Test
    public void sendsOtherSchemesAndTheShellsOwnPagesNowhere() {
        for (String url : new String[] {
            "intent://scan/#Intent;scheme=zxing;package=com.example;end",
            "javascript:alert(1)",
            "file:///data/data/com.verba.translator/app_webview/Default/Cookies",
            "content://com.verba.translator.fileprovider/x",
            "mailto:someone@example.com",
            "tel:123",
            "market://details?id=x",
            "data:text/html,hi",
            "blob:https://evil.example/123",
            "https://localhost/index.html?retry=x",
            "not a url",
            "",
            null,
        }) {
            assertEquals(String.valueOf(url), Navigation.BLOCK, policy.classify(url));
        }
    }

    @Test
    public void errorPageReturnsOnlyToAnAddressOfTheApp() {
        assertEquals(
            "https://localhost/index.html?retry=https%3A%2F%2Fverba.example.com%2Fhistory%3Fq%3D1&attempt=1",
            policy.errorPage(FRONTEND + "/history?q=1", 1)
        );
        assertEquals("https://localhost/index.html?retry=https%3A%2F%2Fverba.example.com%2F&attempt=4", policy.errorPage("https://evil.example/", 9));
        assertTrue(policy.errorPage(FRONTEND + "/", 0).endsWith("&attempt=1"));
    }

    @Test
    public void buildsTheSignInAddressFromCheckedValuesOnly() {
        assertEquals(
            FRONTEND + "/desktop-sign-in?target=android&challenge=" + CHALLENGE + "&state=" + STATE + "&provider=google",
            policy.signInUrl(CHALLENGE, STATE, "google")
        );
        assertEquals(FRONTEND + "/desktop-sign-in?target=android&challenge=" + CHALLENGE + "&state=" + STATE, policy.signInUrl(CHALLENGE, STATE, null));
        assertNull(policy.signInUrl(CHALLENGE, STATE, "apple"));
        assertNull(policy.signInUrl(CHALLENGE.substring(1), STATE, null));
        assertNull(policy.signInUrl(CHALLENGE, "short", null));
        assertNull(policy.signInUrl(CHALLENGE, STATE + "&port=1", null));
        assertNull(policy.signInUrl(null, STATE, null));
    }

    @Test
    public void readsTheCodeOnlyFromThisAttemptsAppLink() {
        String link = FRONTEND + "/app/android-callback?code=" + CODE + "&state=" + STATE;
        assertTrue(policy.isCallback(link));
        assertEquals(CODE, policy.callbackCode(link, STATE));
        assertEquals(CODE, policy.callbackCode(FRONTEND + "/app/android-callback?state=" + STATE + "&code=" + CODE, STATE));

        assertNull("another attempt", policy.callbackCode(link, "another_state_000000"));
        assertNull("no attempt", policy.callbackCode(link, null));
        assertNull("another host", policy.callbackCode("https://evil.example/app/android-callback?code=" + CODE + "&state=" + STATE, STATE));
        assertNull("http", policy.callbackCode("http://" + HOST + "/app/android-callback?code=" + CODE + "&state=" + STATE, STATE));
        assertNull("another path", policy.callbackCode(FRONTEND + "/app/android-callback/x?code=" + CODE + "&state=" + STATE, STATE));
        assertNull("bad code", policy.callbackCode(FRONTEND + "/app/android-callback?code=x&state=" + STATE, STATE));
        assertNull("repeated code", policy.callbackCode(link + "&code=" + CODE, STATE));
        assertNull("extra parameter", policy.callbackCode(link + "&next=x", STATE));
        assertNull("fragment", policy.callbackCode(link + "#x", STATE));
        assertFalse(policy.isCallback(FRONTEND + "/desktop-sign-in?code=" + CODE));
    }
}
