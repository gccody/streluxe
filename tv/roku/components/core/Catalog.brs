' What goes in each row, worked out the way the website does it (src/core/catalog.ts and
' shared/history.ts). Plain data in, plain data out: the data thread runs it, and
' tests/CatalogTest.brs checks it.
'
' "viewer" is what the profile has saved: {list, history, ratings, collections, prefs, now}.

function isTitle(item as dynamic) as boolean
    if type(item) <> "roAssociativeArray" or numberOrZero(item.id) <= 0 then return false
    kind = textOr(item.mediaType)
    return (kind = "tv" or kind = "movie") and textOr(item.title) <> ""
end function

function titlesIn(list as dynamic) as object
    result = []
    if type(list) <> "roArray" then return result
    for each item in list
        if isTitle(item) then result.push(item)
    end for
    return result
end function

function titleKey(item as object) as string
    return item.mediaType + ":" + item.id.toStr()
end function

' The catalog's rows with broken entries dropped. What scoring needs of every title is worked
' out here, once.
function catalogRows(home as dynamic) as object
    result = []
    if type(home) <> "roAssociativeArray" or type(home.rows) <> "roArray" then return result
    for each row in home.rows
        if type(row) = "roAssociativeArray"
            items = titlesIn(row.items)
            for each item in items
                item.parts = genreParts(item)
                item.series = franchise(item.title)
            end for
            id = textOr(row.id)
            if items.count() > 0 and id <> "my-list" then result.push({id: id, title: textOr(row.title, "Browse"), ranked: row.ranked = true, items: items})
        end if
    end for
    return result
end function

' Every title once, in the order the rows present them.
function everyTitle(rows as object) as object
    seen = {}
    result = []
    for each row in rows
        for each item in row.items
            key = titleKey(item)
            if not seen.doesExist(key)
                seen[key] = true
                result.push(item)
            end if
        end for
    end for
    return result
end function

function ofType(items as object, mediaType as string) as object
    result = []
    for each item in items
        if item.mediaType = mediaType then result.push(item)
    end for
    return result
end function

function firstOf(items as object, limit as integer) as object
    result = []
    for each item in items
        if result.count() = limit then exit for
        result.push(item)
    end for
    return result
end function

' The items of [{score, item}] from the highest score down. Equal scores keep their order,
' which sortBy alone doesn't promise.
function byScore(found as object) as object
    for i = 0 to found.count() - 1
        ' Long integers, for int() goes no further than 2147483647.
        millionths& = found[i].score * 1000000&
        found[i].place = padded(9000000000000000000& - millionths&, 19) + padded(i, 5)
    end for
    found.sortBy("place")
    result = []
    for each entry in found
        result.push(entry.item)
    end for
    return result
end function

function padded(number as dynamic, width as integer) as string
    whole& = number
    return right(string(width, "0") + whole&.toStr(), width)
end function

' ---------- History ----------

function partKey(season as dynamic, episode as dynamic) as string
    if season = invalid or episode = invalid then return "film"
    return season.toStr() + "x" + episode.toStr()
end function

' Finished once only the credits are left.
function isFinished(position as dynamic, duration as dynamic) as boolean
    if duration <= 0 then return false
    margin = duration * 0.05
    if margin < 45 then margin = 45
    if margin > duration * 0.1 then margin = duration * 0.1
    return duration - position <= margin
end function

' Where to pick a title up again: {season, episode, position, duration}, or invalid when
' there is nothing left to watch. Season and episode are 0 for films.
function resumePoint(record as dynamic) as dynamic
    if type(record) <> "roAssociativeArray" or type(record.parts) <> "roAssociativeArray" then return invalid
    series = record.season <> invalid and record.episode <> invalid
    part = record.parts[partKey(record.season, record.episode)]
    if type(part) = "roAssociativeArray" and part.done <> true
        point = {season: 0, episode: 0, position: amount(part.position), duration: amount(part.duration)}
        if series
            point.season = record.season
            point.episode = record.episode
        end if
        return point
    end if
    if not series then return invalid
    following = invalid
    if type(record.seasons) = "roArray"
        for each season in record.seasons
            if type(season) = "roAssociativeArray"
                n = numberOrZero(season.number)
                if n = record.season and record.episode < numberOrZero(season.episodes)
                    following = {season: n, episode: record.episode + 1}
                    exit for
                else if n > record.season and (following = invalid or n < following.season)
                    following = {season: n, episode: 1}
                end if
            end if
        end for
    end if
    if following = invalid then return invalid
    following.position = 0
    following.duration = 0
    started = record.parts[partKey(following.season, following.episode)]
    if type(started) = "roAssociativeArray"
        following.duration = amount(started.duration)
        if started.done <> true then following.position = amount(started.position)
    end if
    return following
end function

' Records with a title, the most recent first.
function recentRecords(history as object) as object
    found = []
    for each key in history
        record = history[key]
        if type(record) = "roAssociativeArray" and isTitle(record.item)
            found.push({score: amount(record.updatedAt), item: {updatedAt: amount(record.updatedAt), record: record}})
        end if
    end for
    return byScore(found)
end function

function finishedTitles(viewer as object) as object
    result = []
    for each entry in recentRecords(viewer.history)
        if resumePoint(entry.record) = invalid then result.push(entry.record.item)
    end for
    return result
end function

' The history after watching up to a position, by the rules the server applies when it saves.
' "edit" is {item, season, episode, position, duration, seasons, updatedAt}; season is invalid for films.
sub applyProgress(history as object, edit as object)
    if edit.duration <= 0 then return
    key = titleKey(edit.item)
    part = partKey(edit.season, edit.episode)
    record = history[key]
    finished = isFinished(edit.position, edit.duration)
    known = type(record) = "roAssociativeArray" and type(record.parts) = "roAssociativeArray"
    underway = false
    if known and partKey(record.season, record.episode) = part
        underway = record.parts[part] = invalid or record.parts[part].done <> true
    end if
    ' A glance isn't worth resuming and doesn't move the viewer's place.
    if not underway and edit.position < 30 and not finished then return
    if not known then record = {"item": edit.item, "parts": {}, "seasons": []}
    record["updatedAt"] = edit.updatedAt
    record["season"] = edit.season
    record["episode"] = edit.episode
    record.parts[part] = {"updatedAt": edit.updatedAt, "position": edit.position, "duration": edit.duration, "done": finished}
    if edit.seasons.count() > 0 then record["seasons"] = edit.seasons
    history[key] = record
end sub

' ---------- Genres ----------

' TV genres come in pairs ("Action & Adventure"): split them to compare with films.
function genreParts(item as object) as object
    if type(item.parts) = "roArray" then return item.parts
    result = []
    if type(item.genres) <> "roArray" then return result
    for each genre in item.genres
        for each part in textOr(genre).split(" & ")
            if part = "Kids" then part = "Family"
            if part <> "" and not contains(result, part) then result.push(part)
        end for
    end for
    return result
end function

function wholeGenres(item as object) as object
    result = []
    if type(item.genres) <> "roArray" then return result
    for each genre in item.genres
        if textOr(genre) <> "" then result.push(genre)
    end for
    return result
end function

function contains(list as object, value as string) as boolean
    for each entry in list
        if entry = value then return true
    end for
    return false
end function

function countGenres(items as object, split as boolean) as object
    counts = {}
    counts.setModeCaseSensitive()
    for each item in items
        names = wholeGenres(item)
        if split then names = genreParts(item)
        for each name in names
            if counts.doesExist(name) then counts[name] = counts[name] + 1 else counts[name] = 1
        end for
    end for
    return counts
end function

' Genre names from most to least common, dropping the rarest.
function commonGenres(items as object, minimum as integer, split as boolean) as object
    counts = countGenres(items, split)
    order = []
    for each name in counts
        if counts[name] >= minimum then order.push({name: name, place: padded(100000 - counts[name], 6) + name})
    end for
    order.sortBy("place")
    result = []
    for each entry in order
        result.push(entry.name)
    end for
    return result
end function

function genreTitle(genre as string) as string
    titles = {"Comedy": "Comedies", "Documentary": "Documentaries", "Drama": "Dramas", "Mystery": "Mysteries", "Romance": "Romances", "Soap": "Soaps", "Talk": "Talk Shows", "Thriller": "Thrillers", "Western": "Westerns"}
    return textOr(titles[genre], genre)
end function

' What the catalog has in a genre someone typed, such as "horror", "sci fi" or "comedies":
' {title, items}, or invalid when it isn't one.
function genreMatch(query as string, items as object) as dynamic
    others = CreateObject("roRegex", "[^a-z]+", "")
    wanted = others.replaceAll(lcase(query), "")
    wanted = CreateObject("roRegex", "(movies|films|shows|series|tv)$", "").replace(wanted, "")
    wanted = CreateObject("roRegex", "ies$", "").replace(wanted, "y")
    if len(wanted) < 3 then return invalid
    for each genre in commonGenres(items, 1, true)
        name = others.replaceAll(lcase(genre), "")
        if wanted = name or wanted = name + "s"
            found = []
            for each item in items
                if contains(genreParts(item), genre) then found.push(item)
            end for
            return {title: genreTitle(genre), items: found}
        end if
    end for
    return invalid
end function

function genreId(genre as string) as string
    return "genre-" + CreateObject("roRegex", "[^a-z]+", "").replaceAll(lcase(genre), "-")
end function

' ---------- Taste ----------

function ratingOf(viewer as object, item as object) as string
    entry = viewer.ratings[titleKey(item)]
    if type(entry) <> "roAssociativeArray" then return ""
    return textOr(entry.rating)
end function

function tasteOf(viewer as object) as object
    weights = {}
    weights.setModeCaseSensitive()
    counted = {}
    liked = []
    liked.append(viewer.list)
    for each id in viewer.collections
        liked.append(titlesIn(viewer.collections[id].items))
    end for
    for each item in liked
        if not counted.doesExist(titleKey(item)) then weigh(weights, counted, item, 1)
    end for
    for each entry in recentRecords(viewer.history)
        days = (viewer.now - entry.updatedAt) / 86400000
        if days < 0 then days = 0
        strength = 1
        if type(entry.record.parts) = "roAssociativeArray"
            for each part in entry.record.parts
                if entry.record.parts[part].done = true then strength = 2
            end for
        end if
        weigh(weights, counted, entry.record.item, strength / (1 + days / 90))
    end for
    for each key in viewer.ratings
        entry = viewer.ratings[key]
        if type(entry) = "roAssociativeArray" and isTitle(entry.item)
            if entry.rating = "down" then weigh(weights, counted, entry.item, -2.5)
            if entry.rating = "up" then weigh(weights, counted, entry.item, 2)
            if entry.rating = "love" then weigh(weights, counted, entry.item, 3)
        end if
    end for
    strongest = 0
    for each part in weights
        if weights[part] > strongest then strongest = weights[part]
    end for
    return {weights: weights, strongest: strongest, signals: counted.count()}
end function

sub weigh(weights as object, counted as object, item as object, strength as dynamic)
    counted[titleKey(item)] = true
    for each part in genreParts(item)
        if weights.doesExist(part) then weights[part] = weights[part] + strength else weights[part] = strength
    end for
end sub

' How well a title fits, in percent. 0 until there is enough to go by: two titles aren't a taste yet.
function matchScore(item as object, taste as object) as integer
    if taste.signals < 3 or taste.strongest <= 0 then return 0
    best = -1000
    second = -1000
    for each part in genreParts(item)
        fit = 0
        if taste.weights.doesExist(part) then fit = taste.weights[part] / taste.strongest
        if fit > best
            second = best
            best = fit
        else if fit > second
            second = fit
        end if
    end for
    if best = -1000 then return 0
    if second <> -1000 then best = (best + second) / 2
    if best < 0 then best = 0
    quality = (amount(item.voteAverage) - 5) / 4
    if quality < 0 then quality = 0
    if quality > 1 then quality = 1
    return cint(52 + 32 * best + 15 * quality)
end function

' "Dune: Part Two" and "Dune: Prophecy" belong together.
function franchise(title as string) as string
    if m.subtitle = invalid then m.subtitle = CreateObject("roRegex", ":|" + chr(8211) + "|" + chr(8212) + "| - | part ", "")
    parts = m.subtitle.split(lcase(title))
    if parts.count() = 0 then return ""
    return parts[0].trim()
end function

function seriesOf(item as object) as string
    if type(item.series) = "roString" or type(item.series) = "String" then return item.series
    return franchise(item.title)
end function

function similarTo(item as object, items as object, viewer as object, limit as integer) as object
    counts = countGenres(items, true)
    own = genreParts(item)
    ownWeight = rarity(own, counts, items.count())
    series = franchise(item.title)
    key = titleKey(item)
    found = []
    for each entry in items
        if titleKey(entry) <> key and ratingOf(viewer, entry) <> "down"
            parts = genreParts(entry)
            shared = []
            for each part in parts
                if contains(own, part) then shared.push(part)
            end for
            score = 0
            overlap = rarity(shared, counts, items.count())
            if overlap > 0
                score = overlap / sqr(ownWeight * rarity(parts, counts, items.count())) + amount(entry.voteAverage) / 100
                if entry.mediaType = item.mediaType then score += 0.12
            end if
            if len(series) > 3 and seriesOf(entry) = series then score += 1
            if score > 0.3 then found.push({score: score, item: entry})
        end if
    end for
    return firstOf(byScore(found), limit)
end function

' Sharing "Western" says more than sharing "Drama".
function rarity(parts as object, counts as object, total as integer) as float
    sum = 0.0
    for each part in parts
        shared = 1
        if counts.doesExist(part) then shared = counts[part]
        sum += log(1 + total / shared)
    end for
    return sum
end function

' ---------- Rows: {id, title, style, items} ----------

function picksRow(items as object, viewer as object) as dynamic
    taste = tasteOf(viewer)
    found = []
    for each item in items
        if viewer.history[titleKey(item)] = invalid and ratingOf(viewer, item) <> "down"
            score = matchScore(item, taste)
            if score >= 70 then found.push({score: score, item: item})
        end if
    end for
    seen = {}
    picks = []
    for each item in byScore(found)
        series = seriesOf(item)
        if not seen.doesExist(series) and picks.count() < 20
            seen[series] = true
            picks.push(item)
        end if
    end for
    if picks.count() < 6 then return invalid
    return {id: "picks", title: "Top Picks for You", style: "poster", items: picks}
end function

function becauseRow(items as object, viewer as object) as dynamic
    reasons = []
    for each entry in recentRecords(viewer.history)
        reasons.push({item: entry.record.item, reason: "watched"})
    end for
    for each key in viewer.ratings
        entry = viewer.ratings[key]
        if type(entry) = "roAssociativeArray" and isTitle(entry.item) then reasons.push({item: entry.item, reason: "liked"})
    end for
    for each cause in reasons
        if ratingOf(viewer, cause.item) <> "down"
            fresh = []
            for each item in similarTo(cause.item, items, viewer, 30)
                if viewer.history[titleKey(item)] = invalid and fresh.count() < 18 then fresh.push(item)
            end for
            if fresh.count() >= 6 then return {id: "because", title: "Because you " + cause.reason + " " + cause.item.title, style: "poster", items: fresh}
        end if
    end for
    return invalid
end function

function againRow(viewer as object) as dynamic
    items = []
    for each item in finishedTitles(viewer)
        if ratingOf(viewer, item) <> "down" then items.push(item)
    end for
    if items.count() < 3 then return invalid
    return {id: "again", title: "Watch It Again", style: "poster", items: items}
end function

function withGenre(items as object, genre as string, split as boolean) as object
    result = []
    for each item in items
        names = wholeGenres(item)
        if split then names = genreParts(item)
        if contains(names, genre) then result.push(item)
    end for
    return result
end function

' Alternate poster rows with landscape ones, where every title has a backdrop.
function varied(rows as object) as object
    plain = 0
    for each row in rows
        if row.style = "poster" and row.id <> "my-list"
            wide = plain mod 2 = 0
            plain++
            for each item in row.items
                if textOr(item.backdropPath) = "" then wide = false
            end for
            if wide then row.style = "wide"
        end if
    end for
    return rows
end function

function homeRows(catalog as object, viewer as object) as object
    items = everyTitle(catalog)
    watching = []
    for each entry in recentRecords(viewer.history)
        if resumePoint(entry.record) <> invalid then watching.push(entry.record.item)
    end for
    rows = [{id: "continue", title: "Continue Watching", style: "continue", items: watching}]
    others = []
    for each row in catalog
        entry = {id: row.id, title: row.title, style: "poster", items: row.items}
        if row.ranked
            entry.style = "ranked"
            entry.items = firstOf(row.items, 10)
        end if
        others.push(entry)
    end for
    rows.push(others.shift())
    for each id in viewer.collections
        rows.push({id: "list-" + id, title: textOr(viewer.collections[id].name, "Collection"), style: "poster", items: titlesIn(viewer.collections[id].items)})
    end for
    rows.push(picksRow(items, viewer))
    rows.push({id: "my-list", title: "My List", style: "poster", items: viewer.list})
    rows.push(others.shift())
    rows.push(becauseRow(items, viewer))
    rows.append(others)
    rows.push(againRow(viewer))
    covered = ""
    for each row in catalog
        covered += lcase(row.title) + "|"
    end for
    added = 0
    for each genre in commonGenres(items, 9, true)
        if added < 4 and genre <> "Drama" and instr(1, covered, lcase(genre)) = 0
            rows.push({id: genreId(genre), title: genreTitle(genre), style: "poster", items: withGenre(items, genre, true)})
            added++
        end if
    end for
    return varied(arranged(rows, viewer.prefs))
end function

' Rows in the viewer's own order, without the ones they hid or that are empty.
function arranged(rows as object, prefs as object) as object
    order = []
    hidden = []
    if type(prefs.rowOrder) = "roArray" then order = prefs.rowOrder
    if type(prefs.hiddenRows) = "roArray" then hidden = prefs.hiddenRows
    result = []
    for each id in order
        for each row in rows
            if row <> invalid and row.id = textOr(id) then result.push(row)
        end for
    end for
    for each row in rows
        if row <> invalid and not contains(order, row.id) then result.push(row)
    end for
    shown = []
    for each row in result
        if row.items.count() > 0 and not contains(hidden, row.id) then shown.push(row)
    end for
    return shown
end function

' The rows of the TV Shows and Movies pages.
function browseRows(catalog as object, mediaType as string) as object
    rows = []
    for each row in catalog
        items = ofType(row.items, mediaType)
        if items.count() >= 6 then rows.push({id: row.id, title: row.title, style: "poster", items: items})
    end for
    items = ofType(everyTitle(catalog), mediaType)
    for each genre in commonGenres(items, 6, false)
        rows.push({id: genreId(genre), title: genreTitle(genre), style: "poster", items: withGenre(items, genre, false)})
    end for
    return varied(rows)
end function

' Titles for the top of the TV Shows and Movies pages.
function featuredTitles(catalog as object, mediaType as string) as object
    ordered = []
    for each row in catalog
        if row.ranked then ordered.push(row)
    end for
    ordered.append(catalog)
    result = []
    for each item in everyTitle(ordered)
        if item.mediaType = mediaType and textOr(item.backdropPath) <> "" and textOr(item.overview) <> ""
            if result.count() < 5 then result.push(item)
        end if
    end for
    return result
end function

' Place in this week's trending list, or 0 outside the top ten.
function rankOf(catalog as object, key as string) as integer
    for each row in catalog
        if row.ranked
            place = 0
            for each item in row.items
                place++
                if place > 10 then return 0
                if titleKey(item) = key then return place
            end for
            return 0
        end if
    end for
    return 0
end function
