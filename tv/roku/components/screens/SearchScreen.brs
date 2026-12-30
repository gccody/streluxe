sub init()
    for each id in ["keyboard", "recent", "queries", "results", "heading", "facts", "spinner", "people", "grid", "nothing", "pause", "artTimer"]
        m[id] = m.top.findNode(id)
    end for
    m.top.findNode("title").font = typeface("title")
    m.top.findNode("recentTitle").font = typeface("body")
    m.nothing.font = typeface("body")
    m.facts.font = typeface("body")
    ' Whole words when spoken, not letter by letter.
    m.keyboard.domain = "generic"
    m.keyboard.textEditBox.hintText = "Titles, people or genres"
    m.keyboard.textEditBox.hintTextColor = "0x8C8C8CFF"
    m.shown = ""
    m.found = ""
    m.revision = -1
    m.zone = "keyboard"
    m.keyboard.observeFieldScoped("text", "typed")
    m.queries.observeFieldScoped("itemSelected", "repeatSearch")
    m.people.observeFieldScoped("selected", "personChosen")
    m.grid.observeFieldScoped("itemSelected", "cardSelected")
    m.grid.observeFieldScoped("focused", "cardFocused")
    m.pause.observeFieldScoped("fire", "search")
    m.artTimer.observeFieldScoped("fire", "showArt")
    setScenery("glow", "")
end sub

sub enter()
    arrange()
    typed()
    if m.zone = "grid" and m.grid.content <> invalid
        m.grid.setFocus(true)
    else if m.zone = "people"
        m.people.setFocus(true)
    else
        m.keyboard.setFocus(true)
    end if
end sub

sub leave()
    m.pause.control = "stop"
    m.artTimer.control = "stop"
    if m.zone = "grid" then showArt()
end sub

' The keyboard has a size of its own, and may only know it once it is on show. The rest goes
' around it.
sub arrange()
    if m.placed = true then return
    size = m.keyboard.boundingRect()
    m.placed = size.width > 300 and size.width < 700 and size.height > 300
    if not m.placed then size = {width: 580, height: 720}
    x = 96 + size.width + 64
    columns = int((1824 + 8 + 15 - (x - 8)) / 251)
    m.grid.numColumns = columns
    ' Against the right edge, so that the margins are equal.
    x = 1824 - (columns * 251 - 15 - 16)
    m.results.translation = [x, 74]
    m.people.room = 1824 - x
    m.recent.translation = [96, 176 + size.height + 34]
    m.queries.itemSize = [size.width, 60]
    m.queries.numRows = int((1040 - (176 + size.height + 34 + 48)) / 62)
end sub

' ---------- Before anything is typed ----------

sub suggest()
    drop(m.request)
    m.spinner.turning = false
    m.request = ask("suggestions", {since: m.revision}, "suggestionsReady")
end sub

sub suggestionsReady(event as object)
    if not answers(event, m.request) then return
    request = m.request
    m.request = invalid
    result = event.getData()
    if result.status = 304 then return
    m.revision = result.revision
    recent = []
    for each query in result.recent
        recent.push({key: query, title: query, icon: "recent", note: ""})
    end for
    m.queries.callFunc("load", recent)
    m.recent.visible = recent.count() > 0
    ' Whoever comes back from a title is still on its card.
    place = 0
    if m.zone = "grid" then place = m.grid.callFunc("placeIn", request.content)
    showResults(request.content, result.heading, "", [], place)
end sub

sub repeatSearch(event as object)
    m.keyboard.text = m.queries.content.getChild(event.getData()).key
    focusOn("keyboard")
end sub

' ---------- Searching ----------

sub typed()
    if m.keyboard.text.trim() = ""
        m.pause.control = "stop"
        m.shown = ""
        suggest()
    else
        searchIn(0.35)
    end if
end sub

sub searchIn(seconds as float)
    m.pause.duration = seconds
    restart(m.pause)
end sub

sub search()
    query = m.keyboard.text.trim()
    if query = "" then return
    drop(m.request)
    m.request = invalid
    m.spinner.turning = query <> m.shown
    if query = m.shown then return
    m.request = ask("search", {query: query}, "found")
end sub

sub found(event as object)
    if not answers(event, m.request) then return
    request = m.request
    m.request = invalid
    m.spinner.turning = false
    result = event.getData()
    m.recent.visible = false
    m.shown = ""
    m.revision = -1
    if result.status <> 200
        showResults(invalid, "No signal", troubleText(result.status), [])
        ' The keyboard has no key for trying again.
        if result.status = 0 then searchIn(4)
        return
    end if
    m.shown = result.query
    what = " for " + chr(8220) + result.query + chr(8221)
    if result.genre <> ""
        showResults(request.content, result.genre + "   ·   " + plural(result.count, "title"), "", result.people)
    else if result.count > 0
        showResults(request.content, plural(result.count, "result") + what, "", result.people)
    else if result.people.count() > 0
        showResults(invalid, "People" + what, "", result.people)
    else
        showResults(invalid, "No results" + what, "Check the spelling, or try part of the title.", [])
    end if
end sub

sub showResults(content as dynamic, heading as string, message as string, people as object, place = 0 as integer)
    arrange()
    m.found = heading
    m.nothing.text = message
    m.nothing.visible = message <> ""
    m.people.visible = people.count() > 0
    if m.people.visible
        m.people.buttons = people
        m.grid.translation = [-8, 158]
    else
        m.grid.translation = [-8, 66]
    end if
    m.grid.visible = content <> invalid
    m.grid.callFunc("load", content, place)
    if (m.zone = "grid" and content = invalid) or (m.zone = "people" and not m.people.visible) then focusOn("keyboard") else writeHeading()
end sub

' The line above the results says what they are, and with the focus among them, which title it
' is on: posters look alike, and some films share a name.
sub writeHeading()
    m.heading.width = 0
    if m.zone = "grid" and m.grid.focused <> invalid
        card = m.grid.focused
        letter(m.heading, card.title, "strong")
        ' The year and the kind; there's no room for more.
        facts = card.facts.split("   ·   ")
        if facts.count() > 2 then facts = [facts[0], facts[1]]
        m.facts.text = joined(facts, "   ·   ")
        room = 1824 - m.results.translation[0] - 24 - m.facts.boundingRect().width
        if m.heading.boundingRect().width > room then m.heading.width = room
        m.facts.translation = [m.heading.boundingRect().width + 24, 0]
    else
        letter(m.heading, m.found, "strong")
        m.facts.text = ""
        m.spinner.translation = [m.heading.boundingRect().width + 22, 5]
    end if
end sub

' ---------- Results ----------

sub cardFocused()
    if m.zone <> "grid" or m.grid.focused = invalid then return
    writeHeading()
    restart(m.artTimer)
    glance(m.grid.focused)
end sub

sub showArt()
    if m.grid.focused <> invalid then setScenery("glow", artOf(m.grid.focused))
end sub

sub cardSelected(event as object)
    card = m.grid.callFunc("cardAt", event.getData())
    if card = invalid then return
    keepSearch()
    tell({go: "open", screen: "DetailsScreen", args: {title: card}})
end sub

sub personChosen()
    keepSearch()
    tell({go: "open", screen: "GridScreen", args: {key: m.people.selected}})
end sub

' A search counts once it led somewhere.
sub keepSearch()
    if m.shown <> "" then ask("addSearch", {query: m.shown})
end sub

sub focusOn(zone as string)
    m.zone = zone
    if zone = "grid"
        m.grid.setFocus(true)
        cardFocused()
    else if zone = "people"
        m.people.setFocus(true)
    else if zone = "recent"
        m.queries.setFocus(true)
    else
        m.keyboard.setFocus(true)
    end if
    if zone <> "grid" then writeHeading()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    target = ""
    titles = m.grid.content <> invalid and m.grid.content.getChildCount() > 0
    if m.zone = "grid"
        if key = "left" then target = "keyboard"
        if key = "up" and m.people.visible then target = "people"
        if key = "play"
            if m.grid.focused = invalid then return true
            keepSearch()
            play(m.grid.focused)
            return true
        end if
    else if m.zone = "people"
        if key = "left" then target = "keyboard"
        if key = "down" and titles then target = "grid"
    else if key = "right"
        if m.people.visible then target = "people"
        if titles then target = "grid"
    else if key = "down" and m.zone = "keyboard"
        if m.recent.visible then target = "recent"
    else if key = "up" and m.zone = "recent"
        target = "keyboard"
    end if
    if target = "" then return false
    click("navsingle")
    focusOn(target)
    return true
end function
