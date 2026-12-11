package com.verba.translator;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Takes the place of Capacitor's built-in `WebView` plugin (registered under the same name after it, so the bridge
 * keeps this one): its live-update methods (setServerBasePath, persistServerBasePath, …) would let page script reload
 * or re-point the shell, and Verba has no bundled UI to update. No methods: calls from the page are UNIMPLEMENTED.
 */
@CapacitorPlugin(name = "WebView")
public class NoWebViewPlugin extends Plugin {}
