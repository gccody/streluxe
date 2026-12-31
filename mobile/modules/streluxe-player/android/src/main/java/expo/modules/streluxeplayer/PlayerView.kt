package expo.modules.streluxeplayer

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import dev.jdtech.mpv.MPVLib
import dev.jdtech.mpv.MPVLib.MpvEvent
import dev.jdtech.mpv.MPVLib.MpvFormat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.max

/**
 * The picture. mpv does the work: it opens the container, decodes in hardware where the phone can and
 * in software where it can't, and draws the subtitles. Everything here runs on the main thread, except
 * mpv's own callbacks, which are passed on to it, and what is asked of mpv, which has a thread to itself.
 */
@SuppressLint("ViewConstructor")
class PlayerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onReady by EventDispatcher()
  private val onProgress by EventDispatcher()
  private val onStatus by EventDispatcher()
  private val onTracks by EventDispatcher()
  private val onEnd by EventDispatcher()
  private val onFail by EventDispatcher()
  private val onPictureInPicture by EventDispatcher()
  private val onRemote by EventDispatcher()

  private val main = Handler(Looper.getMainLooper())
  private val surface = SurfaceView(context)
  private val activity = appContext.throwingActivity as ComponentActivity

  private val mpv: MPVLib = checkNotNull(MPVLib.create(context.applicationContext)) { "mpv could not start" }
  /**
   * mpv answers when it gets round to it, and a decoder that hangs keeps it from answering at all.
   * That may stop the film, but never the app: the main thread doesn't wait here.
   */
  private val desk = Executors.newSingleThreadExecutor { Thread(it, "player") }
  private val pip = PictureInPicture(context) { act(it, 0.0) }
  private val session = SystemSession(context.applicationContext, ::act)

  private var source: Source? = null
  /** Waits for a surface to draw on. */
  private var pending: Source? = null
  /** mpv has begun with the current source: whatever it said before that was about an earlier one. */
  private var started = false
  private var ready = false
  private var hasSurface = false
  /** The video track to go on with once there is a surface again. Only touched on `desk`. */
  private var resting: String? = null
  private var released = false

  private var paused = true
  private var waiting = false
  private var seeking = false
  private var ended = false
  private var speed = 1.0
  private var width = 0
  private var height = 0
  /** As of the last time mpv was asked, in seconds. */
  private var position = 0.0
  private var duration = 0.0
  private var buffered = 0.0
  /** Counts the jumps, so an answer from before one doesn't move the position back. */
  private var jumps = 0
  private var lastError = ""

  /** Holds the picture above the rest of the app while that is shrunk to a small window. */
  private var window: FrameLayout? = null

  override val shouldUseAndroidLayout = true

  init {
    setBackgroundColor(Color.BLACK)
    configure()
    surface.holder.addCallback(object : SurfaceHolder.Callback {
      override fun surfaceCreated(holder: SurfaceHolder) = attach(holder)
      override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        ask { setPropertyString("android-surface-size", "${width}x$height") }
      }
      override fun surfaceDestroyed(holder: SurfaceHolder) = detach()
    })
    addView(surface, LayoutParams(MATCH_PARENT, MATCH_PARENT))
    active = this
  }

  private fun configure() {
    val options = mapOf(
      "config" to "no",
      "vo" to "gpu",
      "gpu-context" to "android",
      "opengl-es" to "yes",
      "hwdec" to "mediacodec,mediacodec-copy",
      "hwdec-codecs" to "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1",
      "ao" to "audiotrack,opensles",
      // Ask for what the output can do, so surround sound is mixed down properly.
      "audio-channels" to "auto-safe",
      "force-window" to "no",
      "idle" to "yes",
      "keep-open" to "yes",
      "input-default-bindings" to "no",
      "osc" to "no",
      "osd-level" to "0",
      "ytdl" to "no",
      "load-scripts" to "no",
      "tls-verify" to "yes",
      "tls-ca-file" to TrustStore.path(context),
      "cookies" to "yes",
      "network-timeout" to "20",
      "cache" to "yes",
      "demuxer-max-bytes" to "96MiB",
      "demuxer-max-back-bytes" to "32MiB",
      "demuxer-readahead-secs" to "60",
      // The proxy's segment addresses have no file extension to recognise them by.
      "demuxer-lavf-o" to "extension_picky=0,allowed_extensions=ALL",
      // List every size an HLS stream comes in; choosing one then doesn't start the stream over.
      "flatten-editions" to "yes",
      "sid" to "no",
      "sub-font-size" to "46",
      "sub-border-size" to "2.4",
    )
    for ((name, value) in options) mpv.setOptionString(name, value)
    mpv.init()
    // For looking into a problem: adb shell setprop log.tag.StreluxePlayer VERBOSE
    mpv.requestLogMessages(if (Log.isLoggable("StreluxePlayer", Log.VERBOSE)) "v" else "error")
    mpv.addLogObserver(object : MPVLib.LogObserver {
      override fun logMessage(prefix: String, level: Int, text: String) {
        if (level <= LOG_ERROR) main.post { lastError = "$prefix: ${text.trim()}" }
      }
    })
    mpv.addObserver(object : MPVLib.EventObserver {
      override fun event(eventId: Int) {
        // Asked here and now: a file that can't be opened is gone again by the time the main thread looks.
        val path = if (eventId == MpvEvent.MPV_EVENT_START_FILE) mpv.getPropertyString("path") else null
        main.post { if (!released) heard(eventId, path) }
      }
      override fun eventEndFile(reason: Int, error: Int) {
        main.post { if (!released) stopped(reason) }
      }
      override fun eventProperty(property: String, value: Boolean) {
        main.post { if (!released) changed(property, value) }
      }
      override fun eventProperty(property: String, value: Long) {
        main.post { if (!released) resized(property, value.toInt()) }
      }
      override fun eventProperty(property: String, value: String) {
        main.post { if (!released && property == "track-list" && ready && hasSurface) tellTracks(value) }
      }
    })
    for (name in listOf("pause", "paused-for-cache", "seeking", "eof-reached")) {
      mpv.observeProperty(name, MpvFormat.MPV_FORMAT_FLAG)
    }
    for (name in listOf("dwidth", "dheight")) mpv.observeProperty(name, MpvFormat.MPV_FORMAT_INT64)
    mpv.observeProperty("track-list", MpvFormat.MPV_FORMAT_STRING)
  }

  private fun ask(work: MPVLib.() -> Unit) {
    if (!released) desk.execute { mpv.work() }
  }

  /** Finds out how far along the film is, then does the rest. */
  private fun look(then: () -> Unit) {
    val before = jumps
    ask {
      val at = getPropertyDouble("time-pos")
      val length = getPropertyDouble("duration") ?: 0.0
      val loaded = getPropertyDouble("demuxer-cache-time") ?: 0.0
      main.post {
        if (released) return@post
        if (before == jumps) {
          if (at != null) position = at
          duration = length
          buffered = loaded
        }
        then()
      }
    }
  }

  private fun jump(seconds: Double) {
    jumps++
    position = max(0.0, seconds)
  }

  // ---------- Surface ----------

  private fun attach(holder: SurfaceHolder) {
    if (released) return
    active = this
    hasSurface = true
    val target = holder.surface
    ask {
      attachSurface(target)
      setOptionString("force-window", "yes")
      setPropertyString("vo", "gpu")
      resting?.let { setPropertyString("vid", it) }
      resting = null
    }
    pending?.let(::open)
  }

  /**
   * The video track is switched off first. If only its output goes, mpv starts a new decoder and seeks at
   * once, and MediaCodec forgets how the video is encoded when it is flushed before its first picture:
   * nothing comes out of it any more. This way the sound also carries on in between.
   */
  private fun detach() {
    hasSurface = false
    if (released) return
    val done = CountDownLatch(1)
    ask {
      val silent = getPropertyString("current-tracks/audio/id") == null
      val place = getPropertyDouble("time-pos")
      resting = getPropertyString("vid")
      setPropertyString("vid", "no")
      // Without sound to go by, mpv loses its place too.
      if (silent && place != null) command(arrayOf("seek", place.toString(), "absolute"))
      setPropertyString("vo", "null")
      setPropertyString("force-window", "no")
      detachSurface()
      done.countDown()
    }
    // The surface goes when this returns, so mpv gets a moment to let go of it. Drawing on it later only fails.
    done.await(SURFACE_PATIENCE, TimeUnit.MILLISECONDS)
  }

  // ---------- Commands ----------

  fun load(next: Source) {
    source = next
    started = false
    ready = false
    ended = false
    waiting = false
    seeking = false
    speed = next.speed
    lastError = ""
    jump(next.startAt)
    duration = 0.0
    buffered = 0.0
    session.describe(next, 0.0)
    if (hasSurface) open(next) else pending = next
  }

  private fun open(next: Source) {
    pending = null
    val allowed = session.requestFocus()
    ask {
      resting = null
      setPropertyString("cookies-file", next.cookie?.let(::cookieFile) ?: "")
      setPropertyString("aid", "auto")
      setPropertyString("vid", "auto")
      setPropertyString("sid", "no")
      setPropertyDouble("speed", next.speed)
      setPropertyBoolean("pause", !allowed)
      command(arrayOf("loadfile", next.uri, "replace", "-1", "start=${max(0.0, next.startAt)}"))
    }
  }

  /** mpv reads cookies from a file, but one in memory will do: the session doesn't belong on the disk. */
  private fun cookieFile(cookie: Cookie): String {
    val secure = if (cookie.secure) "TRUE" else "FALSE"
    return "memory://" + listOf(cookie.host, "FALSE", "/", secure, "0", cookie.name, cookie.value).joinToString("\t")
  }

  fun stop() {
    pending = null
    source = null
    started = false
    ready = false
    ask { command(arrayOf("stop")) }
    refresh()
  }

  fun play() {
    if (!session.requestFocus()) return
    if (ended) seek(0.0)
    ask { setPropertyBoolean("pause", false) }
  }

  fun pause() {
    session.rest()
    ask { setPropertyBoolean("pause", true) }
  }

  fun seek(seconds: Double) {
    if (!ready) return
    jump(seconds)
    val target = position.toString()
    ask { command(arrayOf("seek", target, "absolute")) }
    progress()
  }

  fun setSpeed(value: Double) {
    speed = value
    ask { setPropertyDouble("speed", value) }
    refresh()
  }

  fun selectTrack(type: String, id: Int) {
    val property = when (type) {
      "audio" -> "aid"
      "sub" -> "sid"
      "video" -> "vid"
      else -> return
    }
    val value = if (id > 0) id.toString() else "no"
    ask { if (type == "video" && resting != null) resting = value else setPropertyString(property, value) }
  }

  fun addSubtitle(attempt: Int, path: String, label: String, language: String) {
    if (source?.id != attempt || !ready) return
    ask { command(arrayOf("sub-add", path, "select", label, language)) }
  }

  fun setSubtitleScale(scale: Double) = ask { setPropertyDouble("sub-scale", scale) }

  fun setFill(fill: Boolean) = ask { setPropertyDouble("panscan", if (fill) 1.0 else 0.0) }

  private fun act(action: String, value: Double) {
    if (released) return
    when (action) {
      "play" -> play()
      "pause" -> pause()
      "back" -> seek(position - 10)
      "forward" -> seek(position + 10)
      "seek" -> seek(value)
      else -> onRemote(mapOf("action" to action))
    }
  }

  // ---------- What mpv tells us ----------

  private fun heard(event: Int, path: String?) {
    when (event) {
      MpvEvent.MPV_EVENT_START_FILE -> {
        if (source != null && (path == null || path == source?.uri)) started = true
      }
      // The first picture is there, or playback goes on after a seek.
      MpvEvent.MPV_EVENT_PLAYBACK_RESTART -> {
        if (!started) return
        if (ready) look { refresh(); progress() } else begin()
      }
    }
  }

  private fun begin() {
    val current = source ?: return
    ask {
      val facts = mapOf(
        "container" to (getPropertyString("file-format") ?: ""),
        "videoCodec" to (getPropertyString("video-codec") ?: ""),
        "audioCodec" to (getPropertyString("audio-codec") ?: ""),
        "decoder" to (getPropertyString("hwdec-current") ?: "no"),
        "tracks" to (getPropertyString("track-list") ?: ""),
      )
      main.post {
        look {
          if (ready || !started || source !== current) return@look
          ready = true
          session.describe(current, duration)
          onReady(
            facts + mapOf(
              "id" to attempt, "duration" to duration, "position" to position, "width" to width, "height" to height,
            ),
          )
          refresh()
          main.removeCallbacks(ticker)
          ticker.run()
        }
      }
    }
  }

  private fun stopped(reason: Int) {
    if (!started || reason != END_ERROR && reason != END_EOF) return
    started = false
    ready = false
    onFail(mapOf("id" to attempt, "message" to lastError))
    refresh()
  }

  private fun changed(property: String, value: Boolean) {
    when (property) {
      "pause" -> {
        paused = value
        // The phone's own controls show where exactly it stopped.
        if (ready) look { refresh(); progress() }
      }
      "paused-for-cache" -> waiting = value
      "seeking" -> seeking = value
      "eof-reached" -> if (value) return confirmEnd() else ended = false
    }
    refresh()
  }

  /** A silent film also counts as over while its picture is moving to another surface. */
  private fun confirmEnd() {
    val id = attempt
    ask {
      if (resting != null || getPropertyBoolean("eof-reached") != true) return@ask
      main.post {
        look {
          if (id != attempt || ended || !ready) return@look
          ended = true
          onEnd(mapOf("id" to id, "position" to position, "duration" to duration))
          refresh()
        }
      }
    }
  }

  private fun resized(property: String, value: Int) {
    if (property == "dwidth") width = value else height = value
    refresh()
  }

  private fun tellTracks(tracks: String) = onTracks(mapOf("id" to attempt, "tracks" to tracks))

  private val attempt get() = source?.id ?: 0
  private val playing get() = ready && !paused && !ended

  /** Everyone who shows whether it's playing: the app, the phone, and the small window. */
  private fun refresh() {
    surface.keepScreenOn = playing
    session.update(playing, waiting || seeking, position, speed)
    if (active === this && PictureInPicture.isSupported(context)) activity.setPictureInPictureParams(pipParams())
    if (source == null) return
    onStatus(
      mapOf(
        "id" to attempt, "paused" to paused, "buffering" to (ready && (waiting || seeking)), "ended" to ended,
        "width" to width, "height" to height,
      ),
    )
  }

  private fun progress() {
    if (!ready) return
    onProgress(mapOf("id" to attempt, "position" to position, "duration" to duration, "buffered" to buffered))
  }

  private val ticker = object : Runnable {
    override fun run() {
      if (released || !ready) return
      look {
        progress()
        main.removeCallbacks(this)
        if (ready) main.postDelayed(this, 500)
      }
    }
  }

  // ---------- Picture in Picture ----------

  private fun pipParams() = pip.params(width, height, pictureBounds(), playing, automatic = true)

  /** Where the picture itself is on screen, so the system can shrink it from there. */
  private fun pictureBounds(): Rect? {
    val bounds = Rect()
    if (window != null || !surface.getGlobalVisibleRect(bounds) || width <= 0 || height <= 0) return null
    val scale = minOf(bounds.width().toDouble() / width, bounds.height().toDouble() / height)
    bounds.inset(
      ((bounds.width() - width * scale) / 2).toInt(), ((bounds.height() - height * scale) / 2).toInt(),
    )
    return bounds.takeIf { !it.isEmpty }
  }

  fun enterPictureInPicture(): Boolean {
    if (!ready || !PictureInPicture.isSupported(context)) return false
    return PictureInPicture.enter(activity, pipParams())
  }

  /** The Home button. From Android 12 on the system does this by itself. */
  fun leaving() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && playing) enterPictureInPicture()
  }

  private val pipListener = Consumer<PictureInPictureModeChangedInfo> { info ->
    if (active !== this) return@Consumer
    if (info.isInPictureInPictureMode) {
      lift()
    } else {
      lower()
      // Closed with its cross rather than opened up again: the app isn't on screen any more.
      if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) pause()
    }
    onPictureInPicture(mapOf("active" to info.isInPictureInPictureMode))
    refresh()
  }

  /**
   * React Native stops drawing while the app isn't in front, and in a small window it never is.
   * So the picture is moved over everything else right here, without waiting for JavaScript.
   */
  private fun lift() {
    if (window != null) return
    val root = activity.findViewById<ViewGroup>(android.R.id.content)
    removeView(surface)
    window = FrameLayout(context).also {
      it.setBackgroundColor(Color.BLACK)
      it.addView(surface, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
      root.addView(it, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }
  }

  private fun lower() {
    val from = window ?: return
    window = null
    from.removeView(surface)
    (from.parent as? ViewGroup)?.removeView(from)
    if (!released) addView(surface, LayoutParams(MATCH_PARENT, MATCH_PARENT))
  }

  /** Out of sight without a small window: the film waits. */
  private val lifecycle = object : DefaultLifecycleObserver {
    override fun onStop(owner: LifecycleOwner) {
      if (!released) pause()
    }
  }

  init {
    activity.addOnPictureInPictureModeChangedListener(pipListener)
    activity.lifecycle.addObserver(lifecycle)
  }

  fun release() {
    if (released) return
    ready = false
    source = null
    if (active === this) active = null
    main.removeCallbacksAndMessages(null)
    activity.removeOnPictureInPictureModeChangedListener(pipListener)
    activity.lifecycle.removeObserver(lifecycle)
    // Leaving the app from another page mustn't open a small window any more.
    if (PictureInPicture.isSupported(context)) {
      activity.setPictureInPictureParams(pip.params(0, 0, null, playing = false, automatic = false))
    }
    pip.release()
    session.release()
    if (hasSurface) detach()
    released = true
    lower()
    // Ending connections can take a moment, and the page doesn't wait for it.
    desk.execute { mpv.destroy() }
    desk.shutdown()
  }

  companion object {
    private const val END_EOF = 0
    private const val END_ERROR = 4
    private const val LOG_ERROR = 20
    private const val SURFACE_PATIENCE = 500L

    /** The one on screen. A link opened during a film can put a second page, and player, over the first. */
    var active: PlayerView? = null
      private set
  }
}
