package expo.modules.streluxeplayer

import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** Only ever sent to that host. */
class Cookie : Record {
  @Field val name: String = ""
  @Field val value: String = ""
  @Field val host: String = ""
  @Field val secure: Boolean = true
}

class Source : Record {
  /** Names this attempt; every event repeats it, so late ones can be told apart. */
  @Field val id: Int = 0
  @Field val uri: String = ""
  @Field val cookie: Cookie? = null
  @Field val startAt: Double = 0.0
  @Field val speed: Double = 1.0
  @Field val title: String = ""
  @Field val subtitle: String = ""
  @Field val artwork: String? = null
}

class PlayerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StreluxePlayer")

    Function("supportsPictureInPicture") {
      PictureInPicture.isSupported(appContext.reactContext)
    }

    Function("setDownloading") { active: Boolean ->
      appContext.reactContext?.let { DownloadService.setActive(it, active) } ?: false
    }
    OnDestroy { appContext.reactContext?.let { DownloadService.setActive(it, false) } }

    OnUserLeavesActivity { PlayerView.active?.leaving() }

    View(PlayerView::class) {
      Events(
        "onReady", "onProgress", "onStatus", "onTracks", "onEnd", "onFail", "onPictureInPicture", "onRemote",
      )

      AsyncFunction("load") { view: PlayerView, source: Source -> view.load(source) }.runOnQueue(Queues.MAIN)
      AsyncFunction("stop") { view: PlayerView -> view.stop() }.runOnQueue(Queues.MAIN)
      AsyncFunction("play") { view: PlayerView -> view.play() }.runOnQueue(Queues.MAIN)
      AsyncFunction("pause") { view: PlayerView -> view.pause() }.runOnQueue(Queues.MAIN)
      AsyncFunction("seek") { view: PlayerView, seconds: Double -> view.seek(seconds) }.runOnQueue(Queues.MAIN)
      AsyncFunction("setSpeed") { view: PlayerView, speed: Double -> view.setSpeed(speed) }.runOnQueue(Queues.MAIN)
      /** `type` is mpv's: "audio", "sub" or "video"; 0 turns that kind off. */
      AsyncFunction("selectTrack") { view: PlayerView, type: String, id: Int ->
        view.selectTrack(type, id)
      }.runOnQueue(Queues.MAIN)
      AsyncFunction("addSubtitle") { view: PlayerView, attempt: Int, path: String, label: String, language: String ->
        view.addSubtitle(attempt, path, label, language)
      }.runOnQueue(Queues.MAIN)
      AsyncFunction("setSubtitleScale") { view: PlayerView, scale: Double ->
        view.setSubtitleScale(scale)
      }.runOnQueue(Queues.MAIN)
      AsyncFunction("setFill") { view: PlayerView, fill: Boolean -> view.setFill(fill) }.runOnQueue(Queues.MAIN)
      AsyncFunction("enterPictureInPicture") { view: PlayerView ->
        view.enterPictureInPicture()
      }.runOnQueue(Queues.MAIN)

      OnViewDestroys { view: PlayerView -> view.release() }
    }
  }
}
