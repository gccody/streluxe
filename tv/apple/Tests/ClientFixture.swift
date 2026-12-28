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
        precondition(url.host() == "watch.invalid")
        var headers = ["Content-Type": "application/json"]
        var status = 200
        var json = "{}"
        if url.path != "/api/account/login" && !url.path.contains("/pair-") {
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
        case "/api/watch/tv/42":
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
                json = #"{"position":87}"#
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
        try await scoped.checkpoint(episode, account: account, at: 87, duration: 600)
        let offset = try await scoped.resume(episode, account: account)
        precondition(offset == 87)
        let offers = try await client.streams(Selection(title: title, season: season.id, episode: 3))
        precondition(offers.map(\.id) == [2, 3])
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
