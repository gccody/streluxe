' Content trees for the screens' lists, built on the data thread.

' Everything a card or the text beside it shows about a title.
function titleFields(item as object, viewer as object) as object
    key = titleKey(item)
    fields = {
        title: item.title
        key: key
        mediaType: item.mediaType
        overview: textOr(item.overview)
        posterPath: textOr(item.posterPath)
        backdropPath: textOr(item.backdropPath)
        logoPath: textOr(item.logoPath)
        score: scoreText(item.voteAverage)
        facts: factsLine(item, "")
        saved: viewer.saved.doesExist(key)
    }
    fields.append(resumeFields(viewer.history[key]))
    return fields
end function

function factsLine(item as object, length as string) as string
    kind = "Film"
    if item.mediaType = "tv" then kind = "TV Series"
    ' Three short ones, or else two: a long line would run into the bright part of the artwork.
    genres = joined(firstOf(wholeGenres(item), 3), ", ")
    if len(genres) > 30 then genres = joined(firstOf(wholeGenres(item), 2), ", ")
    return joined([textOr(item.year), length, kind, genres], "   ·   ")
end function

' Where the viewer is with a title, in numbers and in words.
function resumeFields(record as dynamic) as object
    point = resumePoint(record)
    fields = {season: 0, episode: 0, code: "", note: "", progress: 0, playLabel: "Play"}
    if point = invalid then return fields
    fields.season = point.season
    fields.episode = point.episode
    if point.season > 0 or point.episode > 0 then fields.code = episodeCode(point.season, point.episode)
    fields.note = "Up next"
    verb = "Play"
    if point.position > 0
        verb = "Resume"
        if point.duration > 0
            fields.note = timeLeft(point.position, point.duration)
            fields.progress = point.position / point.duration
        end if
    end if
    fields.playLabel = joined([verb, fields.code], " ")
    return fields
end function

function titleNode(item as object, viewer as object, style as string, rank = 0 as integer) as object
    node = CreateObject("roSGNode", "TitleNode")
    fields = titleFields(item, viewer)
    fields.style = style
    fields.rank = rank
    node.setFields(fields)
    return node
end function

function titleList(items as object, viewer as object, style as string) as object
    list = CreateObject("roSGNode", "ListNode")
    nodes = []
    for each item in items
        nodes.push(titleNode(item, viewer, style))
    end for
    list.appendChildren(nodes)
    return list
end function

' A RowList's content. Rows whose marks are the "known" ones stay empty: the screen that asks
' has them already, and keeps them (see CardRows.brs).
function rowTree(rows as object, viewer as object, known = {} as object) as object
    tree = CreateObject("roSGNode", "ListNode")
    for each row in rows
        shelf = tree.createChild("RowNode")
        mark = markOf(row, viewer)
        if known[row.id] <> mark
            nodes = []
            rank = 0
            for each item in row.items
                if row.style = "ranked" then rank++
                nodes.push(titleNode(item, viewer, row.style, rank))
            end for
            shelf.appendChildren(nodes)
        end if
        shelf.setFields({title: row.title, rowId: row.id, style: row.style, mark: mark})
    end for
    return tree
end function

' Changes with anything a row shows.
function markOf(row as object, viewer as object) as string
    mark = row.style + row.title
    for each item in row.items
        key = titleKey(item)
        mark += " " + key
        if viewer.saved.doesExist(key) then mark += "+"
        point = resumePoint(viewer.history[key])
        if point <> invalid then mark += "@" + joined([point.season.toStr(), point.episode.toStr(), cint(point.position).toStr(), cint(point.duration).toStr()], "/")
    end for
    return mark
end function

' The people of a title. Their key says what to open: "person:7".
sub addCast(tree as object, cast as dynamic)
    if type(cast) <> "roArray" then return
    nodes = []
    for each member in cast
        if type(member) = "roAssociativeArray" and textOr(member.name) <> ""
            node = CreateObject("roSGNode", "TitleNode")
            key = ""
            if numberOrZero(member.id) > 0 then key = "person:" + member.id.toStr()
            node.setFields({title: member.name, key: key, style: "person", posterPath: textOr(member.profilePath)})
            nodes.push(node)
        end if
    end for
    if nodes.count() = 0 then return
    shelf = tree.createChild("RowNode")
    shelf.setFields({title: "Cast", rowId: "cast", style: "person"})
    shelf.appendChildren(nodes)
end sub

function episodeTree(season as integer, count as integer, record as dynamic, upcoming as dynamic, runtime as integer, playing = invalid as dynamic) as object
    tree = CreateObject("roSGNode", "ListNode")
    parts = {}
    if type(record) = "roAssociativeArray" and type(record.parts) = "roAssociativeArray" then parts = record.parts
    point = resumePoint(record)
    nodes = []
    for episode = 1 to count
        fields = {season: season, episode: episode, state: "", note: "", progress: 0}
        if runtime > 0 then fields.note = runtimeText(runtime)
        part = parts[partKey(season, episode)]
        here = point <> invalid and point.season = season and point.episode = episode
        if upcoming <> invalid and (season > upcoming.season or (season = upcoming.season and episode >= upcoming.episode))
            fields.state = "upcoming"
            fields.note = "Upcoming"
            if season = upcoming.season and episode = upcoming.episode then fields.note = shortDate(upcoming.date)
        else if type(part) = "roAssociativeArray" and part.done = true
            fields.state = "watched"
            fields.note = "Watched"
        else if type(part) = "roAssociativeArray" and amount(part.position) > 0 and amount(part.duration) > 0
            fields.state = "started"
            fields.note = timeLeft(part.position, part.duration)
            fields.progress = part.position / part.duration
        else if here
            fields.state = "current"
            fields.note = "Up next"
        end if
        if playing <> invalid and playing.season = season and playing.episode = episode
            fields.state = "playing"
            fields.note = "Playing"
        end if
        node = CreateObject("roSGNode", "EpisodeNode")
        node.setFields(fields)
        nodes.push(node)
    end for
    tree.appendChildren(nodes)
    return tree
end function
