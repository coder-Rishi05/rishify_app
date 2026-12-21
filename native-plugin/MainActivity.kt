package com.rishify.app

import android.os.Bundle
import android.webkit.WebSettings
import com.getcapacitor.BridgeActivity
import com.rishify.app.plugin.RishifyExtractorPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(RishifyExtractorPlugin::class.java)
        super.onCreate(savedInstanceState)
        try {
            bridge?.webView?.settings?.apply {
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                mediaPlaybackRequiresUserGesture = false
            }
        } catch (_: Throwable) {
            // ignore on restricted WebView builds
        }
    }

    override fun onPause() {
        super.onPause()
        try {
            // Keep JS timers & audio callbacks alive in background safely on Android 11–16
            bridge?.webView?.resumeTimers()
        } catch (_: Throwable) {
            // ignore
        }
    }
}
