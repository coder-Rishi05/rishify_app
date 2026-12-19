package com.rishify.app.plugin

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.playlist.PlaylistInfo
import org.schabi.newpipe.extractor.stream.AudioStream
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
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
        ensureInitialized()
        ensureProxyRunning()
    }

    data class ProxyEntry(
        val url: String,
        val mime: String,
        val userAgent: String,
        val createdAt: Long = System.currentTimeMillis()
    )

    companion object {
        private const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
        private const val MAX_RANGE_CHUNK = 524_288L // 512 KiB

        @Volatile
        private var initialized = false

        @Volatile
        private var proxyPort = 0

        @Volatile
        private var proxyStarted = false

        private val proxyEntries = ConcurrentHashMap<String, ProxyEntry>()
        private val proxyExecutor = Executors.newCachedThreadPool()

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .followRedirects(true)
                .build()
        }

        private fun ensureInitialized() {
            if (initialized) return
            synchronized(this) {
                if (initialized) return
                NewPipe.init(object : Downloader() {
                    override fun execute(request: org.schabi.newpipe.extractor.downloader.Request): Response {
                        val builder = Request.Builder().url(request.url())
                        request.headers().forEach { (key, values) ->
                            values.forEach { value -> builder.addHeader(key, value) }
                        }
                        if (request.headers()["User-Agent"].isNullOrEmpty()) {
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

        private fun handleProxyClient(socket: Socket) {
            socket.use { sock ->
                try {
                    sock.soTimeout = 30_000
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
                                "Access-Control-Allow-Headers: Range\r\n" +
                                "Connection: close\r\n\r\n"
                        out.write(res.toByteArray(Charsets.US_ASCII))
                        out.flush()
                        return
                    }

                    val idMatch = Regex("[?&]id=([A-Za-z0-9]+)").find(target)
                    val id = idMatch?.groupValues?.getOrNull(1)
                    val entry = if (id != null) proxyEntries[id] else null
                    if (entry == null) {
                        writeSimpleResponse(out, "404 Not Found", "Stream not found or expired")
                        return
                    }

                    val reqBuilder = Request.Builder()
                        .url(entry.url)
                        .header("User-Agent", entry.userAgent)
                        .header("Accept", "*/*")

                    if (!rangeHeader.isNullOrBlank()) {
                        // Cap open-ended or huge Range spans so googlevideo never rejects with 403
                        val match = Regex("bytes=(\\d+)-(\\d*)").find(rangeHeader)
                        if (match != null) {
                            val start = match.groupValues[1].toLongOrNull() ?: 0L
                            val endRaw = match.groupValues[2].toLongOrNull()
                            val cappedEnd = if (endRaw != null && endRaw >= start) {
                                minOf(endRaw, start + MAX_RANGE_CHUNK - 1)
                            } else {
                                start + MAX_RANGE_CHUNK - 1
                            }
                            reqBuilder.header("Range", "bytes=$start-$cappedEnd")
                        } else {
                            reqBuilder.header("Range", rangeHeader)
                        }
                    } else {
                        reqBuilder.header("Range", "bytes=0-${MAX_RANGE_CHUNK - 1}")
                    }

                    httpClient.newCall(reqBuilder.build()).execute().use { up ->
                        val statusText = when (up.code) {
                            200 -> "200 OK"
                            206 -> "206 Partial Content"
                            416 -> "416 Range Not Satisfiable"
                            else -> "${up.code} ${up.message.ifBlank { "Upstream" }}"
                        }
                        val ct = up.header("Content-Type") ?: entry.mime
                        val cr = up.header("Content-Range")
                        val cl = up.header("Content-Length")

                        val sb = StringBuilder()
                        sb.append("HTTP/1.1 ").append(statusText).append("\r\n")
                        sb.append("Content-Type: ").append(ct).append("\r\n")
                        sb.append("Accept-Ranges: bytes\r\n")
                        sb.append("Access-Control-Allow-Origin: *\r\n")
                        if (!cr.isNullOrBlank()) sb.append("Content-Range: ").append(cr).append("\r\n")
                        if (!cl.isNullOrBlank()) sb.append("Content-Length: ").append(cl).append("\r\n")
                        sb.append("Connection: close\r\n\r\n")

                        out.write(sb.toString().toByteArray(Charsets.US_ASCII))
                        if (!method.equals("HEAD", ignoreCase = true)) {
                            up.body?.byteStream()?.use { stream ->
                                val buf = ByteArray(16 * 1024)
                                while (true) {
                                    val n = stream.read(buf)
                                    if (n <= 0) break
                                    out.write(buf, 0, n)
                                }
                            }
                        }
                        out.flush()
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

        private fun streamItemToJs(item: StreamInfoItem): JSObject? {
            val id = extractVideoId(item.url)
            if (id.isEmpty()) return null
            return JSObject().apply {
                put("id", id)
                put("title", item.name ?: "Untitled")
                put("artist", item.uploaderName ?: "YouTube")
                put("artistId", item.uploaderUrl ?: "")
                put("artwork", bestThumb(item))
                put("duration", maxOf(0L, item.duration))
                put("kind", "song")
                put("explicit", false)
            }
        }
    }

    @PluginMethod
    fun search(call: PluginCall) {
        val query = call.getString("q")?.trim() ?: ""
        if (query.isEmpty()) {
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        val limit = call.getInt("limit") ?: 25

        executor.execute {
            try {
                ensureInitialized()
                val yt = ServiceList.YouTube
                val extractor = yt.getSearchExtractor(query)
                extractor.fetchPage()

                val items = JSArray()
                var count = 0
                for (item in extractor.initialPage.items) {
                    if (count >= limit) break
                    if (item is StreamInfoItem) {
                        val js = streamItemToJs(item)
                        if (js != null) {
                            items.put(js)
                            count++
                        }
                    }
                }
                call.resolve(JSObject().put("items", items))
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
        if (videoId.isEmpty()) {
            call.reject("Missing videoId")
            return
        }

        executor.execute {
            try {
                ensureInitialized()
                ensureProxyRunning()
                val info = StreamInfo.getInfo(
                    ServiceList.YouTube,
                    "https://www.youtube.com/watch?v=$videoId"
                )

                var upstreamUrl = ""
                var mime = "audio/mp4"
                var bitrate = 0
                var itag = 0

                if (mode == "video") {
                    val bestVideo = info.videoStreams
                        .filter { it.content.isNotEmpty() }
                        .sortedByDescending { it.height }
                        .firstOrNull { it.height in 360..720 }
                        ?: info.videoStreams.firstOrNull { it.content.isNotEmpty() }
                    if (bestVideo != null) {
                        upstreamUrl = bestVideo.content
                        mime = bestVideo.format?.mimeType ?: "video/mp4"
                        bitrate = bestVideo.bitrate
                        itag = bestVideo.itag
                    }
                } else {
                    // Prefer AAC/M4A (itag 140 / audio/mp4) for universal Android WebView playback
                    val bestAudio = info.audioStreams
                        .filter { it.content.isNotEmpty() }
                        .sortedWith(
                            compareByDescending<AudioStream> {
                                it.itag == 140 || (it.format?.mimeType?.contains("mp4", ignoreCase = true) == true)
                            }.thenByDescending { it.averageBitrate }
                        )
                        .firstOrNull()
                    if (bestAudio != null) {
                        upstreamUrl = bestAudio.content
                        mime = bestAudio.format?.mimeType ?: "audio/mp4"
                        bitrate = bestAudio.averageBitrate * 1000
                        itag = bestAudio.itag
                    } else {
                        val fallbackMuxed = info.videoStreams
                            .filter { it.content.isNotEmpty() }
                            .sortedByDescending { it.itag == 18 }
                            .firstOrNull()
                        if (fallbackMuxed != null) {
                            upstreamUrl = fallbackMuxed.content
                            mime = fallbackMuxed.format?.mimeType ?: "video/mp4"
                            bitrate = fallbackMuxed.bitrate
                            itag = fallbackMuxed.itag
                        }
                    }
                }

                if (upstreamUrl.isEmpty()) {
                    call.reject("No playable stream found for $videoId")
                    return@execute
                }

                val localStreamUrl = registerProxyStream(upstreamUrl, mime, DESKTOP_UA)

                val res = JSObject().apply {
                    put("streamUrl", localStreamUrl)
                    put("mime", mime)
                    put("bitrate", bitrate)
                    put("itag", itag)
                    put("duration", maxOf(0L, info.duration))
                    put("expiresAt", System.currentTimeMillis() + 3_600_000L)
                    put("client", "newpipe-loopback")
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
}
