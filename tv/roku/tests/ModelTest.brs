sub check(ok as boolean, name as string)
    if not ok
        print "FAIL "; name
        stop
    end if
end sub

sub main()
    site = "https://watch.example.org"
    check(origin(" HTTPS://Watch.Example.Org:443/ ") = site, "normalize origin")
    check(origin(site + ":8443") = site + ":8443", "custom port")
    for each url in ["http://watch.example.org", site + "/login", site + "?test", "https://me@host", site + ":65536"]
        check(origin(url) = "", "invalid site " + url)
    end for
    key = "abcdefghijklmnopqrstuvwxyz0123456789ABC-_DE"
    check(validKey(key) and not validKey(key + "a"), "key length")
    cookie = "__Host-session=" + key + "; Path=/; HttpOnly; SameSite=Lax"
    check(readSession([{"set-cookie": cookie}]) = "", "insecure cookie")
    check(readSession([{"Set-Cookie": cookie + "; Secure"}]) = key, "session cookie")
    item = {id: 42, title: "A+B", mediaType: "tv"}
    rows = shelves({rows: [{items: []}, {title: "Test", items: [item, {id: 0}]}]}, "")
    check(rows.count() = 1 and rows[0].items.count() = 1, "home")
    check(shelves({results: [item]}, "A+B")[0].items[0].id = 42, "search")
    detail = {seasons: [{seasonNumber: 2, episodeCount: 12}, {seasonNumber: 3, episodeCount: 8}], nextAir: {date: "2030-01-01", season: 2, episode: 4}}
    seasons = availableSeasons(detail, "2026-01-01")
    check(seasons.count() = 1 and seasons[0].episodes = 3, "unaired episodes")
    streams = playable({streams: [{id: 1, format: "mkv"}, {id: 2, format: "hls"}, {id: 3, format: "mp4"}]})
    check(streams.count() = 2 and streams[0].id = 2, "supported formats")
    grant = {url: site + "/api/cast/" + key + "/video.m3u8", expires: 1001}
    check(validGrant(grant, site, "hls", 1000), "HLS grant")
    check(not validGrant(grant, site, "mp4", 1000), "wrong format")
    check(not validGrant(grant, site, "hls", 1001), "expired grant")
    check(not validGrant(grant, "https://watch.example", "hls", 1000), "wrong origin")
    print "Roku model tests passed"
end sub
