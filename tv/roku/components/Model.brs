function textOr(value as dynamic, fallback = "" as string) as string
    if type(value) = "roString" or type(value) = "String" then return value
    return fallback
end function

function numberOrZero(value as dynamic) as integer
    if type(value) = "roInt" or type(value) = "Integer" or type(value) = "roInteger" then return value
    return 0
end function

' Any kind of number, fractions and milliseconds included.
function amount(value as dynamic) as dynamic
    for each kind in ["Integer", "roInt", "roInteger", "Float", "roFloat", "Double", "roDouble", "LongInteger", "roLongInteger"]
        if type(value) = kind then return value
    end for
    return 0
end function

function origin(inputText as string) as string
    site = lcase(inputText.trim())
    parts = CreateObject("roRegex", "^https://([a-z0-9-]+(\.[a-z0-9-]+)*)(:[0-9]{1,5})?/?$", "").match(site)
    if parts.count() = 0 then return ""
    port = ""
    if parts.count() > 3 and parts[3] <> invalid then port = parts[3]
    if port <> ""
        n = mid(port, 2).toInt()
        if n < 1 or n > 65535 then return ""
        port = ":" + n.toStr()
        if n = 443 then port = ""
    end if
    return "https://" + parts[1] + port
end function

function validKey(value as string) as boolean
    return CreateObject("roRegex", "^[a-zA-Z0-9_-]{43}$", "").isMatch(value)
end function

function readSession(headers as object) as string
    for each header in headers
        for each name in header
            if lcase(name) = "set-cookie"
                value = header[name]
                parts = CreateObject("roRegex", "^__Host-session=([a-zA-Z0-9_-]{43});", "").match(value)
                if parts.count() > 1 and CreateObject("roRegex", "; *secure *(;|$)", "i").isMatch(value)
                    return parts[1]
                end if
            end if
        end for
    end for
    return ""
end function

function availableSeasons(data as object, today as string) as object
    result = []
    if type(data.seasons) <> "roArray" then return result
    upcoming = data.nextAir
    for each season in data.seasons
        if type(season) = "roAssociativeArray"
            n = numberOrZero(season.seasonNumber)
            total = numberOrZero(season.episodeCount)
            if type(upcoming) = "roAssociativeArray" and textOr(upcoming.date) > today
                if n > numberOrZero(upcoming.season) then total = 0
                if n = upcoming.season and total >= numberOrZero(upcoming.episode) then total = numberOrZero(upcoming.episode) - 1
            end if
            if n > 0 and total > 0 and textOr(season.airDate) <= today
                result.push({season: n, episodes: total})
            end if
        end if
    end for
    result.sortBy("season")
    return result
end function

function watchPath(title as object, season as integer, episode as integer, runtime = 0 as integer) as string
    path = "/api/watch/" + title.mediaType + "/" + title.id.toStr() + "?title=" + title.title.encodeUriComponent()
    if textOr(title.year) <> "" then path += "&year=" + title.year.encodeUriComponent()
    if runtime > 0 then path += "&runtime=" + runtime.toStr()
    if title.mediaType = "tv" then path += "&season=" + season.toStr() + "&episode=" + episode.toStr()
    return path
end function

' The Worker orders current offers by language. Only older sites need the label fallback.
function playable(data as object, hevc = true as boolean) as object
    dubbed = CreateObject("roRegex", " · (Portuguese|German|Turkish|Hindi|Tamil|Telugu|Kannada)( / (English|Hindi))?$", "")
    heavy = CreateObject("roRegex", "\b(hevc|h[. ]?265|x265)\b", "i")
    ranked = [[], [], []]
    if type(data.streams) = "roArray"
        for each stream in data.streams
            if type(stream) = "roAssociativeArray" and numberOrZero(stream.id) > 0 and (stream.format = "hls" or stream.format = "mp4")
                rank = 0
                if stream.audioLanguages = invalid and dubbed.isMatch(textOr(stream.label)) then rank = 1
                if not hevc and stream.format = "mp4" and heavy.isMatch(textOr(stream.label)) then rank = 2
                ranked[rank].push(stream)
            end if
        end for
    end if
    result = []
    for each group in ranked
        result.append(group)
    end for
    return result
end function

function captionTracks(url as string, offers as dynamic) as object
    result = []
    if type(offers) <> "roArray" then return result
    valid = CreateObject("roRegex", "^[0-9]{1,15}-[a-zA-Z0-9_-]{43}$", "")
    base = left(url, url.instr("/video.")) + "/subtitles/"
    for each track in offers
        if type(track) = "roAssociativeArray" and valid.isMatch(textOr(track.file))
            result.push({language: textOr(track.iso3), description: textOr(track.label), trackName: base + track.file + ".srt"})
        end if
    end for
    return result
end function

' Only a same-site grant may reach the Video node. Never attach account cookies to Video.
function validGrant(data as object, site as string, kind as string, now as integer) as boolean
    prefix = site + "/api/cast/"
    url = textOr(data.url)
    if left(url, len(prefix)) <> prefix or not isNumericValue(data.expires) then return false
    if data.expires <= now then return false
    suffix = "/video.mp4"
    if kind = "hls" then suffix = "/video.m3u8"
    tail = mid(url, len(prefix) + 1)
    return validKey(left(tail, 43)) and mid(tail, 44) = suffix
end function

function isNumericValue(value as dynamic) as boolean
    return numberOrZero(value) > 0 or type(value) = "roLongInteger" or type(value) = "LongInteger"
end function

function followingEpisode(seasons as object, season as integer, episode as integer) as dynamic
    for each part in seasons
        if part.season = season and episode < part.episodes then return {season: season, episode: episode + 1}
        if part.season > season then return {season: part.season, episode: 1}
    end for
    return invalid
end function

function segmentRanges(data as dynamic, duration as float) as object
    result = []
    if type(data) <> "roAssociativeArray" or duration <= 0 then return result
    runtime = numberOrZero(data.group_duration_ms)
    if runtime > 0 and abs(runtime / 1000 - duration) > 30 then return result
    for each kind in ["credits", "intro", "recap"]
        if type(data[kind]) = "roArray"
            for each entry in data[kind]
                if type(entry) = "roAssociativeArray"
                    span = readSegment(entry, kind, duration)
                    if span <> invalid then result.push(span)
                end if
            end for
        end if
    end for
    return result
end function

function readSegment(entry as object, kind as string, duration as float) as dynamic
    if not entry.doesExist("start_ms") or not entry.doesExist("end_ms") then return invalid
    first = entry.start_ms
    last = entry.end_ms
    if first = invalid and kind <> "credits" then first = 0
    if type(first) <> "Integer" and type(first) <> "roInt" and type(first) <> "roInteger" then return invalid
    if first < 0 or (kind = "credits" and first = 0) then return invalid
    if last = invalid and kind = "credits"
        finish = duration
    else
        if numberOrZero(last) <= 0 then return invalid
        finish = last / 1000
        if finish > duration and kind = "credits" and finish <= duration + 1 then finish = duration
    end if
    if finish > duration or first / 1000 >= finish then return invalid
    return {kind: kind, startAt: first / 1000, finish: finish}
end function

function hasSegment(ranges as object, kind as string) as boolean
    for each span in ranges
        if span.kind = kind then return true
    end for
    return false
end function

function mergeSegments(primary as object, extra as object) as object
    result = []
    result.append(primary)
    for each span in extra
        useRange = true
        for each known in primary
            if known.kind = span.kind or (known.startAt < span.finish and span.startAt < known.finish) then useRange = false
        end for
        if useRange then result.push(span)
    end for
    return result
end function

function activeSegment(ranges as object, position as float, duration as float) as dynamic
    if position >= duration - 1 then return invalid
    for each span in ranges
        if position >= span.startAt and position < span.finish then return span
    end for
    return invalid
end function

' Whether it's time for the next episode: once the final credits roll, or in the last moments
' when nobody knows where they start.
function offersNext(ranges as object, position as float, duration as float) as boolean
    known = false
    for each span in ranges
        if span.kind = "credits"
            known = true
            if span.finish >= duration - 1 and position >= span.startAt then return true
        end if
    end for
    if known then return false
    lead = duration * 0.02
    if lead < 12 then lead = 12
    if lead > 40 then lead = 40
    return duration - position <= lead
end function

' The picture sizes an HLS playlist offers, the largest first: [{label, bandwidth}]. Of those
' with the same height only the best.
function playlistLevels(text as string) as object
    bandwidth = CreateObject("roRegex", "[:,]\s*BANDWIDTH=(\d+)", "")
    resolution = CreateObject("roRegex", "[:,]\s*RESOLUTION=(\d+)x(\d+)", "")
    levels = []
    for each line in text.split(chr(10))
        if left(line, 18) = "#EXT-X-STREAM-INF:"
            rate = bandwidth.match(line)
            size = resolution.match(line)
            if rate.count() > 1
                level = {bandwidth: rate[1].toInt(), height: 0}
                if size.count() > 2
                    level.height = size[2].toInt()
                    ' Wide films often leave out the black bars, such as 3840x1600.
                    if size[1].toInt() >= 3840 and level.height >= 1440 and level.height < 2160 then level.height = 2160
                end if
                level.label = level.height.toStr() + "p"
                if level.height >= 2160 then level.label = "4K"
                if level.height = 0 then level.label = cint(level.bandwidth / 1000).toStr() + " kbps"
                levels.push(level)
            end if
        end if
    end for
    levels.sortBy("bandwidth", "r")
    ' What a Roku has to be told to play just this one: bounds halfway to its neighbours, in
    ' thousands, or 0 for none. It counts the bandwidth its own way and refuses to play when
    ' nothing is within them, so they can't be any closer.
    for i = 0 to levels.count() - 1
        level = levels[i]
        level.least = 0
        level.most = 0
        for each other in levels
            middle = (level.bandwidth + other.bandwidth) \ 2000
            if other.bandwidth > level.bandwidth then level.most = middle
            if other.bandwidth < level.bandwidth and level.least = 0 then level.least = middle
        end for
    end for
    seen = {}
    result = []
    for each level in levels
        if seen[level.label] = invalid
            seen[level.label] = true
            result.push(level)
        end if
    end for
    result.sortBy("height", "r")
    return result
end function

' ---------- Wording, the same as on the website ----------

function runtimeText(minutes as integer) as string
    hours = minutes \ 60
    rest = minutes mod 60
    if hours = 0 then return rest.toStr() + "m"
    if rest = 0 then return hours.toStr() + "h"
    return hours.toStr() + "h " + rest.toStr() + "m"
end function

function timeLeft(position as dynamic, duration as dynamic) as string
    minutes = cint((duration - position) / 60)
    if minutes < 1 then minutes = 1
    return runtimeText(minutes) + " left"
end function

function episodeCode(season as integer, episode as integer) as string
    return "S" + season.toStr() + " E" + episode.toStr()
end function

function episodeText(season as integer, episode as integer) as string
    return "Season " + season.toStr() + ", Episode " + episode.toStr()
end function

' "22:10" or "1:02:10".
function clockText(seconds as dynamic) as string
    whole = int(seconds)
    text = right("0" + (whole mod 60).toStr(), 2)
    if whole < 3600 then return (whole \ 60).toStr() + ":" + text
    return (whole \ 3600).toStr() + ":" + right("0" + ((whole mod 3600) \ 60).toStr(), 2) + ":" + text
end function

function plural(count as integer, one as string) as string
    if count = 1 then return "1 " + one
    return count.toStr() + " " + one + "s"
end function

' "8.3", or nothing for a title without votes.
function scoreText(vote as dynamic) as string
    tenths = cint(amount(vote) * 10)
    if tenths <= 0 then return ""
    return (tenths \ 10).toStr() + "." + (tenths mod 10).toStr()
end function

' "2027-01-04" as "4 January 2027".
function longDate(day as string) as string
    names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    month = mid(day, 6, 2).toInt()
    if len(day) < 10 or month < 1 or month > 12 then return ""
    return mid(day, 9, 2).toInt().toStr() + " " + names[month - 1] + " " + left(day, 4)
end function

' The same day as "4 Jan", for a tile.
function shortDate(day as string) as string
    words = longDate(day).split(" ")
    if words.count() < 3 then return "Upcoming"
    return words[0] + " " + left(words[1], 3)
end function

function localDay() as string
    now = CreateObject("roDateTime")
    now.toLocalTime()
    return left(now.toISOString(), 10)
end function

function joined(parts as object, separator as string) as string
    text = ""
    for each part in parts
        if part <> ""
            if text <> "" then text += separator
            text += part
        end if
    end for
    return text
end function

' ---------- Lettering ----------

' Whether a text has nothing but plain characters: then it has as many bytes as characters.
' Most have, and this is much quicker than going through one letter by letter.
function isPlain(text as string) as boolean
    bytes = CreateObject("roByteArray")
    bytes.fromAsciiString(text)
    return bytes.count() = len(text)
end function

' Capitals for poster lettering, accented letters included: ucase only knows A to Z.
function capitals(text as string) as string
    plain = ucase(text)
    if isPlain(text) then return plain
    result = ""
    for i = 1 to len(plain)
        glyph = mid(plain, i, 1)
        code = asc(glyph)
        if code >= 224 and code <= 254 and code <> 247
            glyph = chr(code - 32)
        else if code = 255
            glyph = chr(376)
        else if code >= 256 and code <= 382 and code <> 305 and code <> 312 and code <> 329
            ' Capital and small letters alternate; the order flips in two stretches.
            odd = code mod 2 = 1
            if (code >= 313 and code <= 328) or code >= 377 then odd = not odd
            if odd then glyph = chr(code - 1)
        end if
        result += glyph
    end for
    return result
end function

' A description as a single paragraph, the way a web page shows it.
function paragraph(value as dynamic) as string
    text = textOr(value)
    if not isPlain(text) then text = withoutMarks(text)
    for each code in [9, 10, 13, 8232, 8233]
        text = text.replace(chr(code), " ")
    end for
    while text.instr("  ") >= 0
        text = text.replace("  ", " ")
    end while
    return text.trim()
end function

' A text without the marks that are only there for a browser: where a word may break or mustn't,
' and which way it runs. A Roku draws them as boxes.
function withoutMarks(text as string) as string
    for each stretch in [[173, 173], [8203, 8207], [8234, 8238], [8288, 8303], [65024, 65039], [65279, 65279]]
        for code = stretch[0] to stretch[1]
            text = text.replace(chr(code), "")
        end for
    end for
    return text
end function

' Whether the channel's own fonts can draw a text. Anything else needs a system font.
function fontCovers(text as string) as boolean
    if isPlain(text) then return true
    for i = 1 to len(text)
        code = asc(mid(text, i, 1))
        if not ((code >= 32 and code <= 126) or (code >= 160 and code <= 383 and code <> 173))
            if not ((code >= 8211 and code <= 8230 and code <> 8213 and code <> 8214 and code <> 8215) or code = 8482 or code = 10)
                if code < 536 or code > 539 then return false
            end if
        end if
    end for
    return true
end function
