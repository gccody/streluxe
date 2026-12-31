import AVKit
import ExpoModulesCore

/// The picture. mpv does the work: it opens the container, decodes in hardware where the phone can and
/// in software where it can't, and draws the subtitles. Everything here runs on the main thread,
/// except what is asked of mpv.
final class PlayerView: ExpoView {
  private let onReady = EventDispatcher()
  private let onProgress = EventDispatcher()
  private let onStatus = EventDispatcher()
  private let onTracks = EventDispatcher()
  private let onEnd = EventDispatcher()
  private let onFail = EventDispatcher()
  private let onPictureInPicture = EventDispatcher()
  private let onRemote = EventDispatcher()

  private let canvas = Canvas(frame: .zero)
  private let mpv: Mpv?
  private lazy var session = SystemSession { [weak self] action, value in self?.act(action, value) }
  private var pip: AVPictureInPictureController?
  private lazy var smallWindow = SmallWindow(self)
  private var ticker: Timer?
  private var observers: [NSObjectProtocol] = []

  private var source: Source?
  /// mpv's number for the current source, once it has one, and whether it has begun with it.
  private var entry: Int64 = -1
  private var started = false
  /// What mpv said about files before we knew which one is ours.
  private var early: [(Int64, MpvEvent)] = []
  private var ready = false

  private var paused = true
  private var waiting = false
  private var seeking = false
  private var ended = false
  private var fill = false
  private var speed = 1.0
  private var width = 0
  private var height = 0
  private var colours = Canvas.Colours()
  /// As of the last time mpv was asked, in seconds.
  private var position = 0.0
  fileprivate private(set) var duration = 0.0
  private var buffered = 0.0
  /// When that was.
  private var asked = CACurrentMediaTime()
  /// Counts the jumps, so an answer from before one doesn't move the position back.
  private var jumps = 0

  /// From the moment it opens until it has closed.
  private var small = false
  /// The size of the small window, in pixels.
  private var smallRoom: CGSize?
  /// Opened up again rather than closed with its cross.
  private var restored = false

  required init(appContext: AppContext? = nil) {
    mpv = Mpv(options: Self.options)
    super.init(appContext: appContext)
    backgroundColor = .black
    clipsToBounds = true
    canvas.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(canvas)
    guard let mpv, canvas.attach(to: mpv) else { return }
    mpv.onEvent = { [weak self] in self?.heard($0) }
    preparePictureInPicture()
    let centre = NotificationCenter.default
    observers = [
      centre.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
        // The small window opens around this time. Without one the film waits.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
          guard let self, UIApplication.shared.applicationState == .background, !self.small else { return }
          self.pause()
        }
      },
      // Not sooner: pictures that arrive while the app is still on its way back are thrown away.
      centre.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
        self?.canvas.redraw()
      },
    ]
  }

  private static var options: [(String, String)] {
    var options = [
      ("config", "no"),
      ("vo", "libmpv"),
      ("sws-fast", "yes"),
      ("sws-scaler", "bilinear"),
      ("ao", "audiounit,avfoundation"),
      // Otherwise it plays along with other apps, and the lock screen has no controls for apps that do.
      ("audio-exclusive", "yes"),
      // Ask for what the output can do, so surround sound is mixed down properly.
      ("audio-channels", "auto-safe"),
      ("idle", "yes"),
      ("keep-open", "yes"),
      ("input-default-bindings", "no"),
      ("osd-level", "0"),
      ("load-scripts", "no"),
      ("tls-verify", "yes"),
      ("network-timeout", "20"),
      ("cache", "yes"),
      ("demuxer-max-bytes", "96MiB"),
      ("demuxer-max-back-bytes", "32MiB"),
      ("demuxer-readahead-secs", "60"),
      // The proxy's segment addresses have no file extension to recognise them by.
      ("demuxer-lavf-o", "extension_picky=0,allowed_extensions=ALL"),
      // List every size an HLS stream comes in; choosing one then doesn't start the stream over.
      ("flatten-editions", "yes"),
      ("sid", "no"),
      ("sub-font-size", "46"),
      ("sub-border-size", "2.4"),
    ]
    #if targetEnvironment(simulator)
    options.append(("hwdec", "no"))
    #else
    options.append(("hwdec", "videotoolbox-copy"))
    options.append(("hwdec-codecs", "h264,hevc,mpeg4,mpeg2video,vp9,av1,prores"))
    #endif
    // An app can't read the system's own list of authorities.
    let bundle = Bundle(for: PlayerView.self)
    let own = bundle.url(forResource: "StreluxePlayer", withExtension: "bundle")
      ?? Bundle.main.url(forResource: "StreluxePlayer", withExtension: "bundle")
    if let path = own.flatMap(Bundle.init(url:))?.path(forResource: "cacert", ofType: "pem") {
      options.append(("tls-ca-file", path))
    }
    return options
  }

  deinit {
    ticker?.invalidate()
    observers.forEach(NotificationCenter.default.removeObserver)
    pip?.delegate = nil
    pip?.canStartPictureInPictureAutomaticallyFromInline = false
    pip?.stopPictureInPicture()
    session.release()
    UIApplication.shared.isIdleTimerDisabled = false
    guard let mpv else { return }
    let rest = canvas.detach()
    mpv.close {
      rest()
      DispatchQueue.main.async { SystemSession.yield() }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    canvas.frame = bounds
    fit()
  }

  private func fit() {
    let scale = window?.screen.scale ?? UIScreen.main.scale
    let room = smallRoom ?? CGSize(width: bounds.width * scale, height: bounds.height * scale)
    canvas.resize(video: CGSize(width: width, height: height), room: room, fill: fill && !small, colours: colours)
  }

  /// Finds out how far along the film is, then does the rest.
  private func look(then: @escaping (PlayerView) -> Void) {
    let before = jumps
    mpv?.ask { [weak self] desk in
      let at = desk.double("time-pos")
      let length = desk.double("duration") ?? 0
      let loaded = desk.double("demuxer-cache-time") ?? 0
      DispatchQueue.main.async {
        guard let self else { return }
        if before == self.jumps {
          if let at { self.place(at) }
          self.duration = length
          self.buffered = loaded
        }
        then(self)
      }
    }
  }

  private func place(_ seconds: Double) {
    position = max(0, seconds)
    asked = CACurrentMediaTime()
  }

  private func jump(_ seconds: Double) {
    jumps += 1
    place(seconds)
  }

  /// The position by now, rather than when mpv was last asked.
  fileprivate var now: Double {
    let gone = moving ? (CACurrentMediaTime() - asked) * speed : 0
    return duration > 0 ? min(position + gone, max(position, duration)) : position + gone
  }

  // MARK: Commands

  func load(_ next: Source) {
    guard let mpv else {
      onFail(["id": next.id, "message": "mpv could not start"])
      return
    }
    source = next
    started = false
    ready = false
    ended = false
    waiting = false
    seeking = false
    speed = next.speed
    entry = -1
    early = []
    jump(next.startAt)
    duration = 0
    buffered = 0
    mpv.forget()
    session.describe(next, duration: 0)
    var cookies = ""
    if let cookie = next.cookie {
      let text = "\(cookie.name)=\(cookie.value); path=/; domain=\(cookie.host)"
      cookies = "cookies=%\(text.utf8.count)%\(text)"
    }
    let (uri, start, rate) = (next.uri, max(0, next.startAt), next.speed)
    let allowed = session.requestFocus()
    mpv.ask { [weak self] desk in
      desk.set("stream-lavf-o", cookies)
      desk.set("aid", "auto")
      desk.set("vid", "auto")
      desk.set("sid", "no")
      desk.set("speed", rate)
      desk.set("pause", !allowed)
      let number = desk.load(uri, from: start)
      DispatchQueue.main.async {
        guard let self, self.source?.id == next.id else { return }
        self.entry = number
        // mpv may have begun, or failed, before its number got here.
        let early = self.early.filter { $0.0 == number }.map(\.1)
        self.early = []
        early.forEach(self.heard)
      }
    }
    refresh()
  }

  func stop() {
    source = nil
    entry = -1
    started = false
    ready = false
    mpv?.ask { $0.command("stop") }
    canvas.clear()
    refresh()
  }

  func play() {
    guard let mpv, session.requestFocus() else { return }
    if ended { seek(0) }
    mpv.ask { $0.set("pause", false) }
  }

  func pause() {
    session.rest()
    mpv?.ask { $0.set("pause", true) }
  }

  func seek(_ seconds: Double) {
    guard ready else { return }
    jump(seconds)
    let target = String(position)
    mpv?.ask { $0.command("seek", target, "absolute") }
    progress()
  }

  func setSpeed(_ value: Double) {
    place(now)
    speed = value
    mpv?.ask { $0.set("speed", value) }
    refresh()
  }

  func selectTrack(_ type: String, _ id: Int) {
    guard let property = ["audio": "aid", "sub": "sid", "video": "vid"][type] else { return }
    mpv?.ask { $0.set(property, id > 0 ? String(id) : "no") }
  }

  func addSubtitle(_ attempt: Int, _ path: String, _ label: String, _ language: String) {
    guard source?.id == attempt, ready else { return }
    mpv?.ask { $0.command("sub-add", path, "select", label, language) }
  }

  func setSubtitleScale(_ scale: Double) { mpv?.ask { $0.set("sub-scale", scale) } }

  func setFill(_ value: Bool) {
    fill = value
    pan()
  }

  private func act(_ action: String, _ value: Double) {
    switch action {
    case "play": play()
    case "pause": pause()
    case "back": seek(now - 10)
    case "forward": seek(now + 10)
    case "seek": seek(value)
    default: onRemote(["action": action])
    }
  }

  // MARK: What mpv tells us

  private func heard(_ event: MpvEvent) {
    switch event {
    case .started(let number):
      guard source != nil else { return }
      if entry < 0 { early.append((number, event)) } else if number == entry { started = true }
    case .restarted:
      guard started else { return }
      colour()
      if ready { look { $0.refresh(); $0.progress() } } else { begin() }
    case .failed(let number):
      guard let source else { return }
      if entry < 0 { early.append((number, event)) }
      guard number == entry else { return }
      entry = -1
      started = false
      ready = false
      onFail(["id": source.id, "message": mpv?.lastError ?? ""])
      refresh()
    case .flag(let name, let value):
      // Count from here: time only passes while it plays.
      place(now)
      switch name {
      case "pause": paused = value
      case "paused-for-cache": waiting = value
      case "seeking": seeking = value
      case "eof-reached":
        let before = ended
        ended = value
        if ended, !before, ready, let current = source {
          look { view in
            guard view.source?.id == current.id else { return }
            view.onEnd(["id": current.id, "position": view.position, "duration": view.duration])
          }
        }
      default: break
      }
      refresh()
    case .number(let name, let value):
      if name == "dwidth" { width = value } else { height = value }
      colour()
      refresh()
    case .tracks(let tracks):
      guard ready, let source else { return }
      onTracks(["id": source.id, "tracks": tracks])
    }
  }

  private func begin() {
    guard let current = source else { return }
    mpv?.ask { [weak self] desk in
      let facts = [
        "container": desk.string("file-format") ?? "",
        "videoCodec": desk.string("video-codec") ?? "",
        "audioCodec": desk.string("audio-codec") ?? "",
        "decoder": desk.string("hwdec-current") ?? "no",
        "tracks": desk.string("track-list") ?? "",
      ]
      DispatchQueue.main.async {
        self?.look { view in
          guard !view.ready, view.started, view.source?.id == current.id else { return }
          view.ready = true
          view.session.describe(current, duration: view.duration)
          let numbers: [String: Any] = [
            "id": current.id, "duration": view.duration, "position": view.position, "width": view.width, "height": view.height,
          ]
          view.onReady(numbers.merging(facts) { number, _ in number })
          view.refresh()
          view.progress()
          view.tick()
        }
      }
    }
  }

  /// Twice a second, but never before mpv has answered the last time.
  private func tick() {
    ticker?.invalidate()
    let timer = Timer(timeInterval: 0.5, repeats: false) { [weak self] _ in
      self?.look { view in
        guard view.ready else { return }
        view.progress()
        view.tick()
      }
    }
    RunLoop.main.add(timer, forMode: .common)
    ticker = timer
  }

  private func colour() {
    mpv?.ask { [weak self] desk in
      let colours = Canvas.Colours(
        primaries: desk.string("video-params/primaries") ?? "", transfer: desk.string("video-params/gamma") ?? ""
      )
      DispatchQueue.main.async {
        self?.colours = colours
        self?.fit()
      }
    }
    fit()
  }

  fileprivate var playing: Bool { ready && !paused && !ended }
  private var moving: Bool { playing && !waiting && !seeking }

  /// Everyone who shows whether it's playing: the app, the phone, and the small window.
  private func refresh() {
    let buffering = waiting || seeking
    UIApplication.shared.isIdleTimerDisabled = playing
    keepTime()
    session.update(playing: playing, buffering: buffering, position: now, speed: speed)
    // Leaving the app opens the small window only while something is playing.
    pip?.canStartPictureInPictureAutomaticallyFromInline = playing
    pip?.invalidatePlaybackState()
    guard let source else { return }
    onStatus([
      "id": source.id, "paused": paused, "buffering": ready && buffering, "ended": ended, "width": width, "height": height,
    ])
  }

  /// The small window reads the time from here.
  private func keepTime() {
    CMTimebaseSetTime(canvas.timebase, time: CMTime(seconds: now, preferredTimescale: 1000))
    CMTimebaseSetRate(canvas.timebase, rate: moving ? speed : 0)
  }

  private func progress() {
    guard ready, let source else { return }
    keepTime()
    onProgress(["id": source.id, "position": position, "duration": duration, "buffered": buffered])
  }

  // MARK: Picture in Picture

  private func preparePictureInPicture() {
    guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
    let controller = AVPictureInPictureController(
      contentSource: .init(sampleBufferDisplayLayer: canvas.display, playbackDelegate: smallWindow)
    )
    controller.delegate = self
    pip = controller
  }

  /// False when the system refuses.
  func enterPictureInPicture() -> Bool {
    guard ready, let pip, pip.isPictureInPicturePossible else { return false }
    pip.startPictureInPicture()
    return true
  }

  private func shrink(_ value: Bool) {
    small = value
    if !value { smallRoom = nil }
    pan()
  }

  fileprivate func shrunk(to size: CMVideoDimensions) {
    guard small, size.width > 0, size.height > 0 else { return }
    smallRoom = CGSize(width: Int(size.width), height: Int(size.height))
    fit()
  }

  private func pan() {
    let amount = fill && !small ? 1.0 : 0.0
    mpv?.ask { $0.set("panscan", amount) }
    fit()
  }
}

extension PlayerView: AVPictureInPictureControllerDelegate {
  func pictureInPictureControllerWillStartPictureInPicture(_ controller: AVPictureInPictureController) {
    restored = false
    shrink(true)
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
    onPictureInPicture(["active": true])
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error
  ) {
    NSLog("[StreluxePlayer] Picture in Picture did not start: %@", error.localizedDescription)
    shrink(false)
    if UIApplication.shared.applicationState == .background { pause() }
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController,
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void
  ) {
    // The page is still there, underneath.
    restored = true
    done(true)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
    shrink(false)
    if !restored { pause() }
    onPictureInPicture(["active": false])
  }
}

/// Answers the small window's questions about playback. The system holds on to whoever does that for good,
/// so it mustn't be the view: that would play on, unseen, after its page has closed.
private final class SmallWindow: NSObject, AVPictureInPictureSampleBufferPlaybackDelegate {
  private weak var view: PlayerView?

  init(_ view: PlayerView) { self.view = view }

  func pictureInPictureController(_ controller: AVPictureInPictureController, setPlaying playing: Bool) {
    playing ? view?.play() : view?.pause()
  }

  func pictureInPictureControllerTimeRangeForPlayback(_ controller: AVPictureInPictureController) -> CMTimeRange {
    let length = view?.duration ?? 0
    // Without an end, the system takes it for something live.
    return CMTimeRange(start: .zero, duration: length > 0 ? CMTime(seconds: length, preferredTimescale: 1000) : .positiveInfinity)
  }

  func pictureInPictureControllerIsPlaybackPaused(_ controller: AVPictureInPictureController) -> Bool { view?.playing != true }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController, didTransitionToRenderSize size: CMVideoDimensions
  ) {
    view?.shrunk(to: size)
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController, skipByInterval interval: CMTime, completion: @escaping () -> Void
  ) {
    if let view { view.seek(view.now + interval.seconds) }
    completion()
  }
}
