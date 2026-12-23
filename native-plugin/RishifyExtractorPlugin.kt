package com.rishify.app.plugin

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.Page
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.channel.ChannelInfoItem
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.playlist.PlaylistInfo
import org.schabi.newpipe.extractor.playlist.PlaylistInfoItem
import org.schabi.newpipe.extractor.search.SearchExtractor
import org.schabi.newpipe.extractor.stream.AudioStream
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * On-device NewPipeExtractor bridge for Rishify APK with built-in 127.0.0.1 loopback stream proxy.
 * Runs 100% on the user's phone with their own IP — ZERO server, ZERO Cloudflare limit, ZERO login.
 * The loopback proxy strips WebView Origin/Referer headers, caps Range spans to avoid googlevideo 403s,
 * and adds Access-Control-Allow-Origin: * so <audio> streams reliably on every Android device.
 */
@CapacitorPlugin(name = "RishifyExtractor")
class RishifyExtractorPlugin : Plugin() {

    private val executor = Executors.newCachedThreadPool()

    override fun load() {
        super.load()
        appContext = context.applicationContext
        ensureInitialized()
        ensureProxyRunning()
        RishifyMediaService.actionHandler = { action, positionSec ->
            val payload = JSObject().apply {
                put("action", action)
                if (positionSec != null) put("position", positionSec)
            }
            notifyListeners("mediaAction", payload)
        }
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                activity?.let { act ->
                    ActivityCompat.requestPermissions(
                        act,
                        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                        4107
                    )
                }
            }
        }
    }

    data class ProxyEntry(
        val url: String,
        val mime: String,
        val userAgent: String,
        val createdAt: Long = System.currentTimeMillis()
    )

    companion object {
        @Volatile
        private var appContext: android.content.Context? = null
        private const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
        private const val VISIONOS_UA =
            "com.google.visionos.youtube/1.04(RealityDevice17,1; U; CPU visionOS 26_6_0 like Mac OS X; US)"
        private const val VISIONOS_CLIENT_VERSION = "1.04"
        private const val ANDROID_UA =
            "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip"
        private const val ANDROID_CLIENT_VERSION = "21.03.36"
        private const val ANDROID_VR_UA =
            "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip"
        private const val ANDROID_VR_CLIENT_VERSION = "1.65.10"
        private const val GAPIS = "https://youtubei.googleapis.com/youtubei/v1"
        private const val MAX_RANGE_CHUNK = 524_288L // 512 KiB per upstream range fetch (piped seamlessly)
        private const val TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
        private val secureRandom = SecureRandom()

        @Volatile
        private var initialized = false

        @Volatile
        private var proxyPort = 0

        @Volatile
        private var proxyStarted = false

        // The streaming URL returned by YouTube is bound to the User-Agent of the
        // player request that produced it (e.g. the visionOS app UA). Replaying it
        // with a desktop UA earns a 403 as soon as playback moves past the first
        // chunk, which used to look like a "stream error" and auto-skip every track.
        @Volatile
        private var streamingPlayerUa = ""

        @Volatile
        private var lastPlayerUa = ""

        @Volatile
        private var visionVisitorData = ""

        private data class DirectStream(
            val url: String,
            val mime: String,
            val bitrate: Long,
            val itag: Int,
            val ua: String,
            val durationSec: Long = 0L,
            val client: String = "newpipe",
        )

        private data class SearchSession(
            val extractor: SearchExtractor,
            val nextPage: Page?,
            val type: String,
            val query: String,
            val usingFallback: Boolean = false,
        )

        private fun fallbackFiltersForType(type: String): List<String> = when (type) {
            "song", "video" -> listOf("videos")
            "album", "playlist" -> listOf("playlists")
            "artist" -> listOf("channels")
            else -> listOf("videos")
        }

        private val proxyEntries = ConcurrentHashMap<String, ProxyEntry>()
        private val searchSessions = ConcurrentHashMap<String, SearchSession>()
        private val proxyExecutor = Executors.newCachedThreadPool()

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(45, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .pingInterval(20, TimeUnit.SECONDS)
                .followRedirects(true)
                .dns(object : Dns {
                    override fun lookup(hostname: String): List<InetAddress> {
                        // Prefer IPv4 so InnerTube token IP matches googlevideo.com on dual-stack carriers
                        return Dns.SYSTEM.lookup(hostname).sortedBy { it !is Inet4Address }
                    }
                })
                .build()
        }

        private fun ensureInitialized() {
            if (initialized) return
            synchronized(this) {
                if (initialized) return
                NewPipe.init(object : Downloader() {
                    override fun execute(request: org.schabi.newpipe.extractor.downloader.Request): Response {
                        val requestUa = request.headers().entries
                            .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) }
                            ?.value?.firstOrNull()
                            ?.takeIf { it.isNotBlank() }
                            ?: DESKTOP_UA
                        val builder = Request.Builder().url(request.url())
                        request.headers().forEach { (key, values) ->
                            values.forEach { value -> builder.addHeader(key, value) }
                        }
                        val hasUserAgent = request.headers().keys.any { it.equals("User-Agent", ignoreCase = true) }
                        if (!hasUserAgent) {
                            builder.header("User-Agent", DESKTOP_UA)
                        }
                        val data = request.dataToSend()
                        val method = request.httpMethod()
                        if (data != null && (method == "POST" || method == "PUT")) {
                            builder.method(method, data.toRequestBody(null))
                        } else if (method == "POST") {
                            builder.method(method, ByteArray(0).toRequestBody(null))
                        } else {
                            builder.method(method, null)
                        }
                        httpClient.newCall(builder.build()).execute().use { res ->
                            val bodyStr = res.body?.string()
                            val headerMap = mutableMapOf<String, MutableList<String>>()
                            res.headers.toMultimap().forEach { (k, v) ->
                                headerMap[k] = v.toMutableList()
                            }
                            if (request.url().contains("/youtubei/v1/player")) {
                                lastPlayerUa = requestUa
                                if (bodyStr != null && bodyStr.contains("\"streamingData\"")) {
                                    streamingPlayerUa = requestUa
                                }
                            }
                            return Response(res.code, res.message, headerMap, bodyStr, res.request.url.toString())
                        }
                    }
                })
                initialized = true
            }
        }

        private fun ensureProxyRunning() {
            if (proxyStarted && proxyPort > 0) return
            synchronized(this) {
                if (proxyStarted && proxyPort > 0) return
                try {
                    val server = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
                    proxyPort = server.localPort
                    proxyStarted = true
                    proxyExecutor.execute {
                        while (!server.isClosed) {
                            try {
                                val client = server.accept()
                                proxyExecutor.execute { handleProxyClient(client) }
                            } catch (_: Exception) {
                                // continue accepting
                            }
                        }
                    }
                } catch (_: Exception) {
                    proxyStarted = false
                    proxyPort = 0
                }
            }
        }

        private fun httpPostJson(
            url: String,
            ua: String,
            headers: Map<String, String>,
            body: String,
        ): JSONObject? {
            val builder = Request.Builder()
                .url(url)
                .post(body.toRequestBody(JSON_MEDIA))
                .header("Content-Type", "application/json")
                .header("User-Agent", ua)
            headers.forEach { (k, v) -> builder.header(k, v) }
            return try {
                httpClient.newCall(builder.build()).execute().use { res ->
                    val text = if (res.isSuccessful) res.body?.string() else null
                    if (text.isNullOrEmpty()) null else JSONObject(text)
                }
            } catch (_: Exception) {
                null
            }
        }

        private fun generateToken(length: Int = 11): String {
            val sb = StringBuilder(length)
            repeat(length) { sb.append(TOKEN_ALPHABET[secureRandom.nextInt(TOKEN_ALPHABET.length)]) }
            return sb.toString()
        }

        private fun isPlayable(json: JSONObject): Boolean {
            val status = json.optJSONObject("playabilityStatus")?.optString("status") ?: ""
            if (status.isNotEmpty()) return status == "OK"
            return json.optJSONObject("streamingData") != null
        }

        private fun buildVisionosContext(visitorData: String): JSONObject {
            val client = JSONObject()
                .put("clientName", "VISIONOS")
                .put("clientVersion", VISIONOS_CLIENT_VERSION)
                .put("clientScreen", "WATCH")
                .put("platform", "MOBILE")
                .put("deviceMake", "Apple")
                .put("deviceModel", "RealityDevice17,1")
                .put("osName", "visionOS")
                .put("osVersion", "26.6.0.23O770")
                .put("hl", "en")
                .put("gl", "US")
                .put("utcOffsetMinutes", 0)
            if (visitorData.isNotEmpty()) client.put("visitorData", visitorData)
            return JSONObject()
                .put("client", client)
                .put("request", JSONObject().put("internalExperimentFlags", JSONArray()).put("useSsl", true))
                .put("user", JSONObject().put("lockedSafetyMode", false))
        }

        private fun fetchVisionVisitorData(force: Boolean = false): String {
            if (!force && visionVisitorData.isNotEmpty()) return visionVisitorData
            val json = httpPostJson(
                "$GAPIS/visitor_id?prettyPrint=false",
                VISIONOS_UA,
                mapOf("X-Goog-Api-Format-Version" to "2"),
                JSONObject().put("context", buildVisionosContext("")).toString(),
            ) ?: return ""
            val data = json.optJSONObject("responseContext")?.optString("visitorData") ?: ""
            if (data.isNotEmpty()) visionVisitorData = data
            return data
        }

        private fun visionosPlayer(videoId: String): JSONObject? {
            fun request(visitorData: String): JSONObject? {
                val body = JSONObject()
                    .put("context", buildVisionosContext(visitorData))
                    .put("videoId", videoId)
                    .put("contentCheckOk", true)
                    .put("racyCheckOk", true)
                return httpPostJson(
                    "$GAPIS/player?prettyPrint=false&t=${generateToken()}&id=${URLEncoder.encode(videoId, "UTF-8")}",
                    VISIONOS_UA,
                    mapOf("X-Goog-Api-Format-Version" to "2"),
                    body.toString(),
                )
            }

            var visitor = fetchVisionVisitorData()
            var json = request(visitor)
            if (json == null || !isPlayable(json)) {
                // Visitor tokens can go stale — refresh once and retry.
                visitor = fetchVisionVisitorData(force = true)
                if (visitor.isNotEmpty()) json = request(visitor)
            }
            return json
        }

        private fun parseDirectFormat(
            format: JSONObject,
            ua: String,
            defaultMime: String,
            durationSec: Long,
            client: String,
        ): DirectStream? {
            val url = format.optString("url")
            if (url.isEmpty()) return null
            val mime = format.optString("mimeType").ifEmpty { defaultMime }
            val bitrate = format.optLong("bitrate", format.optLong("averageBitrate", 0L))
            val itag = format.optInt("itag", 0)
            return DirectStream(url, mime, bitrate, itag, ua, durationSec, client)
        }

        private fun probeStream(url: String, ua: String, start: Long = 0L, end: Long = 127L): Boolean {
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", ua)
                .header("Accept", "*/*")
                .header("Range", "bytes=$start-$end")
                .build()
            return try {
                httpClient.newCall(req).execute().use { res ->
                    res.code == 200 || res.code == 206
                }
            } catch (_: Exception) {
                false
            }
        }

        private fun directVisionosAudio(videoId: String): DirectStream? {
            val json = visionosPlayer(videoId) ?: return null
            if (!isPlayable(json)) return null
            val adaptive = json.optJSONObject("streamingData")?.optJSONArray("adaptiveFormats") ?: return null
            val duration = json.optJSONObject("videoDetails")?.optString("lengthSeconds")?.toLongOrNull() ?: 0L
            val audio = mutableListOf<JSONObject>()
            for (i in 0 until adaptive.length()) {
                val f = adaptive.optJSONObject(i) ?: continue
                if (!f.optString("mimeType").startsWith("audio/")) continue
                if (f.optString("url").isEmpty()) continue
                audio.add(f)
            }
            if (audio.isEmpty()) return null
            // AAC/M4A (itag 140) plays everywhere on Android WebView; fall back to the
            // highest-bitrate audio-only adaptive format.
            val preferred = intArrayOf(140, 251, 139, 250, 249)
            val ordered = mutableListOf<JSONObject>()
            for (want in preferred) {
                audio.firstOrNull { it.optInt("itag") == want }?.let { ordered.add(it) }
            }
            for (f in audio.sortedByDescending { it.optLong("bitrate", 0L) }) {
                if (!ordered.contains(f)) ordered.add(f)
            }
            for (candidate in ordered) {
                val parsed = parseDirectFormat(candidate, VISIONOS_UA, "audio/mp4", duration, "innertube-visionos")
                    ?: continue
                val contentLen = candidate.optString("contentLength").toLongOrNull() ?: 0L
                val headOk = probeStream(parsed.url, parsed.ua, 0L, 127L)
                if (!headOk) continue
                // Reject PoToken-gated adaptive streams that pass byte 0 but 403 past ~1 MiB
                if (contentLen == 0L || contentLen > 1_200_000L) {
                    val deepOffset = if (contentLen > 1_600_000L) 1_572_864L else 1_048_576L
                    if (!probeStream(parsed.url, parsed.ua, deepOffset, deepOffset + 127L)) {
                        continue
                    }
                }
                return parsed
            }
            return null
        }

        private fun directMuxedStream(
            videoId: String,
            clientName: String,
            ua: String,
            clientVersion: String,
        ): DirectStream? {
            val client = JSONObject()
                .put("clientName", clientName)
                .put("clientVersion", clientVersion)
                .put("hl", "en")
                .put("gl", "US")
            if (clientName == "ANDROID_VR") {
                client
                    .put("deviceMake", "Oculus")
                    .put("deviceModel", "Quest 3")
                    .put("androidSdkVersion", 32)
                    .put("osName", "Android")
                    .put("osVersion", "12L")
            } else {
                client
                    .put("osName", "Android")
                    .put("osVersion", "13")
                    .put("userAgent", ua)
                    .put("platform", "MOBILE")
                    .put("androidSdkVersion", 36)
            }
            val body = JSONObject()
                .put("videoId", videoId)
                .put("racyCheckOk", true)
                .put("contentCheckOk", true)
                .put(
                    "playbackContext",
                    JSONObject().put(
                        "contentPlaybackContext",
                        JSONObject().put("vis", 0).put("splay", false).put("lactMilliseconds", "-1"),
                    ),
                )
                .put(
                    "context",
                    JSONObject()
                        .put("client", client)
                        .put("user", JSONObject().put("lockedSafetyMode", false))
                        .put("request", JSONObject().put("useSsl", true).put("internalExperimentFlags", JSONArray())),
                )
            val headers = mapOf(
                "Origin" to "https://www.youtube.com",
                "X-Goog-Api-Format-Version" to "2",
                "X-Youtube-Client-Name" to if (clientName == "ANDROID_VR") "28" else "3",
                "X-Youtube-Client-Version" to clientVersion,
            )
            val json = httpPostJson(
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false&alt=json",
                ua,
                headers,
                body.toString(),
            ) ?: return null
            if (!isPlayable(json)) return null
            val streamingData = json.optJSONObject("streamingData") ?: return null
            val formats = streamingData.optJSONArray("formats") ?: return null
            val duration = json.optJSONObject("videoDetails")?.optString("lengthSeconds")?.toLongOrNull() ?: 0L
            val clientLabel = "innertube-${clientName.lowercase()}"
            val all = (0 until formats.length()).mapNotNull { formats.optJSONObject(it) }
                .filter { it.optString("url").isNotEmpty() }
            if (all.isEmpty()) return null

            // Muxed progressive formats (itag 18 = 360p MP4, 22 = 720p MP4) play in a
            // single <video> element and are not PoToken-gated.
            val ordered = mutableListOf<JSONObject>()
            for (want in intArrayOf(18, 22)) {
                all.firstOrNull { it.optInt("itag") == want }?.let { ordered.add(it) }
            }
            for (f in all.sortedByDescending { it.optLong("bitrate", 0L) }) {
                if (!ordered.contains(f)) ordered.add(f)
            }
            for (candidate in ordered) {
                val parsed = parseDirectFormat(candidate, ua, "video/mp4", duration, clientLabel) ?: continue
                if (probeStream(parsed.url, parsed.ua, 0L, 127L)) {
                    return parsed
                }
            }
            return null
        }

        private fun resolveViaNewPipe(videoId: String, mode: String): DirectStream? {
            streamingPlayerUa = ""
            lastPlayerUa = ""
            val info = StreamInfo.getInfo(
                ServiceList.YouTube,
                "https://www.youtube.com/watch?v=$videoId",
            )
            val ua = streamingPlayerUa.ifEmpty { lastPlayerUa.ifEmpty { DESKTOP_UA } }
            val duration = maxOf(0L, info.duration)

            if (mode == "video") {
                val bestVideo = info.videoStreams
                    .filter { it.content.isNotEmpty() }
                    .sortedByDescending { it.height }
                    .firstOrNull { it.height in 360..720 }
                    ?: info.videoStreams.firstOrNull { it.content.isNotEmpty() }
                    ?: return null
                return DirectStream(
                    url = bestVideo.content,
                    mime = bestVideo.format?.mimeType ?: "video/mp4",
                    bitrate = bestVideo.bitrate.toLong(),
                    itag = bestVideo.itag,
                    ua = ua,
                    durationSec = duration,
                    client = "newpipe-visionos",
                )
            }

            // Prefer AAC/M4A (itag 140 / audio/mp4) for universal Android WebView playback.
            val orderedAudio = info.audioStreams
                .filter { it.content.isNotEmpty() }
                .sortedWith(
                    compareByDescending<AudioStream> {
                        it.itag == 140 || (it.format?.mimeType?.contains("mp4", ignoreCase = true) == true)
                    }.thenByDescending { it.averageBitrate }
                )
            for (cand in orderedAudio) {
                val mime = cand.format?.mimeType ?: "audio/mp4"
                if (probeStream(cand.content, ua, 0L, 127L)) {
                    return DirectStream(
                        url = cand.content,
                        mime = mime,
                        bitrate = cand.averageBitrate.toLong() * 1000L,
                        itag = cand.itag,
                        ua = ua,
                        durationSec = duration,
                        client = "newpipe-visionos",
                    )
                }
            }
            return null
        }

        private fun registerProxyStream(url: String, mime: String, ua: String = DESKTOP_UA): String {
            ensureProxyRunning()
            if (proxyPort <= 0) return url

            // Prune entries older than 2 hours
            val cutoff = System.currentTimeMillis() - 7_200_000L
            proxyEntries.entries.removeIf { it.value.createdAt < cutoff }

            val id = UUID.randomUUID().toString().replace("-", "")
            proxyEntries[id] = ProxyEntry(url = url, mime = mime, userAgent = ua)
            return "http://127.0.0.1:$proxyPort/stream?id=$id"
        }

        private fun writeSimpleResponse(out: OutputStream, statusLine: String, body: String) {
            val bytes = body.toByteArray(Charsets.UTF_8)
            val headers =
                "HTTP/1.1 $statusLine\r\n" +
                    "Content-Type: text/plain; charset=utf-8\r\n" +
                    "Content-Length: ${bytes.size}\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Connection: close\r\n\r\n"
            out.write(headers.toByteArray(Charsets.US_ASCII))
            out.write(bytes)
            out.flush()
        }

        private fun reasonPhrase(code: Int): String = when (code) {
            200 -> "OK"
            206 -> "Partial Content"
            403 -> "Forbidden"
            404 -> "Not Found"
            410 -> "Gone"
            416 -> "Range Not Satisfiable"
            429 -> "Too Many Requests"
            502 -> "Bad Gateway"
            else -> "Upstream"
        }

        private fun handleProxyClient(socket: Socket) {
            socket.use { sock ->
                try {
                    sock.soTimeout = 60_000
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream()))
                    val out = sock.getOutputStream()

                    val requestLine = reader.readLine() ?: return
                    val parts = requestLine.split(" ")
                    if (parts.size < 2) return
                    val method = parts[0]
                    val target = parts[1]

                    var rangeHeader: String? = null
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (line.isEmpty()) break
                        val colon = line.indexOf(':')
                        if (colon > 0) {
                            val name = line.substring(0, colon).trim()
                            val value = line.substring(colon + 1).trim()
                            if (name.equals("Range", ignoreCase = true)) {
                                rangeHeader = value
                            }
                        }
                    }

                    if (method.equals("OPTIONS", ignoreCase = true)) {
                        val res =
                            "HTTP/1.1 204 No Content\r\n" +
                                "Access-Control-Allow-Origin: *\r\n" +
                                "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n" +
                                "Access-Control-Allow-Headers: Range, Content-Type\r\n" +
                                "Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range, Content-Type\r\n" +
                                "Content-Length: 0\r\n" +
                                "Connection: close\r\n\r\n"
                        out.write(res.toByteArray(Charsets.US_ASCII))
                        out.flush()
                        return
                    }

                    if (!method.equals("GET", ignoreCase = true) && !method.equals("HEAD", ignoreCase = true)) {
                        writeSimpleResponse(out, "405 Method Not Allowed", "Method not allowed")
                        return
                    }

                    val idMatch = Regex("[?&]id=([A-Za-z0-9]+)").find(target)
                    val id = idMatch?.groupValues?.getOrNull(1)
                    val entry = if (id != null) proxyEntries[id] else null
                    if (entry == null) {
                        writeSimpleResponse(out, "404 Not Found", "Stream not found or expired")
                        return
                    }

                    // Local device audio file (content:// URI or file:// path)
                    if (entry.url.startsWith("content://") || entry.url.startsWith("file://")) {
                        val localUri = Uri.parse(entry.url)
                        val resolver = appContext?.contentResolver
                        if (resolver == null) {
                            writeSimpleResponse(out, "500 Internal Server Error", "App context unavailable")
                            return
                        }
                        val pfd = resolver.openAssetFileDescriptor(localUri, "r")
                        if (pfd == null) {
                            writeSimpleResponse(out, "404 Not Found", "Local audio file not found")
                            return
                        }
                        pfd.use { afd ->
                            val fileLen = afd.length
                            var startByte = 0L
                            var endByte = if (fileLen > 0) fileLen - 1 else -1L
                            var partial = false
                            if (!rangeHeader.isNullOrBlank()) {
                                val match = Regex("bytes=(\\d+)-(\\d*)").find(rangeHeader)
                                if (match != null) {
                                    startByte = match.groupValues[1].toLongOrNull() ?: 0L
                                    val endRaw = match.groupValues[2].toLongOrNull()
                                    if (endRaw != null && (fileLen <= 0 || endRaw < fileLen)) {
                                        endByte = endRaw
                                    }
                                    partial = true
                                }
                            }
                            val statusCode = if (partial && fileLen > 0) 206 else 200
                            val contentLen = if (fileLen > 0 && endByte >= startByte) endByte - startByte + 1 else -1L
                            val sb = StringBuilder()
                            sb.append("HTTP/1.1 ").append(statusCode).append(' ').append(reasonPhrase(statusCode)).append("\r\n")
                            sb.append("Content-Type: ").append(entry.mime).append("\r\n")
                            sb.append("Accept-Ranges: bytes\r\n")
                            sb.append("Access-Control-Allow-Origin: *\r\n")
                            sb.append("Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range, Content-Type\r\n")
                            if (statusCode == 206 && fileLen > 0) {
                                sb.append("Content-Range: bytes ").append(startByte).append('-').append(endByte).append('/').append(fileLen).append("\r\n")
                            }
                            if (contentLen >= 0) {
                                sb.append("Content-Length: ").append(contentLen).append("\r\n")
                            }
                            sb.append("Connection: close\r\n\r\n")
                            out.write(sb.toString().toByteArray(Charsets.US_ASCII))
                            if (!method.equals("HEAD", ignoreCase = true)) {
                                afd.createInputStream().use { ins ->
                                    if (startByte > 0) ins.skip(startByte)
                                    val buf = ByteArray(32 * 1024)
                                    var remaining = if (contentLen >= 0) contentLen else Long.MAX_VALUE
                                    while (remaining > 0) {
                                        val toRead = minOf(buf.size.toLong(), remaining).toInt()
                                        val n = ins.read(buf, 0, toRead)
                                        if (n <= 0) break
                                        out.write(buf, 0, n)
                                        if (contentLen >= 0) remaining -= n
                                    }
                                }
                            }
                            out.flush()
                        }
                        return
                    }

                    val reqBuilder = Request.Builder()
                        .url(entry.url)
                        .header("User-Agent", entry.userAgent)
                        .header("Accept", "*/*")

                    // Cap every Range span to MAX_RANGE_CHUNK so googlevideo never
                    // rejects a big seek with 403. For open-ended GET ranges (bytes=a-),
                    // stream consecutive chunks seamlessly over the same socket so <audio>
                    // never stalls every few seconds.
                    var startByte = 0L
                    var isOpenEnded = true
                    var rangeToSend = "bytes=0-${MAX_RANGE_CHUNK - 1}"
                    if (!rangeHeader.isNullOrBlank()) {
                        val match = Regex("bytes=(\\d*)-(\\d*)").find(rangeHeader)
                        if (match != null) {
                            val startRaw = match.groupValues[1]
                            val endRaw = match.groupValues[2]
                            if (startRaw.isEmpty() && endRaw.isNotEmpty()) {
                                isOpenEnded = false
                                val suffix = (endRaw.toLongOrNull() ?: MAX_RANGE_CHUNK).coerceIn(1L, MAX_RANGE_CHUNK)
                                rangeToSend = "bytes=-$suffix"
                            } else if (startRaw.isNotEmpty()) {
                                startByte = startRaw.toLongOrNull() ?: 0L
                                val endRawNum = endRaw.toLongOrNull()
                                if (endRawNum != null && endRawNum >= startByte) {
                                    isOpenEnded = false
                                    val cappedEnd = minOf(endRawNum, startByte + MAX_RANGE_CHUNK - 1)
                                    rangeToSend = "bytes=$startByte-$cappedEnd"
                                } else {
                                    isOpenEnded = true
                                    rangeToSend = "bytes=$startByte-${startByte + MAX_RANGE_CHUNK - 1}"
                                }
                            }
                        }
                    }
                    reqBuilder.header("Range", rangeToSend)

                    var nextOffset = startByte
                    var totalLen = -1L
                    var streamContinuously = false

                    httpClient.newCall(reqBuilder.build()).execute().use { up ->
                        val mappedCode = when (up.code) {
                            403, 410 -> 410
                            else -> up.code
                        }

                        if (mappedCode != 200 && mappedCode != 206) {
                            // Expired/gated streams become 410 Gone, throttling stays 429,
                            // and bad ranges become 416 — all with CORS headers so the
                            // player can react (recover or skip) instead of hanging.
                            val bodyText = when (mappedCode) {
                                410 -> "Upstream stream expired (${up.code})"
                                429 -> "Upstream stream throttled"
                                416 -> ""
                                else -> "Upstream HTTP ${up.code}"
                            }
                            val bodyBytes = bodyText.toByteArray(Charsets.UTF_8)
                            val sb = StringBuilder()
                            sb.append("HTTP/1.1 ").append(mappedCode).append(' ').append(reasonPhrase(mappedCode)).append("\r\n")
                            sb.append("Access-Control-Allow-Origin: *\r\n")
                            sb.append("Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range, Content-Type\r\n")
                            if (mappedCode == 416) {
                                val cr = up.header("Content-Range")
                                sb.append("Content-Range: ").append(if (!cr.isNullOrBlank()) cr else "bytes */*").append("\r\n")
                            }
                            sb.append("Content-Type: text/plain; charset=utf-8\r\n")
                            sb.append("Content-Length: ").append(bodyBytes.size).append("\r\n")
                            sb.append("Cache-Control: no-store\r\n")
                            sb.append("Connection: close\r\n\r\n")
                            out.write(sb.toString().toByteArray(Charsets.US_ASCII))
                            if (!method.equals("HEAD", ignoreCase = true) && bodyBytes.isNotEmpty()) {
                                out.write(bodyBytes)
                            }
                            out.flush()
                            return
                        }

                        val ct = up.header("Content-Type") ?: entry.mime
                        val cr = up.header("Content-Range")
                        val cl = up.header("Content-Length")

                        if (!cr.isNullOrBlank()) {
                            val totalMatch = Regex("bytes\\s+\\d+-\\d+/(\\d+)").find(cr)
                            totalLen = totalMatch?.groupValues?.getOrNull(1)?.toLongOrNull() ?: -1L
                        }
                        streamContinuously =
                            !method.equals("HEAD", ignoreCase = true) &&
                            isOpenEnded &&
                            totalLen > startByte + MAX_RANGE_CHUNK
                        val statusCode = if (streamContinuously || !cr.isNullOrBlank()) 206 else 200

                        val sb = StringBuilder()
                        sb.append("HTTP/1.1 ").append(statusCode).append(' ').append(reasonPhrase(statusCode)).append("\r\n")
                        sb.append("Content-Type: ").append(ct).append("\r\n")
                        sb.append("Accept-Ranges: bytes\r\n")
                        sb.append("Access-Control-Allow-Origin: *\r\n")
                        sb.append("Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range, Content-Type\r\n")
                        sb.append("Cache-Control: no-store\r\n")
                        if (streamContinuously) {
                            sb.append("Content-Range: bytes ").append(startByte).append('-').append(totalLen - 1).append('/').append(totalLen).append("\r\n")
                            sb.append("Content-Length: ").append(totalLen - startByte).append("\r\n")
                        } else {
                            if (!cr.isNullOrBlank()) sb.append("Content-Range: ").append(cr).append("\r\n")
                            if (!cl.isNullOrBlank()) sb.append("Content-Length: ").append(cl).append("\r\n")
                        }
                        sb.append("Connection: close\r\n\r\n")

                        out.write(sb.toString().toByteArray(Charsets.US_ASCII))
                        if (!method.equals("HEAD", ignoreCase = true)) {
                            up.body?.byteStream()?.use { stream ->
                                val buf = ByteArray(32 * 1024)
                                while (true) {
                                    val n = stream.read(buf)
                                    if (n <= 0) break
                                    out.write(buf, 0, n)
                                    nextOffset += n
                                }
                            }
                        }
                        out.flush()
                    }

                    while (streamContinuously && nextOffset < totalLen) {
                        val chunkEnd = minOf(totalLen - 1, nextOffset + MAX_RANGE_CHUNK - 1)
                        val nextReq = Request.Builder()
                            .url(entry.url)
                            .header("User-Agent", entry.userAgent)
                            .header("Accept", "*/*")
                            .header("Range", "bytes=$nextOffset-$chunkEnd")
                            .build()
                        var bytesThisChunk = 0L
                        var chunkSucceeded = false
                        for (attempt in 0..2) {
                            try {
                                httpClient.newCall(nextReq).execute().use { nextUp ->
                                    if (nextUp.code == 403 || nextUp.code == 410) {
                                        streamContinuously = false
                                        chunkSucceeded = false
                                    } else if (nextUp.code != 200 && nextUp.code != 206) {
                                        // transient HTTP error — retry
                                    } else {
                                        nextUp.body?.byteStream()?.use { stream ->
                                            val buf = ByteArray(32 * 1024)
                                            while (true) {
                                                val n = stream.read(buf)
                                                if (n <= 0) break
                                                out.write(buf, 0, n)
                                                nextOffset += n
                                                bytesThisChunk += n
                                            }
                                        }
                                        out.flush()
                                        chunkSucceeded = bytesThisChunk > 0L
                                    }
                                }
                                if (chunkSucceeded || !streamContinuously) break
                            } catch (_: Exception) {
                                // Only retry if no bytes from this chunk were written yet
                                if (bytesThisChunk > 0L || attempt == 2) break
                                try {
                                    Thread.sleep(350L * (attempt + 1))
                                } catch (_: InterruptedException) {
                                    break
                                }
                            }
                        }
                        if (!chunkSucceeded || bytesThisChunk <= 0L) break
                    }
                } catch (_: Exception) {
                    // client disconnected during seek/skip — normal
                }
            }
        }

        private fun extractVideoId(url: String): String {
            val regex = Regex("(?:v=|youtu\\.be/|/shorts/)([A-Za-z0-9_-]{6,20})")
            return regex.find(url)?.groupValues?.getOrNull(1) ?: ""
        }

        private fun extractPlaylistId(input: String): String {
            val trimmed = input.trim()
            val listMatch = Regex("[?&]list=([A-Za-z0-9_-]{2,128})").find(trimmed)
            if (listMatch != null) return listMatch.groupValues[1]
            return trimmed.removePrefix("VL")
        }

        private fun bestThumb(item: StreamInfoItem): String {
            val best = item.thumbnails.maxByOrNull { it.width * it.height }?.url
            val vid = extractVideoId(item.url)
            return best ?: if (vid.isNotEmpty()) "https://i.ytimg.com/vi/$vid/hqdefault.jpg" else ""
        }

        private fun streamItemToJs(item: StreamInfoItem, kind: String = "song"): JSObject? {
            val id = extractVideoId(item.url)
            if (id.isEmpty()) return null
            return JSObject().apply {
                put("id", id)
                put("title", item.name ?: "Untitled")
                put("artist", item.uploaderName ?: "YouTube")
                put("artistId", item.uploaderUrl ?: "")
                put("artwork", bestThumb(item))
                put("duration", maxOf(0L, item.duration))
                put("kind", kind)
                put("explicit", false)
            }
        }

        private fun playlistItemToJs(item: PlaylistInfoItem, kind: String): JSObject? {
            val pid = extractPlaylistId(item.url)
            if (pid.isEmpty()) return null
            val thumb = item.thumbnails.maxByOrNull { it.width * it.height }?.url ?: ""
            return JSObject().apply {
                put("id", pid)
                put("title", item.name ?: "Playlist")
                put("artist", item.uploaderName ?: "YouTube Music")
                put("artistId", item.uploaderUrl ?: "")
                put("artwork", thumb)
                put("duration", 0)
                put("kind", kind)
                put("explicit", false)
            }
        }

        private fun channelItemToJs(item: ChannelInfoItem): JSObject? {
            val cid = item.url.substringAfterLast("/").ifBlank { item.name ?: "" }
            if (cid.isEmpty()) return null
            val thumb = item.thumbnails.maxByOrNull { it.width * it.height }?.url ?: ""
            return JSObject().apply {
                put("id", cid)
                put("title", item.name ?: "Artist")
                put("artist", if (item.subscriberCount > 0) "Artist" else "YouTube Music")
                put("artistId", item.url)
                put("artwork", thumb)
                put("duration", 0)
                put("kind", "artist")
                put("explicit", false)
            }
        }

        private fun contentFiltersForType(type: String): List<String> = when (type) {
            "song" -> listOf("music_songs")
            "video" -> listOf("music_videos")
            "album" -> listOf("music_albums")
            "artist" -> listOf("music_artists")
            "playlist" -> listOf("music_playlists")
            else -> listOf("music_songs")
        }

        private fun mapSearchResults(rawItems: List<Any>, type: String, limit: Int): JSArray {
            val items = JSArray()
            var count = 0
            for (item in rawItems) {
                if (count >= limit) break
                val js = when (type) {
                    "song" -> if (item is StreamInfoItem) streamItemToJs(item, "song") else null
                    "video" -> if (item is StreamInfoItem) streamItemToJs(item, "video") else null
                    "album" -> if (item is PlaylistInfoItem) playlistItemToJs(item, "album") else null
                    "artist" -> if (item is ChannelInfoItem) channelItemToJs(item) else null
                    "playlist" -> if (item is PlaylistInfoItem) playlistItemToJs(item, "playlist") else null
                    else -> if (item is StreamInfoItem) streamItemToJs(item, "song") else null
                }
                if (js != null) {
                    items.put(js)
                    count++
                }
            }
            return items
        }
    }

    @PluginMethod
    fun search(call: PluginCall) {
        val query = call.getString("q")?.trim() ?: ""
        if (query.isEmpty()) {
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        val type = call.getString("type")?.trim()?.lowercase() ?: "song"
        val limit = (call.getInt("limit") ?: 20).coerceIn(1, 100)
        val cursor = call.getString("cursor")?.trim()

        executor.execute {
            try {
                ensureInitialized()
                val yt = ServiceList.YouTube

                if (!cursor.isNullOrEmpty()) {
                    val session = searchSessions.remove(cursor)
                    if (session == null) {
                        call.resolve(JSObject().put("items", JSArray()))
                        return@execute
                    }

                    // Switch seamlessly to standard YouTube search when music_* filter stops paginating
                    if (session.nextPage == null) {
                        if (session.usingFallback) {
                            val fbFilters = fallbackFiltersForType(session.type)
                            val fbQuery = if (session.type == "album") "${session.query} full album" else session.query
                            val fbExtractor = yt.getSearchExtractor(fbQuery, fbFilters, "")
                            fbExtractor.fetchPage()
                            val fbPage = fbExtractor.initialPage
                            val items = mapSearchResults(fbPage.items, session.type, limit)
                            val nextCursor = if (fbPage.hasNextPage() && fbPage.nextPage != null) {
                                UUID.randomUUID().toString().replace("-", "").also { id ->
                                    searchSessions[id] = SearchSession(
                                        fbExtractor,
                                        fbPage.nextPage,
                                        session.type,
                                        session.query,
                                        usingFallback = true,
                                    )
                                }
                            } else null
                            val res = JSObject().put("items", items)
                            if (nextCursor != null) res.put("cursor", nextCursor)
                            call.resolve(res)
                            return@execute
                        }
                        call.resolve(JSObject().put("items", JSArray()))
                        return@execute
                    }

                    val page = session.extractor.getPage(session.nextPage)
                    val items = mapSearchResults(page.items, session.type, limit)
                    val nextCursor = when {
                        page.hasNextPage() && page.nextPage != null -> {
                            UUID.randomUUID().toString().replace("-", "").also { id ->
                                searchSessions[id] = SearchSession(
                                    session.extractor,
                                    page.nextPage,
                                    session.type,
                                    session.query,
                                    session.usingFallback,
                                )
                            }
                        }
                        !session.usingFallback -> {
                            UUID.randomUUID().toString().replace("-", "").also { id ->
                                searchSessions[id] = SearchSession(
                                    session.extractor,
                                    null,
                                    session.type,
                                    session.query,
                                    usingFallback = true,
                                )
                            }
                        }
                        else -> null
                    }
                    val res = JSObject().put("items", items)
                    if (nextCursor != null) res.put("cursor", nextCursor)
                    call.resolve(res)
                    return@execute
                }

                // Keep session map bounded
                if (searchSessions.size > 40) searchSessions.clear()

                val filters = contentFiltersForType(type)
                var usingFallback = false
                var extractor = try {
                    yt.getSearchExtractor(query, filters, "")
                } catch (_: Exception) {
                    usingFallback = true
                    yt.getSearchExtractor(query, fallbackFiltersForType(type), "")
                }
                extractor.fetchPage()
                var page = extractor.initialPage
                var items = mapSearchResults(page.items, type, limit)

                // Fallback to standard YouTube filters if music_* filter returns empty
                if (!usingFallback && items.length() == 0) {
                    val fallbackFilter = fallbackFiltersForType(type)
                    if (fallbackFilter.isNotEmpty()) {
                        try {
                            extractor = yt.getSearchExtractor(query, fallbackFilter, "")
                            extractor.fetchPage()
                            page = extractor.initialPage
                            items = mapSearchResults(page.items, type, limit)
                            usingFallback = true
                        } catch (_: Exception) {
                            // keep original empty result
                        }
                    }
                }

                val nextCursor = when {
                    page.hasNextPage() && page.nextPage != null -> {
                        UUID.randomUUID().toString().replace("-", "").also { id ->
                            searchSessions[id] = SearchSession(extractor, page.nextPage, type, query, usingFallback)
                        }
                    }
                    !usingFallback && items.length() > 0 -> {
                        // music_* filter often stops at 20 items with hasNextPage() == false; queue unlimited standard YouTube continuation
                        UUID.randomUUID().toString().replace("-", "").also { id ->
                            searchSessions[id] = SearchSession(extractor, null, type, query, usingFallback = true)
                        }
                    }
                    else -> null
                }

                val res = JSObject().put("items", items)
                if (nextCursor != null) res.put("cursor", nextCursor)
                call.resolve(res)
            } catch (e: Exception) {
                call.reject(e.message ?: "On-device search failed", e)
            }
        }
    }

    @PluginMethod
    fun suggest(call: PluginCall) {
        val query = call.getString("q")?.trim() ?: ""
        if (query.isEmpty()) {
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        executor.execute {
            try {
                ensureInitialized()
                val list = ServiceList.YouTube.suggestionExtractor.suggestionList(query)
                val items = JSArray()
                list.take(10).forEach { items.put(it) }
                call.resolve(JSObject().put("items", items))
            } catch (_: Exception) {
                call.resolve(JSObject().put("items", JSArray()))
            }
        }
    }

    @PluginMethod
    fun resolve(call: PluginCall) {
        val videoId = call.getString("videoId")?.trim() ?: ""
        val mode = call.getString("mode") ?: "audio"
        val preferMuxed = call.getBoolean("preferMuxed") ?: false
        val excludeClients = call.getArray("excludeClients")?.toList<String>()?.toSet() ?: emptySet()
        if (videoId.isEmpty()) {
            call.reject("Missing videoId")
            return
        }

        if (videoId.startsWith("local:")) {
            executor.execute {
                try {
                    ensureProxyRunning()
                    val rawUri = videoId.removePrefix("local:")
                    val mime = "audio/mpeg"
                    val localStreamUrl = registerProxyStream(rawUri, mime, DESKTOP_UA)
                    call.resolve(JSObject().apply {
                        put("streamUrl", localStreamUrl)
                        put("mime", mime)
                        put("bitrate", 0)
                        put("itag", 0)
                        put("duration", 0)
                        put("expiresAt", System.currentTimeMillis() + 86_400_000L)
                        put("client", "local")
                    })
                } catch (e: Exception) {
                    call.reject(e.message ?: "Failed to open local audio file", e)
                }
            }
            return
        }

        executor.execute {
            try {
                ensureInitialized()
                ensureProxyRunning()

                val stream: DirectStream? = if (mode == "video") {
                    // visionOS only exposes adaptive streams (no muxed <video> format).
                    // Direct InnerTube ANDROID / ANDROID_VR clients still return muxed
                    // itag 18/22 progressive streams for most videos — try them first,
                    // then fall back to NewPipe's videoStreams.
                    (if (!excludeClients.contains("innertube-android"))
                        directMuxedStream(videoId, "ANDROID", ANDROID_UA, ANDROID_CLIENT_VERSION) else null)
                        ?: (if (!excludeClients.contains("innertube-android_vr"))
                            directMuxedStream(videoId, "ANDROID_VR", ANDROID_VR_UA, ANDROID_VR_CLIENT_VERSION) else null)
                        ?: resolveViaNewPipe(videoId, mode)
                } else if (preferMuxed) {
                    (if (!excludeClients.contains("innertube-android"))
                        directMuxedStream(videoId, "ANDROID", ANDROID_UA, ANDROID_CLIENT_VERSION) else null)
                        ?: (if (!excludeClients.contains("innertube-android_vr"))
                            directMuxedStream(videoId, "ANDROID_VR", ANDROID_VR_UA, ANDROID_VR_CLIENT_VERSION) else null)
                        ?: (if (!excludeClients.contains("innertube-visionos"))
                            directVisionosAudio(videoId) else null)
                        ?: resolveViaNewPipe(videoId, mode)
                } else {
                    (if (!excludeClients.contains("innertube-visionos"))
                        directVisionosAudio(videoId) else null)
                        ?: (if (!excludeClients.contains("innertube-android"))
                            directMuxedStream(videoId, "ANDROID", ANDROID_UA, ANDROID_CLIENT_VERSION) else null)
                        ?: (if (!excludeClients.contains("innertube-android_vr"))
                            directMuxedStream(videoId, "ANDROID_VR", ANDROID_VR_UA, ANDROID_VR_CLIENT_VERSION) else null)
                        ?: resolveViaNewPipe(videoId, mode)
                }

                if (stream == null || stream.url.isEmpty()) {
                    val hint = if (mode == "video") {
                        " Video mode may not be available for this track — try Audio Only."
                    } else {
                        ""
                    }
                    call.reject("No playable stream found for $videoId.$hint")
                    return@execute
                }

                val localStreamUrl = registerProxyStream(stream.url, stream.mime, stream.ua)

                val res = JSObject().apply {
                    put("streamUrl", localStreamUrl)
                    put("mime", stream.mime)
                    put("bitrate", stream.bitrate)
                    put("itag", stream.itag)
                    put("duration", maxOf(0L, stream.durationSec))
                    put("expiresAt", System.currentTimeMillis() + 3_600_000L)
                    put("client", stream.client)
                }
                call.resolve(res)
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to resolve stream", e)
            }
        }
    }

    @PluginMethod
    fun radio(call: PluginCall) {
        val videoId = call.getString("videoId")?.trim() ?: ""
        val limit = call.getInt("limit") ?: 20
        val excludeSet = mutableSetOf(videoId)
        call.getArray("exclude")?.toList<String>()?.forEach { excludeSet.add(it) }

        if (videoId.isEmpty()) {
            call.reject("Missing videoId")
            return
        }

        if (videoId.startsWith("local:")) {
            executor.execute {
                try {
                    ensureProxyRunning()
                    val rawUri = videoId.removePrefix("local:")
                    val mime = "audio/mpeg"
                    val localStreamUrl = registerProxyStream(rawUri, mime, DESKTOP_UA)
                    call.resolve(JSObject().apply {
                        put("streamUrl", localStreamUrl)
                        put("mime", mime)
                        put("bitrate", 0)
                        put("itag", 0)
                        put("duration", 0)
                        put("expiresAt", System.currentTimeMillis() + 86_400_000L)
                        put("client", "local")
                    })
                } catch (e: Exception) {
                    call.reject(e.message ?: "Failed to open local audio file", e)
                }
            }
            return
        }

        executor.execute {
            try {
                ensureInitialized()
                val info = StreamInfo.getInfo(
                    ServiceList.YouTube,
                    "https://www.youtube.com/watch?v=$videoId"
                )
                val items = JSArray()
                var count = 0
                for (related in info.relatedItems) {
                    if (count >= limit) break
                    if (related is StreamInfoItem) {
                        val id = extractVideoId(related.url)
                        if (id.isEmpty() || excludeSet.contains(id)) continue
                        excludeSet.add(id)
                        val js = streamItemToJs(related)
                        if (js != null) {
                            items.put(js)
                            count++
                        }
                    }
                }
                call.resolve(JSObject().apply {
                    put("seedId", videoId)
                    put("items", items)
                })
            } catch (e: Exception) {
                call.reject(e.message ?: "Radio lookup failed", e)
            }
        }
    }

    @PluginMethod
    fun playlist(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim() ?: ""
        val playlistId = extractPlaylistId(rawUrl)
        if (playlistId.isEmpty()) {
            call.reject("Invalid YouTube playlist URL or ID")
            return
        }

        executor.execute {
            try {
                ensureInitialized()
                val fullUrl = "https://www.youtube.com/playlist?list=$playlistId"
                val info = PlaylistInfo.getInfo(ServiceList.YouTube, fullUrl)
                val items = JSArray()
                val seen = mutableSetOf<String>()

                fun addItems(list: List<StreamInfoItem>) {
                    for (entry in list) {
                        if (seen.size >= 500) break
                        val id = extractVideoId(entry.url)
                        if (id.isEmpty() || !seen.add(id)) continue
                        val js = streamItemToJs(entry)
                        if (js != null) items.put(js)
                    }
                }

                addItems(info.relatedItems.filterIsInstance<StreamInfoItem>())

                var page = info.nextPage
                var pages = 0
                while (page != null && pages < 4 && seen.size < 500) {
                    val more = PlaylistInfo.getMoreItems(ServiceList.YouTube, fullUrl, page)
                    addItems(more.items.filterIsInstance<StreamInfoItem>())
                    page = more.nextPage
                    pages++
                }

                val res = JSObject().apply {
                    put("id", playlistId)
                    put("sourceUrl", fullUrl)
                    put("title", info.name ?: "YouTube Playlist")
                    put("description", info.description?.content ?: "")
                    put("author", info.uploaderName ?: "")
                    put("artwork", info.thumbnails.maxByOrNull { it.width * it.height }?.url ?: "")
                    put("trackCount", seen.size)
                    put("tracks", items)
                    put("truncated", page != null && seen.size >= 500)
                }
                call.resolve(res)
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to import playlist (make sure it is Public/Unlisted)", e)
            }
        }
    }

    @PluginMethod
    fun updateMediaNotification(call: PluginCall) {
        val title = call.getString("title") ?: "Rishify"
        val artist = call.getString("artist") ?: ""
        val album = call.getString("album") ?: "Rishify"
        val artwork = call.getString("artwork") ?: ""
        val isPlaying = call.getBoolean("isPlaying") ?: false
        val durationMs = ((call.getDouble("duration") ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L)
        val positionMs = ((call.getDouble("position") ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L)

        try {
            val intent = Intent(context, RishifyMediaService::class.java).apply {
                action = RishifyMediaService.ACTION_UPDATE
                putExtra(RishifyMediaService.EXTRA_TITLE, title)
                putExtra(RishifyMediaService.EXTRA_ARTIST, artist)
                putExtra(RishifyMediaService.EXTRA_ALBUM, album)
                putExtra(RishifyMediaService.EXTRA_ARTWORK, artwork)
                putExtra(RishifyMediaService.EXTRA_IS_PLAYING, isPlaying)
                putExtra(RishifyMediaService.EXTRA_DURATION_MS, durationMs)
                putExtra(RishifyMediaService.EXTRA_POSITION_MS, positionMs)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            call.resolve()
        } catch (_: Exception) {
            // Never crash or reject if OEM/Android 12+ blocks FGS start while backgrounded
            call.resolve()
        }
    }

    @PluginMethod
    fun clearMediaNotification(call: PluginCall) {
        try {
            val intent = Intent(context, RishifyMediaService::class.java).apply {
                action = RishifyMediaService.ACTION_STOP
            }
            context.startService(intent)
            call.resolve()
        } catch (_: Exception) {
            call.resolve()
        }
    }

    @PluginMethod
    fun saveToDownloads(call: PluginCall) {
        val rawName = call.getString("fileName")?.trim() ?: "rishify-track.m4a"
        val safeName = rawName.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "rishify-track.m4a" }
        val rawFolder = call.getString("folder")?.trim() ?: "Songs"
        val safeFolder = rawFolder.replace(Regex("[\\\\:*?\"<>|]"), "_").trim('/').ifBlank { "Songs" }
        val mime = call.getString("mime")?.substringBefore(";")?.trim()?.ifBlank { "audio/mp4" } ?: "audio/mp4"
        val base64 = call.getString("base64") ?: ""
        if (base64.isEmpty()) {
            call.reject("Missing audio data")
            return
        }

        executor.execute {
            try {
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                        put(MediaStore.MediaColumns.MIME_TYPE, mime)
                        put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$safeFolder")
                    }
                    val resolver = context.contentResolver
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Unable to create Downloads entry")
                    resolver.openOutputStream(uri)?.use { os ->
                        os.write(bytes)
                        os.flush()
                    } ?: throw IllegalStateException("Unable to open Downloads output stream")
                    call.resolve(JSObject().put("path", "Downloads/$safeFolder/$safeName"))
                } else {
                    @Suppress("DEPRECATION")
                    val dir = java.io.File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        safeFolder
                    )
                    if (!dir.exists()) dir.mkdirs()
                    val file = java.io.File(dir, safeName)
                    file.writeBytes(bytes)
                    call.resolve(JSObject().put("path", file.absolutePath))
                }
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to save file to Downloads", e)
            }
        }
    }

    @PluginMethod
    fun scanLocalAudio(call: PluginCall) {
        val perm = if (Build.VERSION.SDK_INT >= 33) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        val granted = ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            activity?.let { act ->
                ActivityCompat.requestPermissions(act, arrayOf(perm), 4108)
            }
            call.resolve(JSObject().put("items", JSArray()).put("permissionRequired", true))
            return
        }

        executor.execute {
            try {
                val items = JSArray()
                val projection = arrayOf(
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.MIME_TYPE,
                    MediaStore.Audio.Media.SIZE,
                )
                val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
                val sortOrder = "${MediaStore.Audio.Media.DATE_ADDED} DESC"
                context.contentResolver.query(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                    projection,
                    selection,
                    null,
                    sortOrder
                )?.use { cursor ->
                    val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                    val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                    val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                    val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                    val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                    val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                    val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                    var count = 0
                    while (cursor.moveToNext() && count < 500) {
                        val size = cursor.getLong(sizeCol)
                        if (size <= 0L) continue
                        val mediaId = cursor.getLong(idCol)
                        val contentUri = ContentUris.withAppendedId(
                            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                            mediaId
                        ).toString()
                        val rawTitle = cursor.getString(titleCol) ?: "Audio"
                        val rawArtist = cursor.getString(artistCol) ?: ""
                        val artist = if (rawArtist == "<unknown>") "Local File" else rawArtist.ifBlank { "Local File" }
                        val album = cursor.getString(albumCol) ?: ""
                        val durSec = (cursor.getLong(durCol) / 1000L).coerceAtLeast(0L)
                        items.put(JSObject().apply {
                            put("id", "local:$contentUri")
                            put("title", rawTitle)
                            put("artist", artist)
                            put("artistId", "local")
                            put("album", if (album == "<unknown>") "" else album)
                            put("artwork", "")
                            put("duration", durSec)
                            put("kind", "song")
                            put("mime", cursor.getString(mimeCol) ?: "audio/mpeg")
                            put("size", size)
                        })
                        count++
                    }
                }
                call.resolve(JSObject().put("items", items).put("permissionRequired", false))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to scan local audio", e)
            }
        }
    }

    @PluginMethod
    fun spotifyImport(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim() ?: ""
        val match = Regex("spotify\\.com/(?:intl-[a-z-]+/)?(playlist|album|track)/([A-Za-z0-9]+)").find(rawUrl)
        if (match == null) {
            call.reject("Invalid Spotify playlist, album, or track URL")
            return
        }
        val kind = match.groupValues[1]
        val spotifyId = match.groupValues[2]

        executor.execute {
            try {
                val embedUrl = "https://open.spotify.com/embed/$kind/$spotifyId"
                val req = Request.Builder()
                    .url(embedUrl)
                    .header("User-Agent", DESKTOP_UA)
                    .build()
                val html = httpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) throw IllegalStateException("Spotify returned HTTP ${res.code}")
                    res.body?.string() ?: ""
                }
                val nextMatch = Regex("<script id=\"__NEXT_DATA__\" type=\"application/json\">([\\s\\S]*?)</script>").find(html)
                    ?: throw IllegalStateException("Could not parse Spotify embed data")
                val nextJson = JSONObject(nextMatch.groupValues[1])
                val entity = nextJson.optJSONObject("props")
                    ?.optJSONObject("pageProps")
                    ?.optJSONObject("state")
                    ?.optJSONObject("data")
                    ?.optJSONObject("entity")
                    ?: throw IllegalStateException("Spotify entity not found (is the playlist public?)")

                val title = entity.optString("name").ifBlank { entity.optString("title").ifBlank { "Spotify Import" } }
                val tracks = JSArray()

                if (kind == "track") {
                    val artistsArr = entity.optJSONArray("artists")
                    val artist = if (artistsArr != null && artistsArr.length() > 0) {
                        (0 until artistsArr.length()).mapNotNull { artistsArr.optJSONObject(it)?.optString("name") }.joinToString(", ")
                    } else ""
                    tracks.put(JSObject().apply {
                        put("title", entity.optString("name").ifBlank { title })
                        put("artist", artist)
                        put("duration", (entity.optLong("duration", 0L) / 1000L))
                    })
                } else {
                    val trackList = entity.optJSONArray("trackList") ?: JSONArray()
                    for (i in 0 until trackList.length()) {
                        val t = trackList.optJSONObject(i) ?: continue
                        val tTitle = t.optString("title").ifBlank { t.optString("name") }
                        if (tTitle.isBlank()) continue
                        val tArtist = t.optString("subtitle").ifBlank {
                            val arts = t.optJSONArray("artists")
                            if (arts != null) (0 until arts.length()).mapNotNull { arts.optJSONObject(it)?.optString("name") }.joinToString(", ") else ""
                        }
                        tracks.put(JSObject().apply {
                            put("title", tTitle)
                            put("artist", tArtist)
                            put("duration", (t.optLong("duration", 0L) / 1000L))
                        })
                    }
                }

                call.resolve(JSObject().apply {
                    put("id", spotifyId)
                    put("kind", kind)
                    put("title", title)
                    put("tracks", tracks)
                })
            } catch (e: Exception) {
                call.reject(e.message ?: "Spotify import failed", e)
            }
        }
    }
}
