' Pages, titles and search. Runs on the data thread.

sub loadCatalog()
    if m.loadingCatalog then return
    m.loadingCatalog = true
    fetch({path: "/api/home", done: catalogRead})
end sub

sub catalogRead(job as object)
    m.loadingCatalog = false
    fresh = job.status = 200 and m.catalog <> invalid
    if job.status = 200
        m.catalog = catalogRows(job.data)
        m.catalogAge = m.clock.totalMilliseconds()
        for each row in m.catalog
            remember(row.items)
        end for
        m.featured = titlesIn(job.data.hero)
        remember(m.featured)
        if fresh then changed()
    end if
    waiting = m.waiting
    m.waiting = []
    for each call in waiting
        if job.status = 200 then buildPage(call) else answer(call, {status: job.status})
    end for
    if fresh then announce()
end sub

' Keeps titles at hand by their key, for the requests that name one.
sub remember(items as object)
    for each item in items
        key = titleKey(item)
        known = m.titles[key]
        if known = invalid or textOr(known.logoPath) = "" then m.titles[key] = item
    end for
end sub

' Whether a screen already shows the latest of what it asks for. If so, it is told that.
function unchanged(call as object) as boolean
    if call.params.since <> m.revision then return false
    answer(call, {status: 304})
    return true
end function

sub openPage(call as object)
    if unchanged(call) then return
    if call.params.page <> "list" and m.catalog = invalid
        m.waiting.push(call)
        loadCatalog()
        return
    end if
    buildPage(call)
end sub

sub buildPage(call as object)
    if call.gone = true then return
    page = call.params.page
    view = savedView()
    if page = "list"
        call.node.content = titleList(view.list, view, "poster")
        answer(call, {status: 200, revision: m.revision})
        return
    end if
    if page = "home"
        top = m.featured
        if top.count() = 0 and m.catalog.count() > 0 then top = firstOf(m.catalog[0].items, 5)
        rows = homeRows(m.catalog, view)
    else
        top = featuredTitles(m.catalog, page)
        rows = browseRows(m.catalog, page)
    end if
    billboard = CreateObject("roSGNode", "ContentNode")
    for each item in top
        key = titleKey(item)
        billboard.appendChild(titleNode(m.titles[key], view, "hero", rankOf(m.catalog, key)))
    end for
    call.node.featured = billboard
    ' While the rows are the same ones as before, only what changed in them is built again.
    ids = ""
    for each row in rows
        ids += row.id + " "
    end for
    known = {}
    last = m.pages[page]
    if last <> invalid and last.revision = call.params.since and last.ids = ids then known = last.marks
    tree = rowTree(rows, view, known)
    m.pages[page] = {revision: m.revision, ids: ids, marks: {}}
    for each shelf in tree.getChildren(-1, 0)
        m.pages[page].marks[shelf.rowId] = shelf.mark
    end for
    call.node.content = tree
    answer(call, {status: 200, revision: m.revision})
end sub

' ---------- One title ----------

' Answers twice if it's asked for the rows as well: with the title, then with "part" = "rows".
sub openTitle(call as object)
    call.show = showTitle
    if not unchanged(call) then readTitle(call.params.key, call)
end sub

' Fetches a title and its logo ahead, so that its page opens complete.
sub glanceAt(call as object)
    key = call.params.key
    if left(key, 6) = "movie:" or left(key, 3) = "tv:" then readTitle(key)
end sub

' Runs call.show once the details are there, or can't be had: then call.status says why.
sub readTitle(key as string, call = invalid as dynamic)
    if m.details[key] <> invalid
        if call = invalid then return
        show = call.show
        show(call)
    else if share(key, call)
        parts = key.split(":")
        fetch({key: key, path: "/api/title/" + parts[0] + "/" + parts[1], done: titleRead})
    end if
end sub

sub titleRead(job as object)
    calls = sharers(job.key)
    if job.status = 200 and not isTitle(job.data) then job.status = 0
    if job.status = 200 then keepDetail(job.data)
    for each call in calls
        call.status = job.status
        show = call.show
        if call.gone <> true then show(call)
    end for
    if calls.count() = 0 and job.status = 200 and textOr(job.data.logoPath) <> "" then readLogo(job.data.logoPath)
end sub

sub keepDetail(detail as object)
    key = titleKey(detail)
    m.details[key] = detail
    m.titles[key] = detail
    remember(titlesIn(detail.recommendations))
    ' A long evening of browsing may not fill the memory.
    m.kept.push(key)
    if m.kept.count() > 60 then m.details.delete(m.kept.shift())
end sub

sub showTitle(call as object)
    detail = m.details[call.params.key]
    if detail = invalid
        answer(call, {status: call.status})
        return
    end if
    view = savedView()
    key = titleKey(detail)
    seasons = availableSeasons(detail, localDay())
    length = ""
    if detail.mediaType = "tv"
        if numberOrZero(detail.numberOfSeasons) > 0 then length = plural(detail.numberOfSeasons, "season")
    else if numberOrZero(detail.runtime) > 0
        length = runtimeText(detail.runtime)
    end if
    response = titleFields(detail, view)
    response.facts = factsLine(detail, length)
    response.tagline = textOr(detail.tagline)
    response.rank = 0
    if m.catalog <> invalid then response.rank = rankOf(m.catalog, key)
    response.credits = creditLines(detail)
    response.coming = comingText(detail)
    response.seasons = []
    for each part in seasons
        response.seasons.push(seasonFields(detail, part))
    end for
    response.playable = detail.mediaType = "movie" or seasons.count() > 0
    response.collection = ""
    if type(detail.collection) = "roAssociativeArray" and numberOrZero(detail.collection.id) > 0 then response.collection = "collection:" + detail.collection.id.toStr()
    response.status = 200
    response.revision = m.revision
    answer(call, response)
    ' The rows below take longer to put together. What the page asks for next, such as its
    ' logo, goes first.
    if call.params.rows = true then postpone(0.1, showRelated, call)
end sub

sub showRelated(call as object)
    detail = m.details[call.params.key]
    if call.gone = true or detail = invalid then return
    view = savedView()
    related = relatedTitles(detail, view)
    rows = []
    if related.count() >= 3 then rows.push({id: "related", title: "More Like This", style: "poster", items: related})
    tree = rowTree(rows, view)
    addCast(tree, detail.cast)
    call.node.content = tree
    answer(call, {status: 200, part: "rows"})
end sub

' Something to watch after a film.
sub findIdeas(call as object)
    call.show = showIdeas
    readTitle(call.params.key, call)
end sub

sub showIdeas(call as object)
    detail = m.details[call.params.key]
    if detail = invalid
        answer(call, {status: call.status, count: 0})
        return
    end if
    view = savedView()
    related = relatedTitles(detail, view)
    call.node.content = rowTree([{id: "related", title: "More Like This", style: "poster", items: related}], view)
    answer(call, {status: 200, count: related.count()})
end sub

function relatedTitles(detail as object, view as object) as object
    found = titlesIn(detail.recommendations)
    if m.catalog <> invalid then found.append(similarTo(detail, everyTitle(m.catalog), view, 18))
    seen = {}
    seen[titleKey(detail)] = true
    result = []
    for each item in found
        key = titleKey(item)
        if not seen.doesExist(key) and ratingOf(view, item) <> "down" and result.count() < 18
            seen[key] = true
            result.push(item)
        end if
    end for
    return result
end function

function creditLines(detail as object) as object
    lines = []
    cast = nameList(detail.cast, 4)
    if cast <> "" then lines.push({label: "Starring", text: cast})
    label = "Directed by"
    if detail.mediaType = "tv" then label = "Created by"
    makers = nameList(detail.directors, 3)
    if makers <> "" then lines.push({label: label, text: makers})
    upcoming = nextEpisode(detail)
    if upcoming <> invalid and longDate(upcoming.date) <> ""
        lines.push({label: "Next episode", text: episodeCode(upcoming.season, upcoming.episode) + " on " + longDate(upcoming.date)})
    end if
    return lines
end function

function nameList(people as dynamic, limit as integer) as string
    found = []
    if type(people) = "roArray"
        for each person in people
            if type(person) = "roAssociativeArray" and found.count() < limit then found.push(textOr(person.name))
        end for
    end if
    return joined(found, ", ")
end function

' The next episode with an air date still to come, or invalid.
function nextEpisode(detail as object) as dynamic
    upcoming = detail.nextAir
    if type(upcoming) <> "roAssociativeArray" or textOr(upcoming.date) <= localDay() then return invalid
    if numberOrZero(upcoming.season) = 0 or numberOrZero(upcoming.episode) = 0 then return invalid
    return upcoming
end function

function comingText(detail as object) as string
    day = textOr(detail.releaseDate)
    if day <= localDay() or longDate(day) = "" then return ""
    return "Coming " + longDate(day)
end function

function seasonFields(detail as object, part as object) as object
    fields = {season: part.season, episodes: part.episodes, name: "Season " + part.season.toStr(), year: ""}
    for each season in detail.seasons
        if type(season) = "roAssociativeArray" and numberOrZero(season.seasonNumber) = part.season
            fields.name = textOr(season.name, fields.name)
            fields.year = left(textOr(season.airDate), 4)
        end if
    end for
    return fields
end function

' The tiles of one season, the announced ones included.
sub openSeason(call as object)
    call.show = showSeason
    if not unchanged(call) then readTitle(call.params.key, call)
end sub

sub showSeason(call as object)
    detail = m.details[call.params.key]
    if detail = invalid
        answer(call, {status: call.status})
        return
    end if
    count = 0
    for each season in detail.seasons
        if type(season) = "roAssociativeArray" and numberOrZero(season.seasonNumber) = call.params.season then count = numberOrZero(season.episodeCount)
    end for
    record = savedView().history[call.params.key]
    call.node.content = episodeTree(call.params.season, count, record, nextEpisode(detail), numberOrZero(detail.runtime), call.params.playing)
    answer(call, {status: 200, revision: m.revision, point: resumePoint(record)})
end sub

' ---------- Lists of titles ----------

' A person's work or a collection, by a key such as "person:7".
sub openList(call as object)
    parts = call.params.key.split(":")
    fetch({call: call, path: "/api/" + parts[0] + "/" + parts[1], done: listRead})
end sub

sub listRead(job as object)
    if job.status = 200
        items = titlesIn(job.data.items)
        remember(items)
        job.call.node.content = titleList(items, savedView(), "poster")
        answer(job.call, {status: 200, name: textOr(job.data.name), description: textOr(job.data.description), count: items.count(), revision: m.revision})
    else
        answer(job.call, {status: job.status})
    end if
end sub

sub searchTitles(call as object)
    fetch({call: call, path: "/api/search?q=" + left(call.params.query, 100).encodeUriComponent(), done: searchRead})
end sub

sub searchRead(job as object)
    query = job.call.params.query
    if job.status <> 200
        answer(job.call, {status: job.status, query: query})
        return
    end if
    items = titlesIn(job.data.results)
    remember(items)
    response = {status: 200, query: query, genre: "", people: peopleIn(job.data.people)}
    genre = invalid
    if m.catalog <> invalid then genre = genreMatch(query, everyTitle(m.catalog))
    if genre <> invalid
        response.genre = genre.title
        items = everyTitle([genre, {items: items}])
    end if
    response.count = items.count()
    job.call.node.content = titleList(items, savedView(), "poster")
    answer(job.call, response)
end sub

' The first few people of a search, as buttons that open their page. Of those who share a name
' only the best known: nothing here could tell them apart.
function peopleIn(list as dynamic) as object
    result = []
    if type(list) <> "roArray" then return result
    names = {}
    for each person in list
        if type(person) = "roAssociativeArray" and numberOrZero(person.id) > 0 and textOr(person.name) <> ""
            if result.count() < 6 and not names.doesExist(person.name)
                names[person.name] = true
                result.push({id: "person:" + person.id.toStr(), text: person.name, icon: "user"})
            end if
        end if
    end for
    return result
end function

' What to show before anything is typed: recent searches, and what's trending.
sub suggestTitles(call as object)
    if call.params.since = m.revision
        answer(call, {status: 304})
        return
    end if
    view = savedView()
    recent = []
    queries = saved("searches")
    if type(queries) = "roArray"
        for each query in queries
            if textOr(query) <> "" then recent.push(query)
        end for
    end if
    items = []
    heading = ""
    if m.catalog <> invalid and m.catalog.count() > 0
        items = m.catalog[0].items
        heading = m.catalog[0].title
    end if
    call.node.content = titleList(items, view, "poster")
    answer(call, {status: 200, recent: recent, heading: heading, revision: m.revision})
end sub

' ---------- Logos ----------

' Title artwork is transparent and sometimes black, for light pages. This fetches one and
' looks at it, so that a screen can set the title in type instead of showing nothing.
sub fetchLogo(call as object)
    readLogo(call.params.path, call)
end sub

sub readLogo(path as string, call = invalid as dynamic)
    if m.logos[path] <> invalid
        answer(call, m.logos[path])
    else if share(path, call)
        file = "tmp:/logo-" + CreateObject("roRegex", "[^a-zA-Z0-9]", "g").replaceAll(path, "")
        logo = {status: 0, uri: "", width: 0, height: 0, missing: 2, light: -1}
        fetchElsewhere({key: path, logo: logo, file: file + ".png", done: logoRead, seconds: 10}, "https://image.tmdb.org/t/p/w500" + path)
        ' A small one, only to see how light it is.
        fetchElsewhere({key: path, logo: logo, file: file + "-small.png", done: logoRead, seconds: 10, small: true}, "https://image.tmdb.org/t/p/w45" + path)
    end if
end sub

sub logoRead(job as object)
    logo = job.logo
    logo.missing--
    bytes = CreateObject("roByteArray")
    if job.small = true
        if job.status = 200 and bytes.readFile(job.file)
            ' A damaged file must not take the whole thread with it.
            try
                logo.light = lightOf(bytes)
            catch damage
                logo.light = -1
            end try
        end if
        deleteFile(job.file)
    else
        logo.status = job.status
        if job.status = 200 and bytes.readFile(job.file, 0, 24) and isPng(bytes)
            logo.width = bigNumber(bytes, 16)
            logo.height = bigNumber(bytes, 20)
            logo.uri = job.file
        end if
    end if
    if logo.missing > 0 then return
    ' Drawn for white paper, it would drown in the dark.
    if logo.light >= 0 and logo.light < 0.22 then logo.uri = ""
    if logo.status = 200 then m.logos[job.key] = logo
    for each call in sharers(job.key)
        answer(call, logo)
    end for
end sub
