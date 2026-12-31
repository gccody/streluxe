' Checks components/Model.brs. See the README for how to run it.

sub check(ok as boolean, name as string)
    if ok then return
    print "FAIL "; name
    stop
end sub

sub main()
    checkAccess()
    checkSources()
    checkEpisodes()
    checkSegments()
    checkLevels()
    checkWording()
    checkLettering()
    print "Roku model tests passed"
end sub

sub checkAccess()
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
    grant = {url: site + "/api/cast/" + key + "/video.m3u8", expires: 1001}
    check(validGrant(grant, site, "hls", 1000), "HLS grant")
    check(not validGrant(grant, site, "mp4", 1000), "wrong format")
    check(not validGrant(grant, site, "hls", 1001), "expired grant")
    check(not validGrant(grant, "https://watch.example", "hls", 1000), "wrong origin")
    check(not validGrant({url: grant.url + "?next=https://elsewhere.example", expires: 1001}, site, "hls", 1000), "extended grant")
end sub

sub checkSources()
    site = "https://watch.example.org"
    film = {id: 7, title: "A+B & C", mediaType: "movie", year: "1999"}
    check(watchPath(film, 0, 0) = "/api/watch/movie/7?title=A%2BB%20%26%20C&year=1999", "film path")
    series = {id: 42, title: "Show", mediaType: "tv", year: ""}
    check(watchPath(series, 2, 5, 48) = "/api/watch/tv/42?title=Show&runtime=48&season=2&episode=5", "episode path")
    streams = [{id: 1, format: "mkv", label: "1080p"}, {id: 2, format: "hls", label: "1080p " + chr(183) + " German"}, {id: 3, format: "mp4", label: "2160p HEVC"}, {id: 4, format: "mp4", label: "1080p"}, {id: 0, format: "mp4"}, "broken"]
    check(idsOf(playable({streams: streams})) = "3 4 2", "dubbed sources come last")
    check(idsOf(playable({streams: streams}, false)) = "4 2 3", "HEVC comes after what this player can decode")
    streams[1].audioLanguages = ["de"]
    check(idsOf(playable({streams: streams})) = "2 3 4", "keep the requested language first")
    ref = "123-" + string(43, "a")
    tracks = captionTracks(site + "/api/cast/test/video.mp4", [{file: ref, iso3: "spa", label: "Spanish"}, {file: "../bad"}])
    check(tracks.count() = 1 and tracks[0].language = "spa", "only signed subtitle names")
    check(tracks[0].trackName = site + "/api/cast/test/subtitles/" + ref + ".srt", "captions use the grant")
    check(playable({}).count() = 0, "no sources")
end sub

function idsOf(items as object) as string
    ids = []
    for each item in items
        ids.push(item.id.toStr())
    end for
    return ids.join(" ")
end function

sub checkEpisodes()
    detail = {seasons: [{seasonNumber: 3, episodeCount: 8}, {seasonNumber: 0, episodeCount: 4}, {seasonNumber: 2, episodeCount: 12}, {seasonNumber: 1, episodeCount: 6}], nextAir: {date: "2030-01-01", season: 2, episode: 4}}
    seasons = availableSeasons(detail, "2026-01-01")
    check(seasons.count() = 2 and seasons[0].season = 1 and seasons[1].episodes = 3, "unaired episodes and specials")
    check(followingEpisode(seasons, 2, 2).episode = 3, "next episode")
    check(followingEpisode(seasons, 1, 6).season = 2, "next season")
    check(followingEpisode(seasons, 2, 3) = invalid, "last episode")
end sub

sub checkSegments()
    spans = segmentRanges(parseJson("{""intro"":[{""start_ms"":null,""end_ms"":12000}],""credits"":[{""start_ms"":80000,""end_ms"":90000},{""start_ms"":95000,""end_ms"":null}]}"), 100)
    check(spans.count() = 3, "multiple segments")
    check(activeSegment(spans, 0, 100).finish = 12, "intro starts at zero")
    check(activeSegment(spans, 80, 100).finish = 90, "skip to scene")
    check(activeSegment(spans, 90, 100) = invalid, "watch scene")
    check(activeSegment(spans, 96, 100).finish = 100, "final credits")
    more = segmentRanges({intro: [{start_ms: 0, end_ms: 4000}], recap: [{start_ms: 14000, end_ms: 23000}]}, 100)
    check(mergeSegments(spans, more).count() = 4, "only missing sections")
    check(segmentRanges({credits: [{start_ms: -1, end_ms: 90000}, {start_ms: 10}]}, 100).count() = 0, "bad timestamps")
    check(not offersNext(spans, 85, 100), "a scene follows these credits")
    check(offersNext(spans, 95, 100), "next episode during the final credits")
    check(not offersNext([], 2900, 3000) and offersNext([], 2961, 3000), "next episode without known credits")
    check(not offersNext([], 580, 600) and offersNext([], 588, 600), "next episode of a short one")
end sub

sub checkLevels()
    lines = ["#EXTM3U", "#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=854x480,CODECS=""avc1.4d401f,mp4a.40.2""", "480.m3u8", "#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x800", "a.m3u8", "#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x800", "b.m3u8", "#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100000,RESOLUTION=1280x720,URI=""i.m3u8"""]
    levels = playlistLevels(lines.join(chr(13) + chr(10)))
    check(levels.count() = 2 and levels[0].bandwidth = 6000000 and levels[0].label = "800p" and levels[1].label = "480p", "one level per picture size, the largest first")
    sizes = playlistLevels("#EXT-X-STREAM-INF:BANDWIDTH=4800000,RESOLUTION=1920x1080" + chr(10) + "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480" + chr(10) + "#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720")
    check(sizes[0].least = 3400 and sizes[0].most = 0 and sizes[1].least = 1400 and sizes[1].most = 3400 and sizes[2].least = 0 and sizes[2].most = 1400, "bounds halfway to the neighbours")
    check(playlistLevels("#EXTM3U" + chr(10) + "#EXTINF:6," + chr(10) + "a.ts").count() = 0 and playlistLevels("").count() = 0, "no levels")
end sub

sub checkWording()
    check(runtimeText(45) = "45m" and runtimeText(120) = "2h" and runtimeText(166) = "2h 46m", "runtime")
    check(timeLeft(3590, 3600) = "1m left" and timeLeft(0, 5400) = "1h 30m left", "time left")
    check(episodeCode(1, 2) = "S1 E2" and episodeText(1, 2) = "Season 1, Episode 2", "episode")
    check(clockText(9) = "0:09" and clockText(1330) = "22:10" and clockText(3730.6) = "1:02:10", "position")
    check(plural(1, "source") = "1 source" and plural(3, "source") = "3 sources", "plural")
    check(scoreText(8.349) = "8.3" and scoreText(7) = "7.0" and scoreText(0) = "" and scoreText(invalid) = "", "score")
    check(longDate("2027-01-04") = "4 January 2027" and longDate("soon") = "", "date")
    check(shortDate("2027-11-14") = "14 Nov" and shortDate("") = "Upcoming", "short date")
    check(joined(["2021", "", "Film"], ", ") = "2021, Film", "joined")
end sub

sub checkLettering()
    check(isPlain("It's 9-1-1!") and isPlain("") and not isPlain("Amélie") and not isPlain("It’s"), "plain text")
    check(capitals("Mad Max 2: it's back") = "MAD MAX 2: IT'S BACK", "plain capitals")
    check(capitals("Amélie žižek") = "AMÉLIE ŽIŽEK", "capitals with accents")
    check(capitals("Łódź 2: ça va?") = "ŁÓDŹ 2: ÇA VA?", "more capitals with accents")
    check(fontCovers("Mad Max 2") and fontCovers("Amélie: “Žižek” – 2…"), "Latin text")
    check(not fontCovers("千と千尋") and not fontCovers("Брат"), "text for the system font")
    check(not fontCovers("five." + chr(8288)) and not fontCovers("co" + chr(173) + "operate"), "marks no font should draw")
    check(withoutMarks(chr(65279) + "co" + chr(173) + "operate, “five”" + chr(8288) + "…" + chr(8203)) = "cooperate, “five”…", "text without marks")
    check(withoutMarks("千と千尋" + chr(8207)) = "千と千尋", "marks around other scripts")
    check(paragraph("  Born in Paris." + chr(13) + chr(10) + chr(13) + chr(10) + "Moved" + chr(9) + "away.  ") = "Born in Paris. Moved away.", "one paragraph")
    check(paragraph("at age five. " + chr(8288) + " The eldest") = "at age five. The eldest", "a mark between two spaces")
    check(paragraph("As it is.") = "As it is." and paragraph(invalid) = "" and paragraph("") = "", "plain paragraph")
end sub
