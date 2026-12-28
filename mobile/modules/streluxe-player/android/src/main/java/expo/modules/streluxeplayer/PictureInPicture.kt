package expo.modules.streluxeplayer

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import androidx.core.content.ContextCompat

/** What the small window looks like, and the buttons on it. */
internal class PictureInPicture(private val context: Context, private val onAction: (String) -> Unit) {
  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      intent.getStringExtra(EXTRA)?.let(onAction)
    }
  }

  init {
    ContextCompat.registerReceiver(context, receiver, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  fun release() = context.unregisterReceiver(receiver)

  fun params(width: Int, height: Int, bounds: Rect?, playing: Boolean, automatic: Boolean): PictureInPictureParams {
    val builder = PictureInPictureParams.Builder()
      .setAspectRatio(aspect(width, height))
      .setActions(
        listOf(
          action("back", "Back 10 seconds", R.drawable.player_back),
          if (playing) action("pause", "Pause", R.drawable.player_pause)
          else action("play", "Play", R.drawable.player_play),
          action("forward", "Forward 10 seconds", R.drawable.player_forward),
        ),
      )
    if (bounds != null) builder.setSourceRectHint(bounds)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setAutoEnterEnabled(automatic && playing).setSeamlessResizeEnabled(true)
    }
    return builder.build()
  }

  private fun action(name: String, label: String, icon: Int): RemoteAction {
    val intent = Intent(ACTION).setPackage(context.packageName).putExtra(EXTRA, name)
    val pending = PendingIntent.getBroadcast(
      context, name.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    return RemoteAction(Icon.createWithResource(context, icon), label, label, pending)
  }

  /** Android refuses windows narrower or wider than this. */
  private fun aspect(width: Int, height: Int): Rational {
    if (width <= 0 || height <= 0) return Rational(16, 9)
    val ratio = width.toDouble() / height
    return when {
      ratio > 2.39 -> Rational(239, 100)
      ratio < 0.42 -> Rational(42, 100)
      else -> Rational(width, height)
    }
  }

  companion object {
    private const val ACTION = "expo.modules.streluxeplayer.PIP"
    private const val EXTRA = "action"

    fun isSupported(context: Context?): Boolean =
      context?.packageManager?.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) == true

    fun enter(activity: Activity, params: PictureInPictureParams): Boolean = try {
      activity.enterPictureInPictureMode(params)
    } catch (_: IllegalStateException) {
      false // Switched off for this app in the system settings, or not possible right now.
    }
  }
}
