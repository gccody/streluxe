import Foundation

private let site = "https://watch.invalid"
private let key = String(repeating: "k", count: 43)
private let token = String(repeating: "t", count: 43)
private let title = #"{"id":42,"mediaType":"tv","title":"A+B","year":"2025","overview":"Example"}"#

/// Run the real client on macOS without making network requests.
private final class Fixture: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        precondition(url.host() == "watch.invalid" || url.host() == "api.theintrodb.org")
        var headers = ["Content-Type": "application/json"]
        var status = 200
        var json = "{}"
        if url.host() == "api.theintrodb.org" {
            precondition(request.value(forHTTPHeaderField: "Cookie") == nil)
        } else if url.path != "/api/account/login" && !url.path.contains("/pair-") {
            precondition(request.value(forHTTPHeaderField: "Cookie") == "__Host-session=" + token)
        }
        var body: [String: Any] = [:]
        if request.httpMethod == "POST" {
            precondition(request.value(forHTTPHeaderField: "Origin") == site)
            precondition(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
            if let data = request.httpBody {
                body = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
            } else if let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                body = try! JSONSerialization.jsonObject(with: stream) as! [String: Any]
            }
        }
        switch url.path {
        case "/v4/media":
            precondition(url.query == "tmdb_id=42&duration_ms=600000&details=true&season=2&episode=3")
            json = #"{"intro":[{"start_ms":null,"end_ms":23000}],"credits":[{"start_ms":-1,"end_ms":null}]}"#
        case "/api/segments/tv/42":
            precondition(url.query == "season=2&episode=3")
            json = #"{"intro":[{"start_ms":0,"end_ms":40000}],"credits":[{"start_ms":500000,"end_ms":550000},{"start_ms":570000,"end_ms":null}]}"#
        case "/api/account/pair-start":
            precondition(body["device"] as? String == "Apple TV")
            json = #"{"code":"ABCDE23456","proof":"private","image":"png"}"#
        case "/api/account/pair-poll":
            precondition(body["proof"] as? String == "private")
            json = #"{"pending":false}"#
            headers["Set-Cookie"] = "__Host-session=\(token); Path=/; HttpOnly; SameSite=Lax; Secure"
        case "/api/account/login":
            precondition(body["secret"] as? String == key)
            headers["Set-Cookie"] = "__Host-session=\(token); Path=/; HttpOnly; SameSite=Lax; Secure"
        case "/api/account/me":
            json = #"{"id":"42","name":"Member","kids":"child","adult":0}"#
        case "/api/home":
            json = #"{"rows":[{"id":"tv","title":"Series","items":[\#(title)]}]}"#
        case "/api/search":
            precondition(url.query == "q=A%2BB")
            json = #"{"results":[\#(title)]}"#
        case "/api/title/tv/42":
            json = #"{"seasons":[{"seasonNumber":2,"name":"Season 2","episodeCount":12}],"nextAir":{"date":"2999-01-01","season":2,"episode":4}}"#
        case "/api/stream/2/subtitles.json":
            json = #"{"tracks":[{"language":"es","label":"Spanish","file":"123-\#(token)"},{"language":"en","label":"Bad","file":"../other"}]}"#
        case "/api/stream/2/subtitles/123-\(token).json":
            json = #"[{"start":1.25,"end":2,"text":"Hola"}]"#
        case "/api/watch/tv/42":
            precondition(url.query?.contains("language=") == true)
            precondition(url.query?.contains("season=2&episode=3") == true)
            json = #"{"streams":[{"id":1,"format":"mkv"},{"id":2,"format":"hls"},{"id":3,"format":"mp4"}]}"#
        case "/api/account/cast":
            precondition(body["account"] as? String == "42")
            let id = body["stream"] as! Int
            switch id {
            case 2, 3:
                let suffix = id == 2 ? "m3u8" : "mp4"
                json = #"{"url":"\#(site)/api/cast/\#(token)/video.\#(suffix)","expires":4102444800}"#
            case 4: status = 403
            case 5: json = #"{"url":"https://other.invalid/api/cast/video.mp4","expires":4102444800}"#
            case 6: json = #"{"url":"\#(site)/api/cast/video.mp4","expires":1}"#
            default: fatalError("Unsupported format")
            }
        case "/api/account/tv-history":
            precondition(body["profile"] as? String == "child")
            if body["mode"] as? String == "save" {
                precondition(body["position"] as? Int == 87 && body["episode"] as? Int == 3)
            } else if body["mode"] as? String == "resume" {
                json = #"{"position":87,"markers":{"start":1000,"end":20000,"credits":510000}}"#
            } else {
                json = #"{"profiles":[{"id":"child","name":"Kid"}],"rows":[]}"#
            }
        case "/api/account/logout":
            precondition(body["account"] as? String == "42")
        default: fatalError("Unexpected API call")
        }
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: headers)!
        client!.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client!.urlProtocol(self, didLoad: Data(json.utf8))
        client!.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@main
struct Check {
    static func main() async throws {
        for invalid in ["http://watch.invalid", site + "/login", "https://user@watch.invalid", site + "?x=2"] {
            precondition((try? Client.origin(invalid)) == nil)
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [Fixture.self]
        config.httpCookieStorage = nil
        let guest = Client(Credentials(origin: site, token: ""), session: URLSession(configuration: config))
        let challenge = try await guest.startPair()
        let paired = try await guest.pollPair(challenge)
        precondition(paired?.credentials.token == token)
        let client = try await Client.login(site: site + "/", key: key, session: URLSession(configuration: config))
        let account = try await client.me()
        precondition(account.id == "42" && account.kids == "child")
        let title = try await client.shelves(search: nil)[0].items[0]
        let hit = try await client.shelves(search: "A+B")[0].items[0]
        precondition(hit == title)
        let season = try await client.seasons(title)[0]
        precondition(season.episodeCount == 3)
        let scoped = Client(client.credentials, profile: "child", session: URLSession(configuration: config))
        let history = try await scoped.history(account)
        precondition(history.profiles.first?.id == "child")
        let episode = Selection(title: title, season: season.id, episode: 3, seasons: [season])
        precondition(episode.next == nil)
        precondition(Selection(title: title, season: 2, episode: 2, seasons: [season]).next?.episode == 3)
        var ranges: [SkipSegment] = []
        await scoped.segments(episode, duration: 600) { ranges = $0 }
        precondition(ranges.map(\.end) == [23, 550, 600])
        precondition(!ranges.contains { $0.start <= 560 && $0.end > 560 })
        try await scoped.checkpoint(episode, account: account, at: 87, duration: 600)
        let offset = try await scoped.resume(episode, account: account)
        precondition(offset.position == 87)
        let adjusted = offset.applyingMarkers(to: ranges, duration: 600)
        precondition(adjusted.map(\.start) == [1, 510, 570])
        precondition(adjusted.map(\.end) == [20, 550, 600])
        let offers = try await client.streams(Selection(title: title, season: season.id, episode: 3))
        precondition(offers.map(\.id) == [2, 3])
        let tracks = try await client.captions(offers[0])
        precondition(tracks.count == 1 && tracks[0].language == "es")
        let cues = try await client.cues(tracks[0], for: offers[0])
        precondition(cues.first?.start == 1.25 && cues.first?.text == "Hola")
        for offer in offers {
            let url = try await client.grant(offer, account: account)
            precondition(url.pathExtension == (offer.id == 2 ? "m3u8" : "mp4"))
        }
        for id in 4...6 {
            do {
                _ = try await client.grant(Stream(id: id, format: "mp4"), account: account)
                fatalError("Expected denial")
            } catch is SiteError {}
        }
        try await client.logout(account)
        print("Login, catalog, search, episodes, approved playback grants, denials and logout passed.")
    }
}
