package expo.modules.streluxeplayer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder

/** Expo downloads run in this process. Keep it in the foreground during user-started transfers. */
class DownloadService : Service() {
  companion object {
    private const val CHANNEL = "offline-video"

    fun setActive(context: Context, active: Boolean): Boolean {
      val intent = Intent(context, DownloadService::class.java)
      return runCatching {
        if (active) context.startForegroundService(intent) != null else context.stopService(intent)
      }.getOrDefault(false)
    }
  }

  override fun onCreate() {
    super.onCreate()
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW)
    )
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle("Downloading video")
      .setContentText("Manage in Streluxe settings")
      .setOngoing(true)
      .setProgress(0, 0, true)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      notification.setContentIntent(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE))
    }
    startForeground(4101, notification.build())
  }

  override fun onBind(intent: Intent?): IBinder? = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()
}
