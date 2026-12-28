import AVKit
import SwiftUI

struct Player: View {
    let client: Client
    let account: Account
    let selection: Selection

    @Environment(\.dismiss) private var dismiss
    @State private var player = AVPlayer()
    @State private var error: String?
    @State private var attempt = 0
    @State private var loading = true
    @State private var interrupted = false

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
                VideoPlayer(player: player).ignoresSafeArea()
                if loading { ProgressView("Starting playback…") }
            }
        }
        .onExitCommand { dismiss() }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.failedToPlayToEndTimeNotification)) { event in
            if let item = event.object as? AVPlayerItem, item === player.currentItem { interrupted = true }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { event in
            if let item = event.object as? AVPlayerItem, item === player.currentItem { dismiss() }
        }
        .onDisappear { player.pause(); player.replaceCurrentItem(with: nil) }
        .task(id: attempt) {
            loading = true
            error = nil
            do {
                let streams = try await client.streams(selection)
                if streams.isEmpty { throw SiteError("No HLS or MP4 video is available for this title.") }
                var position = CMTime.zero
                for stream in streams {
                    try Task.checkCancellation()
                    let url = try await client.grant(stream, account: account)
                    let item = AVPlayerItem(url: url)
                    interrupted = false
                    player.replaceCurrentItem(with: item)
                    if position.seconds > 0 { player.seek(to: position, completionHandler: { _ in }) }
                    player.play()
                    var deadline = ContinuousClock.now + .seconds(18)
                    while item.status != .failed && !interrupted {
                        try await Task.sleep(for: .milliseconds(300))
                        if player.timeControlStatus == .playing { loading = false }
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
