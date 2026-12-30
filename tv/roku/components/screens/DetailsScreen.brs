sub init()
    for each id in ["sheet", "upper", "info", "credits", "progress", "bar", "rest", "remark", "buttons", "heading", "rows"]
        m[id] = m.top.findNode(id)
    end for
    m.rest.font = typeface("body")
    m.remark.font = typeface("strong")
    m.revision = -1
    m.zone = "sheet"
    m.detail = invalid
    m.unknown = true
    m.canPlay = true
    m.complete = false
    m.buttons.observeFieldScoped("selected", "buttonPressed")
    m.rows.observeFieldScoped("focused", "cardFocused")
    m.rows.observeFieldScoped("rowItemSelected", "cardSelected")
end sub

sub enter()
    if m.item = invalid
        m.item = m.top.args.title.clone(false)
        showItem()
        showButtons()
    end if
    loadDetail()
    takeFocus()
end sub

' What is still on its way would only hold up what comes next, such as playing.
sub leave()
    drop(m.request)
    m.request = invalid
end sub

sub refresh()
    loadDetail()
end sub

function goBack() as boolean
    if m.zone <> "rows" then return false
    showSheet()
    return true
end function

sub takeFocus()
    if m.zone = "rows" then m.rows.setFocus(true) else m.buttons.setFocus(true)
end sub

' ---------- What it shows ----------

sub loadDetail()
    drop(m.request)
    since = -1
    if m.complete then since = m.revision
    m.request = ask("title", {key: m.item.key, since: since, rows: not m.complete}, "detailReady")
end sub

sub detailReady(event as object)
    if not answers(event, m.request) then return
    m.unknown = false
    result = event.getData()
    if result.status = 304 then return
    if result.status <> 200
        if m.detail = invalid then explain(result.status)
        return
    end if
    if result.part = "rows"
        m.complete = true
        if m.request.content.getChildCount() = 0 then return
        m.rows.callFunc("load", m.request.content)
        glide(m.rows, "opacity", 1, 0.3)
        return
    end if
    first = m.detail = invalid
    m.detail = result
    m.canPlay = result.playable
    m.revision = result.revision
    fields = {}
    for each name in ["title", "overview", "posterPath", "backdropPath", "logoPath", "score", "facts", "rank", "saved", "season", "episode", "code", "note", "progress", "playLabel"]
        fields[name] = result[name]
    end for
    m.item = m.item.clone(false)
    m.item.setFields(fields)
    m.remark.text = result.coming
    if not result.playable and result.coming = "" then m.remark.text = "No episodes have aired yet."
    if first then showCredits(result.credits)
    showItem()
    showButtons()
end sub

' There is no detail to show. What the card knew stays, and playing may still work.
sub explain(status as integer)
    m.remark.text = troubleText(status)
    m.canPlay = status <> 403
    showItem()
    showButtons()
end sub

sub showItem()
    m.info.expectLogo = m.unknown
    m.info.title = m.item
    letter(m.heading, capitals(m.item.title), "heading")
    showScenery()
    m.progress.visible = m.item.progress > 0 and m.remark.text = ""
    m.bar.width = 420 * m.item.progress
    m.rest.text = m.item.note
    arrange()
end sub

' The artwork steps back when the rows come up.
sub showScenery()
    if m.zone = "rows" then setScenery("glow", artOf(m.item)) else setScenery("full", artOf(m.item))
end sub

sub showCredits(credits as object)
    for each credit in credits
        line = m.credits.createChild("LayoutGroup")
        line.layoutDirection = "horiz"
        line.itemSpacings = [14]
        label = line.createChild("Label")
        label.font = typeface("body")
        label.color = "0x9A9A9AFF"
        label.text = credit.label
        value = line.createChild("Label")
        value.color = "0xE6E6E6FF"
        letter(value, credit.text, "body")
    end for
    glide(m.credits, "opacity", 1, 0.35, "linear", 0.1)
end sub

' The text stands on the buttons: it moves up to make room for what comes in later.
sub arrange()
    height = m.info.depth
    m.credits.translation = [0, height + 22]
    if m.credits.getChildCount() > 0 then height += 22 + m.credits.boundingRect().height
    bottom = 750
    if m.progress.visible or m.remark.text <> "" then bottom = 700
    corner = [96, bottom - height]
    if m.placed = true then glide(m.upper, "translation", corner, 0.3) else m.upper.translation = corner
    m.placed = true
end sub

sub showButtons()
    buttons = []
    if m.canPlay
        buttons.push({id: "play", text: m.item.playLabel, icon: "play"})
        if m.item.progress > 0 then buttons.push({id: "fresh", text: "Start over", icon: "replay"})
    end if
    if m.detail <> invalid and m.detail.seasons.count() > 0 then buttons.push({id: "episodes", text: "Episodes", icon: "episodes"})
    saving = {id: "list", text: "My List", icon: "plus"}
    if m.item.saved then saving.icon = "check"
    buttons.push(saving)
    if m.detail = invalid and m.remark.text <> "" and m.canPlay then buttons.push({id: "again", text: "Try again", icon: "replay"})
    if m.detail <> invalid and m.detail.collection <> "" then buttons.push({id: "collection", text: "Collection", icon: "episodes"})
    if m.item.note <> "" then buttons.push({id: "forget", text: "Remove from row", icon: "close"})
    m.buttons.buttons = buttons
end sub

' ---------- What it does ----------

sub buttonPressed()
    pressed = m.buttons.selected
    if pressed = "play"
        play(m.item)
    else if pressed = "fresh"
        play(m.item, m.item.season, m.item.episode, true)
    else if pressed = "episodes"
        season = m.item.season
        if season = 0 then season = m.detail.seasons[0].season
        tell({go: "open", screen: "EpisodesScreen", args: {title: m.item, seasons: m.detail.seasons, season: season, episode: m.item.episode}})
    else if pressed = "list"
        m.item.saved = not m.item.saved
        showButtons()
        ask("toggleList", {key: m.item.key})
        if m.item.saved then tell({go: "toast", text: "Added to My List"}) else tell({go: "toast", text: "Removed from My List"})
    else if pressed = "again"
        m.remark.text = ""
        showItem()
        showButtons()
        loadDetail()
    else if pressed = "collection"
        tell({go: "open", screen: "GridScreen", args: {key: m.detail.collection}})
    else if pressed = "forget"
        ask("forget", {key: m.item.key})
        m.item.setFields({season: 0, episode: 0, code: "", note: "", progress: 0, playLabel: "Play"})
        m.buttons.current = "play"
        showItem()
        showButtons()
        tell({go: "toast", text: "Removed from Continue Watching"})
    end if
end sub

sub showRows()
    m.zone = "rows"
    m.rows.setFocus(true)
    glide(m.sheet, "opacity", 0, 0.16, "linear")
    glide(m.sheet, "translation", [0, -220], 0.42)
    glide(m.heading, "opacity", 1, 0.3, "linear", 0.14)
    glide(m.rows, "translation", [0, 180], 0.42)
    showScenery()
    cardFocused()
end sub

sub showSheet()
    m.zone = "sheet"
    m.buttons.setFocus(true)
    glide(m.sheet, "opacity", 1, 0.3, "linear", 0.12)
    glide(m.sheet, "translation", [0, 0], 0.42)
    glide(m.heading, "opacity", 0, 0.12, "linear")
    glide(m.rows, "translation", [0, 926], 0.42)
    showScenery()
end sub

sub cardFocused()
    if m.zone = "rows" and m.rows.focused <> invalid then glance(m.rows.focused)
end sub

sub cardSelected(event as object)
    card = m.rows.callFunc("cardAt", event.getData())
    if card = invalid then return
    if card.style <> "person"
        tell({go: "open", screen: "DetailsScreen", args: {title: card}})
    else if card.key <> ""
        tell({go: "open", screen: "GridScreen", args: {key: card.key}})
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if m.zone = "sheet"
        if key = "down"
            if m.rows.content <> invalid
                click("navsingle")
                showRows()
            end if
            return true
        else if key = "play"
            if m.canPlay then play(m.item)
            return true
        end if
    else if key = "up"
        click("navsingle")
        showSheet()
        return true
    end if
    return false
end function
