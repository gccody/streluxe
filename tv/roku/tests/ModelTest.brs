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
    check(followingEpisode(seasons, 2, 2).episode = 3, "next episode")
    check(followingEpisode(seasons, 2, 3) = invalid, "last episode")
    spans = segmentRanges(parseJson("{""intro"":[{""start_ms"":null,""end_ms"":12000}],""credits"":[{""start_ms"":80000,""end_ms"":90000},{""start_ms"":95000,""end_ms"":null}]}"), 100)
    check(spans.count() = 3, "multiple segments")
    check(activeSegment(spans, 0, 100).finish = 12, "intro starts at zero")
    check(activeSegment(spans, 80, 100).finish = 90, "skip to scene")
    check(activeSegment(spans, 90, 100) = invalid, "watch scene")
    check(activeSegment(spans, 96, 100).finish = 100, "final credits")
    more = segmentRanges({intro: [{start_ms: 0, end_ms: 4000}], recap: [{start_ms: 14000, end_ms: 23000}]}, 100)
    check(mergeSegments(spans, more).count() = 4, "only missing sections")
    check(segmentRanges({credits: [{start_ms: -1, end_ms: 90000}, {start_ms: 10}]}, 100).count() = 0, "bad timestamps")
    adjusted = applyMarkers(spans, {start: 1000, end: 9000, credits: 84000}, 100)
    check(activeSegment(adjusted, 0, 100) = invalid, "manual intro")
    check(activeSegment(adjusted, 81, 100) = invalid, "manual credits")
    check(activeSegment(adjusted, 86, 100).finish = 90, "manual credits preserve scene")
    print "Roku model tests passed"
end sub
