import AVKit
import ExpoModulesCore

/// Only ever sent to that host.
struct Cookie: Record {
  @Field var name: String = ""
  @Field var value: String = ""
  @Field var host: String = ""
  @Field var secure: Bool = true
}

struct Source: Record {
  /// Names this attempt; every event repeats it, so late ones can be told apart.
  @Field var id: Int = 0
  @Field var uri: String = ""
  @Field var cookie: Cookie?
  @Field var startAt: Double = 0
  @Field var speed: Double = 1
  @Field var title: String = ""
  @Field var subtitle: String = ""
  @Field var artwork: String?
}

public final class PlayerModule: Module {
  // A foreground transfer may finish during a short trip out of the app.
  // Release the assertion immediately on completion or system expiration.
  private var transfer: UIBackgroundTaskIdentifier = .invalid

  @MainActor private func downloading(_ active: Bool) {
    if active && transfer == .invalid {
      transfer = UIApplication.shared.beginBackgroundTask(withName: "Finish download") { [weak self] in
        self?.downloading(false)
      }
    } else if !active && transfer != .invalid {
      UIApplication.shared.endBackgroundTask(transfer)
      transfer = .invalid
    }
  }

  public func definition() -> ModuleDefinition {
    Name("StreluxePlayer")

    Function("supportsPictureInPicture") { AVPictureInPictureController.isPictureInPictureSupported() }
    Function("setDownloading") { (active: Bool) -> Bool in
      DispatchQueue.main.async { self.downloading(active) }
      return true
    }
    OnDestroy { DispatchQueue.main.async { self.downloading(false) } }

    View(PlayerView.self) {
      Events(
        "onReady", "onProgress", "onStatus", "onTracks", "onEnd", "onFail", "onPictureInPicture", "onRemote"
      )

      AsyncFunction("load") { (view: PlayerView, source: Source) in view.load(source) }
      AsyncFunction("stop") { (view: PlayerView) in view.stop() }
      AsyncFunction("play") { (view: PlayerView) in view.play() }
      AsyncFunction("pause") { (view: PlayerView) in view.pause() }
      AsyncFunction("seek") { (view: PlayerView, seconds: Double) in view.seek(seconds) }
      AsyncFunction("setSpeed") { (view: PlayerView, speed: Double) in view.setSpeed(speed) }
      /// `type` is mpv's: "audio", "sub" or "video"; 0 turns that kind off.
      AsyncFunction("selectTrack") { (view: PlayerView, type: String, id: Int) in view.selectTrack(type, id) }
      AsyncFunction("addSubtitle") { (view: PlayerView, attempt: Int, path: String, label: String, language: String) in
        view.addSubtitle(attempt, path, label, language)
      }
      AsyncFunction("setSubtitleScale") { (view: PlayerView, scale: Double) in view.setSubtitleScale(scale) }
      AsyncFunction("setFill") { (view: PlayerView, fill: Bool) in view.setFill(fill) }
      AsyncFunction("enterPictureInPicture") { (view: PlayerView) in view.enterPictureInPicture() }
    }
  }
}
