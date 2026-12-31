' Playback: finding sources, their one-time addresses, skippable parts and saving the position.
' Runs on the data thread.

' Works out what to play: where the viewer is, and what comes after it. Season and episode may
' be 0 for a series: then it carries on where the viewer is, or starts at the beginning. The
' search for sources starts right away; "grant" waits for what it finds.
sub preparePlayback(call as object)
    params = call.params
    item = m.titles[params.key]
    if item = invalid or m.account = invalid
        answer(call, {status: 404})
        return
    end if
    ' A new link ends the one before it, so an earlier search may not ask for any more.
    if m.playing <> invalid and m.playing.lookup <> invalid then m.playing.lookup.waiting = invalid
    m.playing = {key: params.key, item: item, season: params.season, episode: params.episode, seasons: [], lookup: invalid, position: 0}
    call.playing = m.playing
    call.left = 0
    if item.mediaType = "movie"
        openPart(call)
        return
    end if
    ' The season lengths tell which episode comes next. A chosen one doesn't wait for them.
    call.left++
    call.show = seasonsRead
    readTitle(params.key, call)
    if params.episode > 0 and call.playing.lookup = invalid then openPart(call)
end sub

sub seasonsRead(call as object)
    call.left--
    if m.details[call.params.key] = invalid and call.playing.episode = 0
        answer(call, {status: call.status})
    else
        chooseEpisode(call)
    end if
end sub

sub chooseEpisode(call as object)
    playing = call.playing
    detail = m.details[playing.key]
    if detail <> invalid then playing.seasons = availableSeasons(detail, localDay())
    if playing.lookup <> invalid
        prepared(call)
        return
    end if
    if playing.episode = 0
        if playing.seasons.count() = 0
            answer(call, {status: 404, reason: "No episodes have aired yet."})
            return
        end if
        playing.season = playing.seasons[0].season
        playing.episode = 1
        point = resumePoint(savedView().history[playing.key])
        if point <> invalid
            for each part in playing.seasons
                if part.season = point.season and point.episode <= part.episodes
                    playing.season = point.season
                    playing.episode = point.episode
                end if
            end for
        end if
    end if
    openPart(call)
end sub

' Looks for sources and for where the viewer was, at the same time.
sub openPart(call as object)
    playing = call.playing
    playing.lookup = findSources(playing.item, playing.season, playing.episode, call.params.again = true)
    if call.params.fresh <> true
        call.left++
        fetch({call: call, path: "/api/account/tv-history", body: historyBody("resume", playing), done: positionRead})
    end if
    prepared(call)
end sub

sub positionRead(job as object)
    playing = job.call.playing
    if job.status = 200
        playing.position = int(amount(job.data.position))
    else
        ' Better the place we remember than starting over.
        record = dictionary(savedView().history[playing.key])
        part = dictionary(dictionary(record.parts)[partKeyOf(playing)])
        if part.done <> true then playing.position = int(amount(part.position))
    end if
    job.call.left--
    prepared(job.call)
end sub

sub prepared(call as object)
    if call.left > 0 then return
    playing = call.playing
    ' A few seconds earlier helps to pick up the thread.
    position = playing.position - 4
    if position < 5 then position = 0
    response = {status: 200, position: position, season: playing.season, episode: playing.episode, nextSeason: 0, nextEpisode: 0}
    response.prefs = playerPrefs()
    response.seasons = []
    detail = m.details[playing.key]
    for each part in playing.seasons
        response.seasons.push(seasonFields(detail, part))
    end for
    following = whatFollows(playing)
    if following <> invalid
        response.nextSeason = following.season
        response.nextEpisode = following.episode
    end if
    answer(call, response)
end sub

' What the viewer likes, as the website keeps it.
function playerPrefs() as object
    prefs = savedView().prefs
    result = {autoplayNext: prefs.autoplayNext <> false, speed: 1}
    if amount(prefs.speed) >= 0.5 and amount(prefs.speed) <= 2 then result.speed = prefs.speed
    for each name in ["audio", "subtitles"]
        if type(prefs[name]) = "roAssociativeArray" then result[name] = {label: textOr(prefs[name].label), language: textOr(prefs[name].language)}
    end for
    result.subtitlesOn = prefs.subtitlesOn = true
    if textOr(prefs.subtitleSize) <> "" then result.subtitleSize = prefs.subtitleSize
    return result
end function

function whatFollows(playing as object) as dynamic
    if playing.episode = 0 then return invalid
    return followingEpisode(playing.seasons, playing.season, playing.episode)
end function

function partKeyOf(playing as object) as string
    if playing.item.mediaType = "movie" then return "film"
    return partKey(playing.season, playing.episode)
end function

function historyBody(mode as string, playing as object) as object
    ' Quote mixed-case JSON keys or BrightScript sends them in lowercase.
    body = {mode: mode, profile: m.profile, account: m.account.id, "mediaType": playing.item.mediaType, id: playing.item.id}
    if playing.item.mediaType = "tv"
        body.season = playing.season
        body.episode = playing.episode
    end if
    return body
end function

' ---------- Sources ----------

' Everything that plays a film or an episode, found the way the website does it. The site
' answers as soon as it has one source that works and keeps looking for the rest, so this asks
' again until the list is complete. What it finds is kept for a while: for coming back, and
' for the next episode, whose sources are looked up before they are needed.
function findSources(item as object, season as integer, episode as integer, again = false as boolean) as object
    key = titleKey(item)
    language = textOr(dictionary(savedView().prefs.audio).language)
    if language = "" then language = CreateObject("roDeviceInfo").getCurrentLocale()
    place = key + " " + partKey(season, episode) + " " + language
    now = m.clock.totalMilliseconds()
    for i = m.lookups.count() - 1 to 0 step -1
        known = m.lookups[i]
        if now - known.at > 600000 or (known.place = place and again)
            m.lookups.delete(i)
        else if known.place = place
            return known
        end if
    end for
    runtime = 0
    if m.details[key] <> invalid then runtime = numberOrZero(m.details[key].runtime)
    lookup = {place: place, path: watchPath(item, season, episode, runtime), sources: [], missing: 0, status: 0, looking: true, looks: 0, turn: 0, used: false, at: now, waiting: invalid}
    lookup.path += "&language=" + language.encodeUriComponent()
    m.lookups.push(lookup)
    way = "&fast=1"
    ' Who prefers the highest quality waits for the complete list.
    if savedView().prefs.bestQuality = true then way = ""
    if again then way = "&refresh=1"
    fetch({lookup: lookup, path: lookup.path + way, done: sourcesRead, seconds: 45})
    return lookup
end function

sub sourcesRead(job as object)
    lookup = job.lookup
    ' A later look that fails may still be followed by one that doesn't.
    more = lookup.looks > 0
    if job.status = 200
        found = playable(job.data, decodesHevc())
        ' The complete list has the best source first. Once playing has begun, it only adds to it.
        if lookup.used then found = withNew(lookup.sources, found)
        if found.count() > 0 then lookup.sources = found
        if type(job.data.errors) = "roArray" then lookup.missing = job.data.errors.count()
        more = job.data.partial = true
    end if
    if lookup.looks = 0 then lookup.status = job.status
    lookup.looks++
    lookup.looking = more and m.clock.totalMilliseconds() - lookup.at < 50000
    ' Nothing worth keeping: the next attempt searches again.
    if not lookup.looking and lookup.sources.count() = 0 then lookup.at = -600001
    grantWaiting(lookup)
    if not lookup.looking then return
    ' Quicker while someone is waiting for more.
    pause = 2
    if lookup.waiting = invalid then pause = 3 + 4 * lookup.looks
    lookLater(lookup, pause)
end sub

' Only the latest of these counts, so that there is never more than one look at a time.
sub lookLater(lookup as object, seconds as float)
    lookup.turn++
    postpone(seconds, lookAgain, {lookup: lookup, turn: lookup.turn})
end sub

sub lookAgain(entry as object)
    lookup = entry.lookup
    if entry.turn = lookup.turn then fetch({lookup: lookup, path: lookup.path + "&snapshot=1", done: sourcesRead, seconds: 5})
end sub

function withNew(known as object, found as object) as object
    seen = {}
    result = []
    for each list in [known, found]
        for each source in list
            id = source.id.toStr()
            if not seen.doesExist(id)
                seen[id] = true
                result.push(source)
            end if
        end for
    end for
    return result
end function

function decodesHevc() as boolean
    if m.hevc = invalid then m.hevc = CreateObject("roDeviceInfo").canDecodeVideo({codec: "hevc"}).result = true
    return m.hevc
end function

' The one-time address of the source at "index", as soon as that is known. An answer without
' an address means this one can't be opened, or with "over" that there are no more.
sub openSource(call as object)
    if m.playing = invalid or m.playing.lookup = invalid
        answer(call, {status: 404, url: "", over: true})
        return
    end if
    lookup = m.playing.lookup
    lookup.waiting = call
    grantWaiting(lookup)
    ' This one is needed now, not whenever the next look was planned.
    if lookup.waiting <> invalid and lookup.looks > 0 then lookLater(lookup, 0.5)
end sub

sub grantWaiting(lookup as object)
    call = lookup.waiting
    if call = invalid then return
    if call.params.index < lookup.sources.count()
        lookup.waiting = invalid
        lookup.used = true
        source = lookup.sources[call.params.index]
        ' Roku needs the caption list before assigning Video.content. Bound the wait and
        ' request it in parallel with the grant. The TV downloads only the selected file.
        fetch({call: call, path: "/api/stream/" + source.id.toStr() + "/subtitles.json", done: subtitlesRead, seconds: 4})
        fetch({call: call, source: source, path: "/api/account/cast", body: {account: m.account.id, stream: source.id}, done: sourceOpened})
    else if not lookup.looking
        lookup.waiting = invalid
        answer(call, {status: lookup.status, url: "", over: true})
    end if
end sub

sub sourceOpened(job as object)
    url = ""
    if job.status = 200 and validGrant(job.data, m.site, job.source.format, CreateObject("roDateTime").asSeconds()) then url = job.data.url
    job.call.video = {status: job.status, url: url, format: job.source.format, over: false}
    videoReady(job.call)
end sub

sub subtitlesRead(job as object)
    job.call.tracks = []
    if job.status = 200 and type(job.data.tracks) = "roArray" then job.call.tracks = job.data.tracks
    videoReady(job.call)
end sub

sub videoReady(call as object)
    if call.video = invalid or call.tracks = invalid then return
    if call.video.url <> "" then call.video.captions = captionTracks(call.video.url, call.tracks)
    answer(call, call.video)
end sub

' The viewer left: whatever address is still open closes.
sub closeSource(call as object)
    if m.account = invalid then return
    if m.playing <> invalid and m.playing.lookup <> invalid then m.playing.lookup.waiting = invalid
    fetch({call: call, path: "/api/account/cast", body: {account: m.account.id, stream: invalid}, done: passStatus})
end sub

' What was found so far, for the viewer to choose from. The places are those "grant" goes by.
sub listSources(call as object)
    response = {status: 200, sources: [], missing: 0, looking: false}
    if m.playing <> invalid and m.playing.lookup <> invalid
        lookup = m.playing.lookup
        response.missing = lookup.missing
        response.looking = lookup.looking
        for each source in lookup.sources
            provider = textOr(source.provider, textOr(source.source, "Source"))
            quality = textOr(source.qualityLabel)
            detail = sourceDetail(source)
            if detail = quality then detail = ""
            response.sources.push({provider: provider, quality: quality, detail: detail, format: ucase(source.format)})
        end for
        ' From here on they may only grow, or the viewer would get another one than they chose.
        lookup.used = true
    end if
    answer(call, response)
end sub

' The picture sizes of an HLS video. Its address is a link of its own, so no cookie goes along.
sub findLevels(call as object)
    fetchElsewhere({call: call, done: levelsRead, seconds: 10, text: true}, call.params.url)
end sub

sub levelsRead(job as object)
    levels = []
    if job.status = 200 then levels = playlistLevels(job.data.text)
    answer(job.call, {status: job.status, levels: levels})
end sub

' Has the next episode's sources ready by the time this one ends.
sub warmUp(call as object)
    if m.playing = invalid then return
    following = whatFollows(m.playing)
    if following <> invalid then findSources(m.playing.item, following.season, following.episode)
end sub

' ---------- Skippable parts ----------

' Answers up to twice: with what TheIntroDB knows, then with what the site adds for whatever is
' still missing.
sub findSegments(call as object)
    playing = m.playing
    if playing = invalid then return
    call.playing = playing
    call.automatic = []
    url = "https://api.theintrodb.org/v4/media?tmdb_id=" + playing.item.id.toStr() + "&details=true&duration_ms=" + int(call.params.duration * 1000).toStr()
    if playing.item.mediaType = "tv" then url += "&season=" + playing.season.toStr() + "&episode=" + playing.episode.toStr()
    fetchElsewhere({call: call, done: segmentsRead, seconds: 7, fallback: false}, url)
end sub

sub segmentsRead(job as object)
    call = job.call
    playing = call.playing
    duration = call.params.duration
    ranges = segmentRanges(job.data, duration)
    call.automatic = mergeSegments(call.automatic, ranges)
    answer(call, {status: 200, ranges: call.automatic})
    series = playing.item.mediaType = "tv"
    if job.fallback or (hasSegment(ranges, "credits") and (not series or hasSegment(ranges, "intro"))) then return
    path = "/api/segments/" + playing.item.mediaType + "/" + playing.item.id.toStr()
    if series then path += "?season=" + playing.season.toStr() + "&episode=" + playing.episode.toStr()
    fetch({call: call, path: path, done: segmentsRead, seconds: 7, fallback: true})
end sub

' ---------- Saving the position ----------

sub savePosition(call as object)
    playing = m.playing
    params = call.params
    if playing = invalid or m.account = invalid or params.duration <= 0 then return
    position = params.position
    if params.finished = true or position > params.duration then position = params.duration
    seasons = []
    for each part in playing.seasons
        seasons.push({number: part.season, episodes: part.episodes})
    end for
    body = historyBody("save", playing)
    body.item = summaryOf(playing.item)
    body.position = position
    body.duration = params.duration
    if playing.item.mediaType = "tv" then body.seasons = seasons
    ' Pages show the new place without asking the server.
    progress = {item: body.item, season: invalid, episode: invalid, position: position, duration: params.duration, seasons: seasons, updatedAt: milliseconds()}
    if playing.item.mediaType = "tv"
        progress.season = playing.season
        progress.episode = playing.episode
    end if
    field = fieldName("progress")
    if m.fields[field] = invalid then m.fields[field] = {value: {}, revision: 0}
    m.fields[field].value = dictionary(m.fields[field].value)
    applyProgress(m.fields[field].value, progress)
    changed()
    m.edits++
    ' One write at a time, and only the latest position of each part.
    m.serial++
    place = playing.key + " " + partKeyOf(playing)
    m.newest[place] = m.serial
    m.saves.push({place: place, serial: m.serial, body: body, tries: 0})
    sendSave()
end sub

sub sendSave()
    while m.saves.count() > 0 and not m.saving
        save = m.saves.shift()
        if m.newest[save.place] = save.serial
            m.saving = true
            fetch({path: "/api/account/tv-history", body: save.body, save: save, done: positionSaved})
        end if
    end while
end sub

sub positionSaved(job as object)
    m.saving = false
    save = job.save
    done = job.status = 200 or job.status = 400 or job.status = 401 or job.status = 403
    if done or m.newest[save.place] <> save.serial
        sendSave()
    else if save.tries < 4
        save.tries++
        m.saves.unshift(save)
        postpone(3, sendSave)
    else
        m.top.notice = "Couldn't save your place. Check your connection."
        sendSave()
    end if
end sub
