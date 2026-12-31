import Foundation

struct Account: Decodable {
    let id: String
    let name: String
    let kids: String?
}

struct ViewerProfile: Decodable, Identifiable {
    let id: String
    let name: String
}

struct TVHistory: Decodable {
    let profiles: [ViewerProfile]
    let rows: [Shelf]
}

struct Title: Decodable, Hashable {
    enum Kind: String, Decodable { case movie, tv }
    let id: Int
    let mediaType: Kind
    let title: String
    let year: String?
    let overview: String
    let posterPath: String?
    let backdropPath: String?

    let resumeSeason: Int?
    let resumeEpisode: Int?
    let resumePosition: Int?

    var key: String { "\(mediaType.rawValue)/\(id)" }
    var artwork: URL? {
        guard let path = backdropPath ?? posterPath else { return nil }
        return URL(string: "https://image.tmdb.org/t/p/w780")?.appendingPathComponent(path)
    }
}

struct Shelf: Decodable, Identifiable {
    let id: String
    let title: String
    let items: [Title]
}

struct Season: Decodable, Identifiable {
    let seasonNumber: Int
    let name: String
    let episodeCount: Int
    var id: Int { seasonNumber }
}

struct Detail: Decodable {
    struct Upcoming: Decodable {
        let season: Int
        let episode: Int
        let date: String
    }
    let seasons: [Season]
    let nextAir: Upcoming?

    var available: [Season] {
        let today = Date.now.ISO8601Format(Date.ISO8601FormatStyle(timeZone: .current).year().month().day())
        return seasons.compactMap { season in
            var count = season.episodeCount
            if let nextAir, nextAir.date > today {
                if season.id > nextAir.season { return nil }
                if season.id == nextAir.season { count = min(count, nextAir.episode - 1) }
            }
            guard count > 0 else { return nil }
            return Season(seasonNumber: season.id, name: season.name, episodeCount: count)
        }.sorted { $0.id < $1.id }
    }
}

struct Selection: Identifiable {
    let id = UUID()
    let title: Title
    var season: Int?
    var episode: Int?
    var seasons: [Season] = []

    var next: Selection? {
        guard let season, let episode else { return nil }
        for part in seasons where part.id >= season {
            let number = part.id == season ? episode + 1 : 1
            if number <= part.episodeCount {
                return Selection(title: title, season: part.id, episode: number, seasons: seasons)
            }
        }
        return nil
    }
}

struct ResumePoint: Decodable {
    struct Markers: Decodable { let start, end, credits: Double }
    let position: Int
    let markers: Markers?

    func applyingMarkers(to ranges: [SkipSegment], duration: Double) -> [SkipSegment] {
        guard let markers else { return ranges }
        var result = ranges.sorted { $0.start < $1.start }
        if markers.start < markers.end, markers.end / 1000 < duration {
            result.removeAll { $0.kind == .intro }
            result.insert(SkipSegment(kind: .intro, start: markers.start / 1000, end: markers.end / 1000), at: 0)
        }
        let start = markers.credits / 1000
        if start > 0, start < duration {
            if let index = result.firstIndex(where: { $0.kind == .credits }) {
                if start < result[index].end {
                    result[index] = SkipSegment(kind: .credits, start: start, end: result[index].end)
                }
            } else {
                result.append(SkipSegment(kind: .credits, start: start, end: duration))
            }
        }
        return result
    }
}

struct SkipSegment: Equatable {
    enum Kind: String { case credits, intro, recap }
    let kind: Kind
    let start: Double
    let end: Double
    var label: String { "Skip " + kind.rawValue }

    static func decode(_ data: Data, duration: Double) -> [SkipSegment] {
        struct Range: Decodable {
            let start_ms: Double?
            let end_ms: Double?
            enum CodingKeys: CodingKey { case start_ms, end_ms }
            init(from decoder: Decoder) throws {
                let fields = try decoder.container(keyedBy: CodingKeys.self)
                start_ms = try fields.decode(Double?.self, forKey: .start_ms)
                end_ms = try fields.decode(Double?.self, forKey: .end_ms)
            }
        }
        struct Times: Decodable {
            let group_duration_ms: Double?
            let intro, recap, credits: [Range]?
        }
        guard let times = try? JSONDecoder().decode(Times.self, from: data) else { return [] }
        if let runtime = times.group_duration_ms, runtime > 0, abs(runtime / 1000 - duration) > 30 { return [] }
        func ranges(_ entries: [Range]?, _ kind: Kind) -> [SkipSegment] {
            (entries ?? []).compactMap { range in
                let start = (range.start_ms ?? 0) / 1000
                let end = range.end_ms.map { $0 / 1000 } ?? duration
                guard start >= 0, start < end, end <= duration + (kind == .credits ? 1 : 0),
                      kind == .credits ? start > 0 : range.end_ms != nil else { return nil }
                return SkipSegment(kind: kind, start: start, end: min(end, duration))
            }
        }
        return ranges(times.credits, .credits) + ranges(times.intro, .intro) + ranges(times.recap, .recap)
    }
}

struct Caption: Decodable, Equatable {
    let file: String
    let label: String
    let language: String
}

struct CaptionCue: Decodable {
    let start: Double
    let end: Double
    let text: String
}

struct Stream: Decodable {
    let id: Int
    let format: String
}

struct SiteError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct PairChallenge: Decodable {
    let code: String
    let proof: String
    let image: String
}

struct Credentials: Codable {
    let origin: String
    let token: String
}

struct Client {
    private static let transport: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 45
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()
    let credentials: Credentials
    let profile: String?
    private let session: URLSession

    init(_ credentials: Credentials, profile: String? = nil, session: URLSession? = nil) {
        self.credentials = credentials
        self.profile = profile
        self.session = session ?? Self.transport
    }

    static func origin(_ input: String) throws -> String {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: trimmed),
              parts.scheme?.lowercased() == "https", let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              ["", "/"].contains(parts.percentEncodedPath),
              let url = parts.url, let name = url.host()?.lowercased() else {
            throw SiteError("Use your site's HTTPS address, such as https://watch.example.com.")
        }
        let port = parts.port.flatMap { $0 == 443 ? nil : ":\($0)" } ?? ""
        return "https://" + name + port
    }

    static func login(site: String, key: String, session: URLSession? = nil) async throws -> Client {
        let origin = try Self.origin(site)
        let secret = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard secret.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil else {
            throw SiteError("Enter your 43-character sign-in key.")
        }
        let guest = Client(Credentials(origin: origin, token: ""), session: session)
        let (_, response) = try await guest.request("/api/account/login", body: ["secret": secret])
        return try guest.signedIn(response)
    }

    func startPair() async throws -> PairChallenge {
        let (data, _) = try await request("/api/account/pair-start", body: ["device": "Apple TV"])
        return try JSONDecoder().decode(PairChallenge.self, from: data)
    }

    func pollPair(_ challenge: PairChallenge) async throws -> Client? {
        struct Status: Decodable { let pending: Bool }
        let (data, response) = try await request("/api/account/pair-poll", body: ["proof": challenge.proof])
        if try JSONDecoder().decode(Status.self, from: data).pending { return nil }
        return try signedIn(response)
    }

    private func signedIn(_ response: HTTPURLResponse) throws -> Client {
        guard let header = response.value(forHTTPHeaderField: "Set-Cookie"), let url = response.url,
              let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: url)
                .first(where: { $0.name == "__Host-session" && $0.isSecure }),
              cookie.value.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil else {
            throw SiteError("The site did not return a valid session.")
        }
        return Client(Credentials(origin: credentials.origin, token: cookie.value), session: session)
    }

    private func request(_ path: String, query: [URLQueryItem] = [],
                         body: [String: Any]? = nil) async throws -> (Data, HTTPURLResponse) {
        guard var parts = URLComponents(string: credentials.origin + path) else { throw URLError(.badURL) }
        if !query.isEmpty {
            parts.queryItems = query
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let url = parts.url else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        if !credentials.token.isEmpty {
            request.setValue("__Host-session=" + credentials.token, forHTTPHeaderField: "Cookie")
        }
        if let body {
            request.httpMethod = "POST"
            request.setValue(credentials.origin, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        try Task.checkCancellation()
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        switch http.statusCode {
        case 200: return (data, http)
        case 401: throw SiteError(credentials.token.isEmpty ? "Check the site and sign-in key." :
            "This session has expired. Sign out in Account, then sign in again.")
        case 410: throw SiteError("Code expired. Request a new code.")
        case 403: throw SiteError("This title is unavailable. Check the approved titles on your site.")
        default: throw SiteError("The site could not complete this request. Try again.")
        }
    }

    func me() async throws -> Account {
        let (data, _) = try await request("/api/account/me")
        return try JSONDecoder().decode(Account.self, from: data)
    }

    func shelves(search: String?) async throws -> [Shelf] {
        if let search {
            struct Results: Decodable { let results: [Title] }
            let (data, _) = try await request("/api/search", query: [.init(name: "q", value: search)])
            let items = try JSONDecoder().decode(Results.self, from: data).results
            return items.isEmpty ? [] : [Shelf(id: "search", title: "Search results", items: items)]
        }
        struct Home: Decodable { let rows: [Shelf] }
        let (data, _) = try await request("/api/home")
        return try JSONDecoder().decode(Home.self, from: data).rows.filter { !$0.items.isEmpty }
    }

    func seasons(_ title: Title) async throws -> [Season] {
        let (data, _) = try await request("/api/title/" + title.key)
        return try JSONDecoder().decode(Detail.self, from: data).available
    }

    func segments(_ selection: Selection, duration: Double,
                  publish: @MainActor ([SkipSegment]) -> Void) async {
        guard duration.isFinite, duration > 0, duration < 1_000_000 else { return }
        var episode = ""
        if let season = selection.season, let number = selection.episode {
            episode = "season=\(season)&episode=\(number)"
        }
        let query = "tmdb_id=\(selection.title.id)&duration_ms=\(Int((duration * 1000).rounded()))&details=true"
        let url = "https://api.theintrodb.org/v4/media?" + query + (episode.isEmpty ? "" : "&" + episode)
        // Never send the site's Cookie header to the public API.
        var primary: [SkipSegment] = []
        if let url = URL(string: url),
           let (data, response) = try? await session.data(for: URLRequest(url: url, timeoutInterval: 4)),
           (response as? HTTPURLResponse)?.statusCode == 200 {
            primary = SkipSegment.decode(data, duration: duration)
        }
        guard !Task.isCancelled else { return }
        await publish(primary)
        guard !primary.contains(where: { $0.kind == .credits }) ||
            (!episode.isEmpty && !primary.contains(where: { $0.kind == .intro })) else { return }
        let path = "/api/segments/" + selection.title.key + (episode.isEmpty ? "" : "?" + episode)
        guard let (data, _) = try? await request(path), !Task.isCancelled else { return }
        let missing = SkipSegment.decode(data, duration: duration).filter { other in
            !primary.contains { $0.kind == other.kind || ($0.start < other.end && other.start < $0.end) }
        }
        await publish(primary + missing)
    }

    func captions(_ stream: Stream) async throws -> [Caption] {
        struct Directory: Decodable { let tracks: [Caption] }
        let (data, _) = try await request("/api/stream/\(stream.id)/subtitles.json")
        return try JSONDecoder().decode(Directory.self, from: data).tracks.filter {
            $0.file.range(of: #"^[0-9]{1,15}-[a-zA-Z0-9_-]{43}$"#, options: .regularExpression) != nil
        }
    }

    func cues(_ track: Caption, for stream: Stream) async throws -> [CaptionCue] {
        let (data, _) = try await request("/api/stream/\(stream.id)/subtitles/\(track.file).json")
        return try JSONDecoder().decode([CaptionCue].self, from: data)
    }

    func streams(_ selection: Selection) async throws -> [Stream] {
        struct Offers: Decodable { let streams: [Stream] }
        var query = [URLQueryItem(name: "title", value: selection.title.title),
                     URLQueryItem(name: "language", value: Locale.preferredLanguages.first)]
        if let year = selection.title.year { query.append(.init(name: "year", value: year)) }
        if let season = selection.season, let episode = selection.episode {
            query += [.init(name: "season", value: String(season)), .init(name: "episode", value: String(episode))]
        }
        let (data, _) = try await request("/api/watch/" + selection.title.key, query: query)
        let all = try JSONDecoder().decode(Offers.self, from: data).streams
        return all.filter { $0.id > 0 && ["hls", "mp4"].contains($0.format) }
    }

    func grant(_ stream: Stream, account: Account) async throws -> URL {
        struct Grant: Decodable { let url: URL; let expires: TimeInterval }
        let (data, _) = try await request("/api/account/cast", body: ["stream": stream.id, "account": account.id])
        let grant = try JSONDecoder().decode(Grant.self, from: data)
        guard grant.expires > Date.now.timeIntervalSince1970,
              grant.url.absoluteString.hasPrefix(credentials.origin + "/api/cast/") else {
            throw SiteError("The playback link is unavailable. Please try again.")
        }
        return grant.url
    }

    private func historyBody(_ account: Account, _ selection: Selection? = nil) -> [String: Any] {
        var body: [String: Any] = ["account": account.id]
        body["profile"] = profile
        if let selection {
            body["mediaType"] = selection.title.mediaType.rawValue
            body["id"] = selection.title.id
            body["season"] = selection.season
            body["episode"] = selection.episode
        }
        return body
    }

    func history(_ account: Account) async throws -> TVHistory {
        let (data, _) = try await request("/api/account/tv-history", body: historyBody(account))
        return try JSONDecoder().decode(TVHistory.self, from: data)
    }

    func resume(_ choice: Selection, account: Account) async throws -> ResumePoint {
        var body = historyBody(account, choice)
        body["mode"] = "resume"
        let (data, _) = try await request("/api/account/tv-history", body: body)
        return try JSONDecoder().decode(ResumePoint.self, from: data)
    }

    func checkpoint(_ choice: Selection, account: Account, at position: Int, duration: Int) async throws {
        let title = choice.title
        var body = historyBody(account, choice)
        body["mode"] = "save"
        body["item"] = ["title": title.title, "overview": title.overview, "year": title.year,
                        "posterPath": title.posterPath, "backdropPath": title.backdropPath].compactMapValues { $0 }
        body["seasons"] = choice.seasons.map { ["number": $0.id, "episodes": $0.episodeCount] }
        body["position"] = position
        body["duration"] = duration
        _ = try await request("/api/account/tv-history", body: body)
    }

    func logout(_ account: Account) async throws {
        _ = try await request("/api/account/logout", body: ["account": account.id])
    }
}
