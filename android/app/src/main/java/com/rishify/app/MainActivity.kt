package com.rishify.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.rishify.app.plugin.RishifyExtractorPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(RishifyExtractorPlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun onPause() {
        super.onPause()
        // Keep WebView JS timers & audio playback alive when app moves to background
        bridge?.webView?.let { wv ->
            wv.onResume()
            wv.resumeTimers()
        }
    }
}
