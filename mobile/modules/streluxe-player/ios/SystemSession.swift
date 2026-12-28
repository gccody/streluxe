import AVFoundation
import MediaPlayer
import UIKit

/// The player as the rest of the phone sees it: the lock screen, headphones, and who may make sound.
final class SystemSession {
  /// The sound belongs to the whole app: a player that is still closing mustn't silence the one after it.
  private static weak var owner: SystemSession?

  private let onAction: (String, Double) -> Void
  private var targets: [(MPRemoteCommand, Any)] = []
  private var observers: [NSObjectProtocol] = []
  private var info: [String: Any] = [:]
  private var artwork: String?
  private var playing = false
  private var resumeAfterInterruption = false

  init(onAction: @escaping (String, Double) -> Void) {
    self.onAction = onAction
    let centre = MPRemoteCommandCenter.shared()
    on(centre.playCommand) { _ in onAction("play", 0) }
    on(centre.pauseCommand) { _ in onAction("pause", 0) }
    on(centre.togglePlayPauseCommand) { [weak self] _ in onAction(self?.playing == true ? "pause" : "play", 0) }
    centre.skipBackwardCommand.preferredIntervals = [10]
    centre.skipForwardCommand.preferredIntervals = [10]
    on(centre.skipBackwardCommand) { _ in onAction("back", 0) }
    on(centre.skipForwardCommand) { _ in onAction("forward", 0) }
    on(centre.nextTrackCommand) { _ in onAction("next", 0) }
    on(centre.changePlaybackPositionCommand) { event in
      if let event = event as? MPChangePlaybackPositionCommandEvent { onAction("seek", event.positionTime) }
    }
    observe(AVAudioSession.interruptionNotification) { [weak self] in self?.interrupted($0) }
    observe(AVAudioSession.routeChangeNotification) { note in
      // Headphones pulled out: don't carry on through the speaker.
      let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
      if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue { onAction("pause", 0) }
    }
  }

  private func on(_ command: MPRemoteCommand, _ action: @escaping (MPRemoteCommandEvent) -> Void) {
    command.isEnabled = true
    targets.append((command, command.addTarget { event in
      DispatchQueue.main.async { action(event) }
      return .success
    }))
  }

  private func observe(_ name: Notification.Name, _ action: @escaping (Notification) -> Void) {
    observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main, using: action))
  }

  private func interrupted(_ note: Notification) {
    guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt else { return }
    if AVAudioSession.InterruptionType(rawValue: raw) == .began {
      let before = playing
      onAction("pause", 0)
      resumeAfterInterruption = before
    } else if resumeAfterInterruption {
      resumeAfterInterruption = false
      let options = AVAudioSession.InterruptionOptions(rawValue: note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
      if options.contains(.shouldResume) { onAction("play", 0) }
    }
  }

  /// Someone wants it paused: whatever interrupts or ends after this doesn't start it again.
  func rest() { resumeAfterInterruption = false }

  /// Ask before making sound; the answer is no during a phone call.
  func requestFocus() -> Bool {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .moviePlayback)
      try session.setActive(true)
      Self.owner = self
      return true
    } catch {
      return false
    }
  }

  func describe(_ source: Source, duration: Double) {
    let same = artwork == source.artwork ? info[MPMediaItemPropertyArtwork] : nil
    info = [
      MPMediaItemPropertyTitle: source.title,
      MPMediaItemPropertyArtist: source.subtitle,
      MPMediaItemPropertyPlaybackDuration: duration,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue,
    ]
    info[MPMediaItemPropertyArtwork] = same
    artwork = source.artwork
    guard same == nil, let address = source.artwork, let url = URL(string: address) else { return }
    URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let data, let image = UIImage(data: data) else { return }
      DispatchQueue.main.async {
        guard let self, self.artwork == address else { return }
        self.info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = self.info
      }
    }.resume()
  }

  func update(playing: Bool, buffering: Bool, position: Double, speed: Double) {
    self.playing = playing
    if playing { resumeAfterInterruption = false }
    guard !info.isEmpty else { return }
    info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = position
    info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = speed
    info[MPNowPlayingInfoPropertyPlaybackRate] = playing && !buffering ? speed : 0
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }

  func release() {
    for (command, target) in targets { command.removeTarget(target) }
    observers.forEach(NotificationCenter.default.removeObserver)
    artwork = nil
    info = [:]
    guard Self.owner == nil || Self.owner === self else { return }
    Self.owner = nil
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }

  /// Gives the sound back to other apps, unless another player has taken it since.
  static func yield() {
    guard owner == nil else { return }
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
