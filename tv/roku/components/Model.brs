function textOr(value as dynamic, fallback = "" as string) as string
    if type(value) = "roString" or type(value) = "String" then return value
    return fallback
end function

function numberOrZero(value as dynamic) as integer
    if type(value) = "roInt" or type(value) = "Integer" or type(value) = "roInteger" then return value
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

function shelves(data as object, query as string) as object
    rows = data.rows
    if query <> "" then rows = [{ title: "Results for " + query, items: data.results }]
    result = []
    if type(rows) <> "roArray" then return result
    for each row in rows
        if type(row) = "roAssociativeArray" and type(row.items) = "roArray"
            items = []
            for each item in row.items
                if type(item) = "roAssociativeArray" and numberOrZero(item.id) > 0
                    if (item.mediaType = "tv" or item.mediaType = "movie") and textOr(item.title) <> ""
                        items.push(item)
                    end if
                end if
            end for
            if items.count() > 0 then result.push({title: textOr(row.title, "Browse"), items: items})
        end if
    end for
    return result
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

function watchPath(title as object, season as integer, episode as integer, encoder as object) as string
    path = "/api/watch/" + title.mediaType + "/" + title.id.toStr() + "?title=" + encoder.escape(title.title)
    if textOr(title.year) <> "" then path += "&year=" + encoder.escape(title.year)
    if title.mediaType = "tv" then path += "&season=" + season.toStr() + "&episode=" + episode.toStr()
    return path
end function

function playable(data as object) as object
    result = []
    if type(data.streams) = "roArray"
        for each stream in data.streams
            if type(stream) = "roAssociativeArray" and numberOrZero(stream.id) > 0
                if stream.format = "hls" or stream.format = "mp4" then result.push(stream)
            end if
        end for
    end if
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
