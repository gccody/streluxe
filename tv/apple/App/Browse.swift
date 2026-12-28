import SwiftUI

struct Browse: View {
    let client: Client
    let account: Account
    let searching: Bool

    @State private var query = ""
    @State private var shelves: [Shelf] = []
    @State private var loading = false
    @State private var lastQuery: String?
    @State private var error: String?
    @State private var attempt = 0

    private var text: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if searching {
                    TextField("Search movies and shows", text: $query)
                        .frame(maxWidth: 980)
                        .autocorrectionDisabled()
                }
                if loading {
                    ProgressView("Loading…")
                } else if let error {
                    Text(error)
                    Button("Try again") { attempt += 1 }
                } else if shelves.isEmpty {
                    if !searching || !text.isEmpty {
                        Text(searching ? "No results. Try another title." : "No titles available.")
                        Button("Refresh") { attempt += 1 }
                    }
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 22) {
                            ForEach(shelves) { shelf in
                                Text(shelf.title).font(.title2.bold())
                                ScrollView(.horizontal) {
                                    LazyHStack(spacing: 36) {
                                        ForEach(shelf.items, id: \.key) { title in
                                            NavigationLink(value: title) {
                                                VStack(alignment: .leading) {
                                                    Artwork(title: title, width: 385)
                                                    Text(title.title).font(.headline).lineLimit(1)
                                                    Text([title.mediaType == .tv ? "Series" : "Movie", title.year]
                                                        .compactMap { $0 }.joined(separator: "  ·  "))
                                                        .font(.caption).foregroundStyle(.secondary)
                                                }.frame(width: 385, alignment: .leading)
                                            }.buttonStyle(.card)
                                        }
                                    }.padding(.vertical, 22)
                                }.scrollClipDisabled()
                            }
                        }.padding(.top, 28)
                    }
                }
                Spacer(minLength: 0)
            }
            .navigationDestination(for: Title.self) { title in
                TitleView(client: client, account: account, title: title)
            }
            .task(id: "\(attempt)-\(text)") {
                if searching && lastQuery == text && !shelves.isEmpty { return }
                error = nil
                shelves = []
                if searching && text.isEmpty { loading = false; return }
                loading = true
                do {
                    if searching { try await Task.sleep(for: .milliseconds(350)) }
                    let rows = try await client.shelves(search: searching ? text : nil)
                    try Task.checkCancellation()
                    lastQuery = text
                    shelves = searching ? rows : try await client.history(account).rows + rows
                } catch {
                    if Task.isCancelled { return }
                    self.error = error.localizedDescription
                }
                loading = false
            }
        }
    }
}

private struct Artwork: View {
    let title: Title
    let width: CGFloat

    var body: some View {
        AsyncImage(url: title.artwork) { result in
            if let image = result.image {
                image.resizable().scaledToFill()
            } else {
                ZStack {
                    Color.white.opacity(0.1)
                    Image(systemName: title.mediaType == .tv ? "tv" : "film").font(.largeTitle)
                }
            }
        }
        .frame(width: width, height: width * 9 / 16)
        .clipShape(RoundedRectangle(cornerRadius: 14))
        .accessibilityHidden(true)
    }
}

private struct TitleView: View {
    let client: Client
    let account: Account
    let title: Title

    @State private var selection: Selection?
    @State private var seasons: [Season]?
    @State private var current: Season?
    @State private var error: String?
    @State private var attempt = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 36) {
                HStack(spacing: 56) {
                    Artwork(title: title, width: 630)
                    VStack(alignment: .leading, spacing: 20) {
                        Text(title.title).font(.largeTitle.bold()).lineLimit(2)
                        if let year = title.year { Text(year).foregroundStyle(.secondary) }
                        Text(title.overview).lineLimit(5)
                        if title.mediaType == .movie {
                            Button((title.resumePosition ?? 0) > 0 ? "Resume" : "Play", systemImage: "play.fill") { selection = Selection(title: title) }
                        }
                    }
                    Spacer()
                }
                if title.mediaType == .tv {
                    if let error {
                        Text(error)
                        Button("Try again") { attempt += 1 }
                    } else if let seasons {
                        if let number = title.resumeSeason, let ep = title.resumeEpisode,
                           seasons.contains(where: { $0.id == number && ep > 0 && ep <= $0.episodeCount }) {
                            Button("Continue S\(number) E\(ep)", systemImage: "play.fill") {
                                selection = Selection(title: title, season: number, episode: ep, seasons: seasons)
                            }
                        }
                        if seasons.isEmpty { Text("No episodes available yet.") }
                        ScrollView(.horizontal) {
                            HStack(spacing: 32) {
                                ForEach(seasons) { season in
                                    Button(season.name) { current = season }
                                        .tint(current?.id == season.id ? .red : .gray)
                                }
                            }.padding(.vertical, 24)
                        }.scrollClipDisabled()
                        if let current {
                            Text(current.name).font(.title2.bold())
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 265), spacing: 36)], spacing: 32) {
                                ForEach(1...current.episodeCount, id: \.self) { episode in
                                    Button("Episode \(episode)") {
                                        selection = Selection(title: title, season: current.id, episode: episode, seasons: seasons)
                                    }
                                }
                            }.id(current.id)
                        }
                    } else { ProgressView("Loading episodes…") }
                }
            }.padding(36)
        }
        .task(id: attempt) {
            guard title.mediaType == .tv, seasons == nil else { return }
            error = nil
            do {
                let available = try await client.seasons(title)
                seasons = available
                current = available.first { $0.id > 0 } ?? available.first
            } catch {
                if !Task.isCancelled { self.error = error.localizedDescription }
            }
        }
        .fullScreenCover(item: $selection) { choice in
            Player(client: client, account: account, selection: choice)
        }
    }
}
