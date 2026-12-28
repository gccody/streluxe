package expo.modules.streluxeplayer

import android.content.Context
import android.util.Base64
import java.io.File
import java.security.KeyStore

/** mpv brings its own TLS library, which can't see Android's certificates: hand them over as a file. */
internal object TrustStore {
  private var file: File? = null

  @Synchronized
  fun path(context: Context): String {
    file?.takeIf { it.length() > 0 }?.let { return it.path }
    val store = KeyStore.getInstance("AndroidCAStore").apply { load(null) }
    val pem = StringBuilder()
    for (alias in store.aliases()) {
      // Certificates the user added themselves aren't trusted by apps, and so not here either.
      if (!alias.startsWith("system:")) continue
      val certificate = store.getCertificate(alias) ?: continue
      pem.append("-----BEGIN CERTIFICATE-----\n")
        .append(Base64.encodeToString(certificate.encoded, Base64.DEFAULT))
        .append("-----END CERTIFICATE-----\n")
    }
    val target = File(context.noBackupFilesDir, "player-ca.pem")
    target.writeText(pem.toString())
    file = target
    return target.path
  }
}
