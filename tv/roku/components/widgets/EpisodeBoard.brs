sub init()
    for each id in ["seasons", "about", "episodes", "pause"]
        m[id] = m.top.findNode(id)
    end for
    m.about.font = typeface("body")
    m.revision = -1
    m.season = 0
    m.returning = false
    ' Whether the keys belong here: the episodes take the focus as soon as there are any.
    m.active = false
    m.seasons.observeFieldScoped("focused", "seasonFocused")
    m.seasons.observeFieldScoped("itemSelected", "seasonSelected")
    m.episodes.observeFieldScoped("focused", "describe")
    m.episodes.observeFieldScoped("itemSelected", "episodeSelected")
    m.pause.observeFieldScoped("fire", "showSeason")
end sub

sub show()
    view = m.top.view
    if view = invalid then return
    width = m.top.seasonWidth
    m.seasons.itemSize = [width, 72]
    m.about.translation = [width + 68, 0]
    m.about.width = m.top.columns * 252 - 20
    m.episodes.translation = [width + 60, 62]
    m.episodes.numColumns = m.top.columns
    m.season = view.season
    m.wanted = view.episode
    m.revision = -1
    m.active = false
    m.episodes.callFunc("load", invalid, 0)
    still(m.episodes, "opacity", 0)
    m.about.text = ""
    listSeasons()
    loadSeason()
end sub

sub reload(returning as boolean)
    m.returning = returning
    loadSeason()
end sub

sub takeFocus()
    m.active = true
    if m.episodes.content <> invalid then m.episodes.setFocus(true) else m.seasons.setFocus(true)
end sub

sub listSeasons()
    items = []
    current = 0
    for each part in m.top.view.seasons
        if part.season = m.season then current = items.count()
        items.push({key: part.season.toStr(), title: part.name, note: part.episodes.toStr(), chosen: part.season = m.season})
    end for
    m.seasons.callFunc("load", items)
    m.seasons.jumpToItem = current
end sub

sub loadSeason()
    drop(m.request)
    m.request = ask("season", {key: m.top.view.key, season: m.season, since: m.revision, playing: m.top.view.playing}, "seasonReady")
end sub

sub seasonReady(event as object)
    if not answers(event, m.request) then return
    request = m.request
    m.request = invalid
    result = event.getData()
    returning = m.returning
    m.returning = false
    if result.status <> 200 then return
    m.revision = result.revision
    if returning and result.point <> invalid
        ' Back from the player, which may have gone on to a later episode.
        if result.point.season <> m.season
            openSeason(result.point.season, result.point.episode)
            return
        end if
        m.wanted = result.point.episode
    end if
    place = m.episodes.itemFocused
    first = m.episodes.content = invalid
    if m.wanted > 0 then place = m.wanted - 1
    m.wanted = 0
    m.episodes.callFunc("load", request.content, place)
    glide(m.episodes, "opacity", 1, 0.2)
    if first and m.active then m.episodes.setFocus(true)
    describe()
end sub

' ---------- Seasons ----------

sub seasonFocused()
    m.pause.control = "stop"
    line = m.seasons.focused
    if line <> invalid and m.seasons.hasFocus() and line.key.toInt() <> m.season then m.pause.control = "start"
end sub

' The episodes follow the season with the focus, once the viewer pauses there.
sub showSeason()
    openSeason(m.seasons.focused.key.toInt(), 1)
end sub

sub openSeason(season as integer, episode as integer)
    m.pause.control = "stop"
    m.season = season
    m.wanted = episode
    m.revision = -1
    for i = 0 to m.seasons.content.getChildCount() - 1
        line = m.seasons.content.getChild(i)
        line.chosen = line.key.toInt() = season
        if line.chosen and not m.seasons.hasFocus() then m.seasons.jumpToItem = i
    end for
    loadSeason()
end sub

sub seasonSelected(event as object)
    enterSeason(m.seasons.content.getChild(event.getData()))
end sub

' On to the episodes of a season.
sub enterSeason(line as object)
    if line.key.toInt() <> m.season then openSeason(line.key.toInt(), 1)
    m.episodes.setFocus(true)
    describe()
end sub

' ---------- Episodes ----------

sub describe()
    item = m.episodes.focused
    if item = invalid then return
    name = "Season " + item.season.toStr()
    line = m.seasons.focused
    if line <> invalid and line.key.toInt() = item.season then name = line.title
    m.about.text = joined([name, "Episode " + item.episode.toStr(), item.note], "   ·   ")
end sub

sub episodeSelected(event as object)
    pick(m.episodes.callFunc("cardAt", event.getData()))
end sub

sub pick(item as dynamic)
    if item <> invalid then m.top.chosen = {season: item.season, episode: item.episode, state: item.state}
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "right" and m.seasons.hasFocus() and m.episodes.content <> invalid
        click("navsingle")
        enterSeason(m.seasons.focused)
        return true
    else if key = "left" and m.episodes.hasFocus()
        click("navsingle")
        m.seasons.setFocus(true)
        return true
    else if key = "play" and m.episodes.hasFocus()
        pick(m.episodes.focused)
        return true
    end if
    return false
end function
