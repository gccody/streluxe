package expo.modules.streluxeplayer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import java.net.URL
import kotlin.concurrent.thread

/** The player as the rest of the phone sees it: media keys, headphones, and who may make sound. */
internal class SystemSession(private val context: Context, private val onAction: (String, Double) -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private val audio = context.getSystemService(AudioManager::class.java)
  private var focused = false
  private var resumeOnFocus = false
  private var artwork: String? = null

  private val session = MediaSession(context, "Streluxe").apply {
    setCallback(object : MediaSession.Callback() {
      override fun onPlay() = onAction("play", 0.0)
      override fun onPause() = onAction("pause", 0.0)
      override fun onStop() = onAction("pause", 0.0)
      override fun onFastForward() = onAction("forward", 0.0)
      override fun onRewind() = onAction("back", 0.0)
      override fun onSkipToNext() = onAction("next", 0.0)
      override fun onSeekTo(pos: Long) = onAction("seek", pos / 1000.0)
    }, main)
  }

  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
    .setAudioAttributes(
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build(),
    )
    .setWillPauseWhenDucked(true)
    .setOnAudioFocusChangeListener({ change ->
      when (change) {
        AudioManager.AUDIOFOCUS_LOSS -> {
          focused = false
          resumeOnFocus = false
          onAction("pause", 0.0)
        }
        // A call or a spoken direction: wait for it, then go on.
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          val before = playing
          onAction("pause", 0.0)
          resumeOnFocus = before
        }
        AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnFocus) {
          resumeOnFocus = false
          onAction("play", 0.0)
        }
      }
    }, main)
    .build()

  /** Headphones pulled out: don't carry on through the speaker. */
  private val noisy = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = onAction("pause", 0.0)
  }

  private var playing = false

  init {
    ContextCompat.registerReceiver(
      context, noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  /** Someone wants it paused: whatever interrupts or ends after this doesn't start it again. */
  fun rest() {
    resumeOnFocus = false
  }

  /** Ask before making sound; the answer is no during a phone call. */
  fun requestFocus(): Boolean {
    if (!focused) focused = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    return focused
  }

  fun describe(source: Source, duration: Double) {
    val metadata = MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, source.title)
      .putString(MediaMetadata.METADATA_KEY_ARTIST, source.subtitle)
      .putLong(MediaMetadata.METADATA_KEY_DURATION, (duration * 1000).toLong())
    session.setMetadata(metadata.build())
    artwork = source.artwork
    val url = source.artwork ?: return
    thread(name = "player-artwork") {
      val picture = runCatching { URL(url).openStream().use(BitmapFactory::decodeStream) }.getOrNull()
      main.post {
        if (picture == null || artwork != url || !session.isActive) return@post
        session.setMetadata(metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, picture).build())
      }
    }
  }

  fun update(playing: Boolean, buffering: Boolean, position: Double, speed: Double) {
    this.playing = playing
    if (playing) resumeOnFocus = false
    val state = when {
      !playing -> PlaybackState.STATE_PAUSED
      buffering -> PlaybackState.STATE_BUFFERING
      else -> PlaybackState.STATE_PLAYING
    }
    session.setPlaybackState(
      PlaybackState.Builder()
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND or
            PlaybackState.ACTION_SKIP_TO_NEXT,
        )
        .setState(state, (position * 1000).toLong(), if (playing && !buffering) speed.toFloat() else 0f)
        .build(),
    )
    session.isActive = true
  }

  fun release() {
    context.unregisterReceiver(noisy)
    audio.abandonAudioFocusRequest(focus)
    artwork = null
    session.isActive = false
    session.release()
  }
}
