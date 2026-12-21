package com.rishify.app.plugin

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Foreground MediaStyle notification + Android MediaSession for lockscreen,
 * notification shade, and Bluetooth/headset playback controls.
 */
class RishifyMediaService : Service() {

    private var mediaSession: MediaSession? = null
    private val artExecutor = Executors.newSingleThreadExecutor()
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var wasPlayingBeforeTransientLoss = false

    @Volatile
    private var lastArtworkUrl: String = ""

    @Volatile
    private var lastBitmap: Bitmap? = null

    private var currentTitle: String = "Rishify"
    private var currentArtist: String = ""
    private var currentAlbum: String = "Rishify"
    private var currentIsPlaying: Boolean = false
    private var currentDurationMs: Long = 0L
    private var currentPositionMs: Long = 0L

    companion object {
        const val CHANNEL_ID = "rishify_playback"
        const val NOTIFICATION_ID = 4107

        const val ACTION_UPDATE = "com.rishify.app.media.UPDATE"
        const val ACTION_PLAY = "com.rishify.app.media.PLAY"
        const val ACTION_PAUSE = "com.rishify.app.media.PAUSE"
        const val ACTION_NEXT = "com.rishify.app.media.NEXT"
        const val ACTION_PREV = "com.rishify.app.media.PREV"
        const val ACTION_STOP = "com.rishify.app.media.STOP"

        const val EXTRA_TITLE = "title"
        const val EXTRA_ARTIST = "artist"
        const val EXTRA_ALBUM = "album"
        const val EXTRA_ARTWORK = "artwork"
        const val EXTRA_IS_PLAYING = "isPlaying"
        const val EXTRA_DURATION_MS = "durationMs"
        const val EXTRA_POSITION_MS = "positionMs"

        @Volatile
        var actionHandler: ((action: String, positionSec: Double?) -> Unit)? = null
    }

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                wasPlayingBeforeTransientLoss = false
                actionHandler?.invoke("pause", null)
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                if (currentIsPlaying) {
                    wasPlayingBeforeTransientLoss = true
                    actionHandler?.invoke("pause", null)
                }
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (wasPlayingBeforeTransientLoss) {
                    wasPlayingBeforeTransientLoss = false
                    actionHandler?.invoke("play", null)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Rishify::MediaWakeLock")?.apply {
            setReferenceCounted(false)
        }
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        @Suppress("DEPRECATION")
        wifiLock = wm?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Rishify::MediaWifiLock")?.apply {
            setReferenceCounted(false)
        }
        mediaSession = MediaSession(this, "RishifyMediaSession").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() {
                    actionHandler?.invoke("play", null)
                }

                override fun onPause() {
                    actionHandler?.invoke("pause", null)
                }

                override fun onSkipToNext() {
                    actionHandler?.invoke("next", null)
                }

                override fun onSkipToPrevious() {
                    actionHandler?.invoke("prev", null)
                }

                override fun onSeekTo(pos: Long) {
                    actionHandler?.invoke("seek", pos / 1000.0)
                }

                override fun onStop() {
                    actionHandler?.invoke("pause", null)
                    stopForegroundCompat()
                    stopSelf()
                }
            })
            isActive = true
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PLAY -> {
                actionHandler?.invoke("play", null)
                return START_NOT_STICKY
            }
            ACTION_PAUSE -> {
                actionHandler?.invoke("pause", null)
                return START_NOT_STICKY
            }
            ACTION_NEXT -> {
                actionHandler?.invoke("next", null)
                return START_NOT_STICKY
            }
            ACTION_PREV -> {
                actionHandler?.invoke("prev", null)
                return START_NOT_STICKY
            }
            ACTION_STOP -> {
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_UPDATE, null -> {
                if (intent != null) {
                    currentTitle = intent.getStringExtra(EXTRA_TITLE)?.ifBlank { "Rishify" } ?: "Rishify"
                    currentArtist = intent.getStringExtra(EXTRA_ARTIST) ?: ""
                    currentAlbum = intent.getStringExtra(EXTRA_ALBUM)?.ifBlank { "Rishify" } ?: "Rishify"
                    currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false)
                    currentDurationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L)
                    currentPositionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L)
                    val artworkUrl = intent.getStringExtra(EXTRA_ARTWORK) ?: ""

                    updateMediaSessionState()
                    updateLocksAndFocus(currentIsPlaying)
                    postForegroundNotification(lastBitmap)

                    if (artworkUrl.isNotBlank() && artworkUrl != lastArtworkUrl) {
                        lastArtworkUrl = artworkUrl
                        artExecutor.execute {
                            val bmp = fetchBitmap(artworkUrl)
                            if (bmp != null && lastArtworkUrl == artworkUrl) {
                                lastBitmap = bmp
                                updateMediaSessionState()
                                postForegroundNotification(bmp)
                            }
                        }
                    } else if (artworkUrl.isBlank()) {
                        lastArtworkUrl = ""
                        lastBitmap = null
                    }
                }
            }
        }
        return if (currentIsPlaying) START_STICKY else START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Keep background playback alive like Spotify when user swipes away recents while playing
        if (!currentIsPlaying) {
            stopForegroundCompat()
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        updateLocksAndFocus(false)
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null
        artExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun updateLocksAndFocus(playing: Boolean) {
        try {
            if (playing) {
                if (wakeLock?.isHeld == false) wakeLock?.acquire(4 * 60 * 60 * 1000L)
                if (wifiLock?.isHeld == false) wifiLock?.acquire()
                val am = audioManager
                if (am != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val req = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(
                                AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                    .build()
                            )
                            .setOnAudioFocusChangeListener(audioFocusListener)
                            .build()
                            .also { focusRequest = it }
                        am.requestAudioFocus(req)
                    } else {
                        @Suppress("DEPRECATION")
                        am.requestAudioFocus(audioFocusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
                    }
                }
            } else {
                if (wakeLock?.isHeld == true) wakeLock?.release()
                if (wifiLock?.isHeld == true) wifiLock?.release()
            }
        } catch (_: Exception) {
            // ignore power/audio lock errors on restricted ROMs
        }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Music Playback",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Rishify audio playback controls"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun updateMediaSessionState() {
        val session = mediaSession ?: return
        val actions =
            PlaybackState.ACTION_PLAY or
                PlaybackState.ACTION_PAUSE or
                PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or
                PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                PlaybackState.ACTION_SEEK_TO or
                PlaybackState.ACTION_STOP

        val state = PlaybackState.Builder()
            .setActions(actions)
            .setState(
                if (currentIsPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                currentPositionMs,
                if (currentIsPlaying) 1.0f else 0.0f
            )
            .build()
        session.setPlaybackState(state)

        val metaBuilder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
        if (currentDurationMs > 0L) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs)
        }
        lastBitmap?.let {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it)
        }
        session.setMetadata(metaBuilder.build())
    }

    private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, RishifyMediaService::class.java).apply { this.action = action }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getService(this, requestCode, intent, flags)
    }

    private fun postForegroundNotification(art: Bitmap?) {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentIntent = if (launchIntent != null) {
            PendingIntent.getActivity(
                this,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        } else {
            null
        }

        val prevAction = Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "Previous",
            servicePendingIntent(ACTION_PREV, 1)
        ).build()

        val playPauseAction = if (currentIsPlaying) {
            Notification.Action.Builder(
                android.R.drawable.ic_media_pause,
                "Pause",
                servicePendingIntent(ACTION_PAUSE, 2)
            ).build()
        } else {
            Notification.Action.Builder(
                android.R.drawable.ic_media_play,
                "Play",
                servicePendingIntent(ACTION_PLAY, 2)
            ).build()
        }

        val nextAction = Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "Next",
            servicePendingIntent(ACTION_NEXT, 3)
        ).build()

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val style = Notification.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2)
        mediaSession?.sessionToken?.let { style.setMediaSession(it) }

        builder
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist.ifBlank { "Rishify" })
            .setOngoing(currentIsPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(prevAction)
            .addAction(playPauseAction)
            .addAction(nextAction)
            .setStyle(style)

        if (contentIntent != null) builder.setContentIntent(contentIntent)
        if (art != null) builder.setLargeIcon(art)

        val notification = builder.build()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            // Prevent ForegroundServiceStartNotAllowedException crash on Android 12-16
        }
    }

    private fun stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    private fun fetchBitmap(urlStr: String): Bitmap? {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6000
                readTimeout = 6000
                instanceFollowRedirects = true
            }
            conn.inputStream.use { stream ->
                BitmapFactory.decodeStream(stream)
            }
        } catch (_: Exception) {
            null
        }
    }
}
