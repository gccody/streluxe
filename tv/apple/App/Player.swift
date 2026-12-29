import AVKit
import SwiftUI

private struct PlaybackView: UIViewControllerRepresentable {
    let player: AVPlayer
    let action: UIAction?

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = player
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {
        controller.contextualActions = action.map { [$0] } ?? []
    }
}

struct Player: View {
    let client: Client
    let account: Account
    @State var selection: Selection
    @State private var action: UIAction?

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
                PlaybackView(player: player, action: action).ignoresSafeArea()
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
