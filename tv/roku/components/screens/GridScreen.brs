sub init()
    for each id in ["body", "heading", "count", "about", "name", "facts", "grid", "notice", "spinner", "artTimer"]
        m[id] = m.top.findNode(id)
    end for
    m.count.font = typeface("body")
    m.about.font = typeface("body")
    m.facts.font = typeface("body")
    m.revision = -1
    m.ready = false
    m.grid.observeFieldScoped("focused", "cardFocused")
    m.grid.observeFieldScoped("itemSelected", "cardSelected")
    m.notice.observeFieldScoped("selected", "noticeAnswered")
    m.artTimer.observeFieldScoped("fire", "showArt")
    setScenery("glow", "")
end sub

sub enter()
    m.isList = m.top.args.page = "list"
    m.top.navigation = m.isList
    if m.isList or not m.ready then loadCards()
    takeFocus()
end sub

sub leave()
    showArt()
    m.artTimer.control = "stop"
end sub

sub refresh()
    if m.isList then loadCards()
end sub

function goBack() as boolean
    if not m.isList or not m.ready or m.grid.itemFocused < 7 then return false
    m.grid.jumpToItem = 0
    return true
end function

sub takeFocus()
    if m.notice.visible
        m.notice.callFunc("takeFocus")
    else if m.ready
        m.grid.setFocus(true)
    else
        m.top.setFocus(true)
    end if
end sub

sub loadCards()
    drop(m.request)
    m.looking = m.grid.hasFocus()
    if not m.ready then m.spinner.turning = true
    if m.isList
        m.request = ask("page", {page: "list", since: m.revision}, "cardsReady")
    else
        m.request = ask("list", {key: m.top.args.key}, "cardsReady")
    end if
end sub

sub cardsReady(event as object)
    if not answers(event, m.request) then return
    request = m.request
    m.request = invalid
    m.spinner.turning = false
    result = event.getData()
    if result.status = 304 then return
    if result.status <> 200
        if not m.ready then showNotice("No signal", troubleText(result.status), {id: "retry", text: "Try again", icon: "replay"})
        return
    end if
    m.revision = result.revision
    count = request.content.getChildCount()
    if count = 0
        m.ready = false
        glide(m.body, "opacity", 0, 0.15)
        if m.isList
            showNotice("Nothing on your list yet", "Choose My List on a film or a series and it will wait for you here.", {id: "home", text: "Find something", icon: "search"})
        else
            showNotice("Nothing here", "There is nothing to watch here yet.", {id: "back", text: "Go back", icon: "back"})
        end if
        return
    end if
    if not m.isList
        m.heading.translation = [96, 54]
        m.count.translation = [1524, 60]
        letter(m.heading, capitals(result.name), "title")
        letter(m.about, paragraph(result.description), "body")
        m.about.visible = true
    else
        letter(m.heading, "MY LIST", "title")
    end if
    m.count.text = plural(count, "title")
    m.grid.callFunc("load", request.content, placeIn(request.content))
    m.notice.visible = false
    first = not m.ready
    m.ready = true
    cardFocused()
    if first
        glide(m.body, "opacity", 1, 0.25)
        if not hasFocusElsewhere() then takeFocus()
    end if
end sub

' The focus stays with its card. At the start of the list it stays there, unless someone was
' looking at that very card.
function placeIn(content as object) as integer
    if m.looking or m.grid.itemFocused > 0 then return m.grid.callFunc("placeIn", content)
    return m.grid.itemFocused
end function

' The navigation bar may have the focus while a page loads.
function hasFocusElsewhere() as boolean
    return not m.top.isInFocusChain()
end function

sub showNotice(title as string, text as string, button as object)
    m.notice.view = {title: title, text: text, buttons: [button]}
    m.notice.visible = true
    if m.top.isInFocusChain() then takeFocus()
end sub

sub noticeAnswered()
    pressed = m.notice.selected
    if pressed = "retry"
        m.notice.visible = false
        m.top.setFocus(true)
        loadCards()
    else
        tell({go: pressed})
    end if
end sub

sub cardFocused()
    card = m.grid.focused
    if card = invalid or not m.ready then return
    letter(m.name, card.title, "strong")
    m.facts.text = card.facts
    m.facts.translation = [120 + m.name.boundingRect().width, 240]
    restart(m.artTimer)
    glance(card)
end sub

sub showArt()
    if m.grid.focused <> invalid then setScenery("glow", artOf(m.grid.focused))
end sub

sub cardSelected(event as object)
    card = m.grid.callFunc("cardAt", event.getData())
    if card <> invalid then tell({go: "open", screen: "DetailsScreen", args: {title: card}})
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press or key <> "play" or not m.ready then return false
    if m.grid.focused <> invalid then play(m.grid.focused)
    return true
end function
