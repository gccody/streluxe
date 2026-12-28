package expo.modules.streluxeplayer

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.KeyEvent
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/** A separate Leanback entry point in the same APK. The site handles remote
 * focus and playback, and its cookies stay in the system WebView store. */
class TvActivity : Activity() {
  private var browser: WebView? = null

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val prefs = getSharedPreferences("television", MODE_PRIVATE)
    val panel = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.BLACK)
    }
    val width = (460 * resources.displayMetrics.density).toInt()
    panel.addView(TextView(this).apply {
      text = "STRELUXE"
      textSize = 34f
      gravity = Gravity.CENTER
      setTextColor(Color.rgb(230, 20, 35))
      setPadding(0, 0, 0, 36)
    })
    val site = EditText(this).apply {
      hint = "https://your-site.example"
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
      setSingleLine()
      setText(prefs.getString("origin", ""))
    }
    panel.addView(site, width, LinearLayout.LayoutParams.WRAP_CONTENT)
    val open = Button(this).apply {
      text = "Open Streluxe"
      setOnClickListener {
        val address = site.text.toString().trim().trimEnd('/')
        val origin = if ("://" in address) address else "https://$address"
        val uri = runCatching { java.net.URI(origin) }.getOrNull()
        val local = uri?.host in listOf("localhost", "127.0.0.1", "10.0.2.2")
        if (uri?.host.isNullOrEmpty() || uri == null || !uri.rawPath.isNullOrEmpty() ||
          uri.rawQuery != null || uri.rawFragment != null || uri.userInfo != null ||
          (uri.scheme != "https" && !(local && uri.scheme == "http"))) {
          site.error = "Enter your HTTPS site address without a path."
          site.requestFocus()
        } else {
          prefs.edit().putString("origin", origin).apply()
          showSite(origin)
        }
      }
    }
    panel.addView(open, width, LinearLayout.LayoutParams.WRAP_CONTENT)
    setContentView(panel)
    if (site.text.isNotEmpty()) open.requestFocus()
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun showSite(origin: String) {
    val site = Uri.parse(origin)
    val web = WebView(this)
    browser = web
    web.setBackgroundColor(Color.BLACK)
    web.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      mediaPlaybackRequiresUserGesture = false
    }
    web.webChromeClient = WebChromeClient()
    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url
        return request.isForMainFrame && (url.scheme != site.scheme || url.authority != site.authority)
      }
    }
    setContentView(web)
    web.loadUrl("$origin/?tv=1")
    web.requestFocus()
  }

  @Deprecated("The app uses legacy back dispatch for TV remotes")
  override fun onBackPressed() {
    val web = browser ?: return finish()
    web.evaluateJavascript("""
      (() => {
        if (location.pathname === '/' && !document.querySelector('dialog[open],.player,#profile-menu:popover-open,#dialog-root > .dialog-scroll') &&
            !document.activeElement.matches('input,textarea')) return false;
        return !document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'BrowserBack',bubbles:true,cancelable:true}));
      })()
    """.trimIndent()) { handled ->
      if (handled != "true" && !isFinishing) recreate()
    }
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val web = browser ?: return super.dispatchKeyEvent(event)
    val key = when (event.keyCode) {
      KeyEvent.KEYCODE_MEDIA_PLAY -> "MediaPlay"
      KeyEvent.KEYCODE_MEDIA_PAUSE -> "MediaPause"
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
      KeyEvent.KEYCODE_MEDIA_REWIND -> "MediaRewind"
      KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "MediaFastForward"
      KeyEvent.KEYCODE_MEDIA_NEXT -> "MediaTrackNext"
      KeyEvent.KEYCODE_MEDIA_STOP -> "MediaStop"
      else -> return super.dispatchKeyEvent(event)
    }
    if (event.action == KeyEvent.ACTION_DOWN)
      web.evaluateJavascript("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'$key',repeat:${event.repeatCount > 0},bubbles:true,cancelable:true}))", null)
    return true
  }

  override fun onPause() {
    browser?.evaluateJavascript("document.querySelector('video')?.pause()", null)
    browser?.onPause()
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    browser?.onResume()
  }

  override fun onDestroy() {
    browser?.let {
      (it.parent as? android.view.ViewGroup)?.removeView(it)
      it.destroy()
    }
    browser = null
    super.onDestroy()
  }
}
