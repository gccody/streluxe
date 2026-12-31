import AVKit
import SwiftUI

private struct PlaybackView: UIViewControllerRepresentable {
    let player: AVPlayer
    let action: UIAction?
    let menu: UIMenu?
    let caption: String

    func makeCoordinator() -> UILabel { UILabel() }

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = player
        if let overlay = controller.contentOverlayView {
            let text = context.coordinator
            text.font = .systemFont(ofSize: 42, weight: .medium)
            text.textColor = .white
            text.backgroundColor = .black.withAlphaComponent(0.7)
            text.numberOfLines = 5
            text.textAlignment = .center
            text.translatesAutoresizingMaskIntoConstraints = false
            overlay.addSubview(text)
            NSLayoutConstraint.activate([
                text.centerXAnchor.constraint(equalTo: overlay.centerXAnchor),
                text.widthAnchor.constraint(lessThanOrEqualTo: overlay.widthAnchor, multiplier: 0.85),
                text.bottomAnchor.constraint(equalTo: overlay.safeAreaLayoutGuide.bottomAnchor, constant: -60)
            ])
        }
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
        controller.contextualActions = action.map { [$0] } ?? []
        if controller.transportBarCustomMenuItems.first !== menu {
            controller.transportBarCustomMenuItems = menu.map { [$0] } ?? []
        }
        context.coordinator.text = caption
    }
}

struct Player: View {
    let client: Client
    let account: Account
    @State var selection: Selection
    @State private var action: UIAction?
    @State private var menu: UIMenu?
    @State private var caption = ""
    @State private var chosen: Caption?
    @AppStorage("subtitleLanguage") private var subtitleLanguage = ""

    private func captionMenu(_ tracks: [Caption], item: AVPlayerItem) -> UIMenu? {
        guard !tracks.isEmpty else { return nil }
        func option(_ track: Caption?) -> UIAction {
            UIAction(title: track?.label ?? "Off", state: chosen == track ? .on : .off) { _ in
                guard player.currentItem === item else { return }
                subtitleLanguage = track?.language ?? ""
                chosen = track
                caption = ""
            }
        }
        return UIMenu(title: "Online subtitles", image: UIImage(systemName: "captions.bubble"),
                      options: .singleSelection, children: [option(nil)] + tracks.map(option))
    }

    @Environment(\.dismiss) private var dismiss
    @State private var player = AVPlayer()
    @State private var error: String?
    @State private var attempt = 0
    @State private var loading = true
    @State private var interrupted = false

    @Environment(\.scenePhase) private var phase
    @State private var write: Task<Void, Never>?
    @State private var finished = false

    private func save() {
        guard !loading, let item = player.currentItem else { return }
        let duration = item.duration.seconds
        let position = finished ? duration : item.currentTime().seconds
        guard duration.isFinite, duration > 0, position.isFinite, position >= 0 else { return }
        let previous = write
        write = Task { [selection] in
            await previous?.value
            try? await client.checkpoint(selection, account: account, at: Int(position), duration: Int(duration))
        }
    }

    private func skip(_ segment: SkipSegment, item: AVPlayerItem) {
        guard player.currentItem === item, item.currentTime().seconds >= segment.start,
              item.currentTime().seconds < segment.end else { return }
        action = nil
        if segment.kind == .credits, segment.end >= item.duration.seconds - 1, let next = selection.next {
            finished = true
            save()
            player.pause()
            player.replaceCurrentItem(with: nil)
            selection = next
            attempt += 1
        } else {
            player.seek(to: CMTime(seconds: min(segment.end, item.duration.seconds - 0.25), preferredTimescale: 1000),
                        toleranceBefore: .zero, toleranceAfter: .zero)
        }
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let error {
                VStack(spacing: 28) {
                    Text(selection.title.title).font(.title)
                    Text(error)
                    Button("Try again") { attempt += 1 }
                    Button("Back") { dismiss() }
                }
            } else {
                PlaybackView(player: player, action: action, menu: menu, caption: caption).ignoresSafeArea()
                if loading { ProgressView("Starting playback…") }
            }
        }
        .onExitCommand { dismiss() }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.failedToPlayToEndTimeNotification)) { event in
            if let item = event.object as? AVPlayerItem, item === player.currentItem { interrupted = true }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { event in
            if let item = event.object as? AVPlayerItem, item === player.currentItem { finished = true; dismiss() }
        }
        .onChange(of: phase) { _, next in if next != .active { save() } }
        .onDisappear { action = nil; save(); player.pause(); player.replaceCurrentItem(with: nil) }
        .task(id: attempt) {
            loading = true
            finished = false
            error = nil
            do {
                let streams = try await client.streams(selection)
                if streams.isEmpty { throw SiteError("No HLS or MP4 video is available for this title.") }
                let offset = try await client.resume(selection, account: account)
                var position = CMTime(seconds: Double(offset.position), preferredTimescale: 600)
                for stream in streams {
                    try Task.checkCancellation()
                    let url = try await client.grant(stream, account: account)
                    let item = AVPlayerItem(url: url)
                    interrupted = false
                    player.replaceCurrentItem(with: item)
                    if position.seconds > 0 { player.seek(to: position, completionHandler: { _ in }) }
                    player.play()
                    let directory = Task {
                        guard let tracks = try? await client.captions(stream),
                              !Task.isCancelled, player.currentItem === item else { return }
                        chosen = tracks.first { $0.language == subtitleLanguage }
                        menu = captionMenu(tracks, item: item)
                    }
                    var selected: Caption?
                    var download: Task<Void, Never>?
                    var cues: [CaptionCue] = []
                    defer {
                        directory.cancel()
                        download?.cancel()
                        menu = nil
                        caption = ""
                        chosen = nil
                    }
                    var deadline = ContinuousClock.now + .seconds(18)
                    var checkpoint = ContinuousClock.now + .seconds(15)
                    var paused = false
                    var lookup: Task<Void, Never>?
                    var ranges: [SkipSegment] = []
                    var current: SkipSegment?
                    defer { lookup?.cancel(); action = nil }
                    while item.status != .failed && !interrupted {
                        try await Task.sleep(for: .milliseconds(300))
                        if player.timeControlStatus == .playing { loading = false }
                        let duration = item.duration.seconds
                        let at = item.currentTime().seconds
                        if selected != chosen {
                            selected = chosen
                            download?.cancel()
                            cues = []
                            if let track = chosen {
                                download = Task {
                                    let result = try? await client.cues(track, for: stream)
                                    guard !Task.isCancelled, player.currentItem === item, chosen == track else { return }
                                    if let result { cues = result }
                                    else { chosen = nil }
                                }
                            }
                        }
                        let text = cues.filter { at >= $0.start && at < $0.end }.map(\.text).joined(separator: "\n")
                        if caption != text { caption = text }
                        if lookup == nil, duration.isFinite, duration > 0 {
                            ranges = offset.applyingMarkers(to: [], duration: duration)
                            lookup = Task {
                                await client.segments(selection, duration: duration) {
                                    ranges = offset.applyingMarkers(to: $0, duration: duration)
                                }
                            }
                        }
                        let active = ranges.first { at >= $0.start && at < $0.end && at < duration - 1 }
                        if current != active {
                            current = active
                            action = active.map { segment in
                                let next = segment.kind == .credits && segment.end >= duration - 1 && selection.next != nil
                                return UIAction(title: next ? "Next episode" : segment.label) { _ in
                                    skip(segment, item: item)
                                }
                            }
                        }
                        let nowPaused = player.timeControlStatus == .paused
                        if (nowPaused && !paused) || (!nowPaused && ContinuousClock.now >= checkpoint) {
                            save()
                            checkpoint = ContinuousClock.now + .seconds(15)
                        }
                        paused = nowPaused
                        if !loading && player.timeControlStatus != .waitingToPlayAtSpecifiedRate {
                            deadline = ContinuousClock.now + .seconds(18)
                        }
                        if ContinuousClock.now > deadline { break }
                    }
                    if !loading && item.currentTime().seconds.isFinite { position = item.currentTime() }
                    loading = true
                    player.replaceCurrentItem(with: nil)
                }
                throw SiteError("None of the available videos could play on this Apple TV.")
            } catch {
                if !Task.isCancelled { self.error = error.localizedDescription }
            }
        }
    }
}
