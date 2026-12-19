package com.rishify.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.rishify.app.plugin.RishifyExtractorPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(RishifyExtractorPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
