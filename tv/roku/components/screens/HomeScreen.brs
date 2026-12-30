sub init()
    for each id in ["skeleton", "billboard", "slide", "hero", "buttons", "dots", "panel", "rows", "hint", "trouble", "slideTimer", "artTimer", "swap"]
        m[id] = m.top.findNode(id)
    end for
    m.revision = -1
    m.index = 0
    m.turns = 0
    m.zone = "billboard"
    m.active = false
    m.ready = false
    m.rows.observeFieldScoped("focused", "cardFocused")
    m.rows.observeFieldScoped("rowItemSelected", "cardSelected")
    m.buttons.observeFieldScoped("selected", "buttonPressed")
    m.trouble.observeFieldScoped("selected", "tryAgain")
    m.slideTimer.observeFieldScoped("fire", "advance")
    m.artTimer.observeFieldScoped("fire", "showArt")
    m.swap.observeFieldScoped("fire", "swapSlide")
    star = m.top.findNode("star")
    star.font = typeface("signs")
    star.text = icon("options")
    m.top.findNode("beside").font = typeface("strong")
    m.top.findNode("use").font = typeface("body")
    m.hinted = false
    m.top.navigation = true
    showSkeleton()
end sub

sub enter()
    m.active = true
    m.turns = 0
    loadPage()
    takeFocus()
    if m.ready and m.zone = "billboard" then m.slideTimer.control = "start"
end sub

sub leave()
    ' Someone in a hurry goes before the artwork has followed. It has to be right when they are back.
    showArt()
    m.active = false
    m.slideTimer.control = "stop"
    m.artTimer.control = "stop"
end sub

sub refresh()
    loadPage()
end sub

function goBack() as boolean
    if m.zone <> "rows" then return false
    m.rows.jumpToItem = 0
    showBillboard()
    return true
end function

sub takeFocus()
    if m.trouble.visible
        m.trouble.callFunc("takeFocus")
    else if m.zone = "rows"
        m.rows.setFocus(true)
    else
        m.buttons.setFocus(true)
    end if
end sub

' ---------- Loading ----------

sub loadPage()
    drop(m.request)
    m.request = ask("page", {page: m.top.args.page, since: m.revision}, "pageReady")
end sub

sub pageReady(event as object)
    if not answers(event, m.request) then return
    request = m.request
    m.request = invalid
    result = event.getData()
    if result.status = 304 then return
    if result.status <> 200
        ' What's on show beats an error message.
        if not m.ready then showTrouble("No signal", troubleText(result.status))
        return
    end if
    m.revision = result.revision
    if request.content.getChildCount() = 0
        showTrouble("Nothing here yet", "Titles appear here as soon as the catalog has some.")
        return
    end if
    m.trouble.visible = false
    m.featured = request.featured
    m.rows.callFunc("load", request.content)
    if m.index >= m.featured.getChildCount() then m.index = 0
    first = not m.ready
    m.ready = true
    makeDots()
    showSlide()
    if first
        hideSkeleton()
        glide(m.billboard, "opacity", 1, 0.35)
        glide(m.rows, "opacity", 1, 0.35)
        if m.featured.getChildCount() = 0 then showRows()
        if m.active
            takeFocus()
            m.slideTimer.control = "start"
        end if
        tell({go: "ready"})
    end if
end sub

sub showTrouble(title as string, text as string)
    m.trouble.view = {title: title, text: text, buttons: [{id: "retry", text: "Try again", icon: "replay"}]}
    hideSkeleton()
    m.trouble.visible = true
    if m.active then takeFocus()
    tell({go: "ready"})
end sub

sub tryAgain()
    m.trouble.visible = false
    m.top.setFocus(true)
    showSkeleton()
    loadPage()
end sub

' Most pages are there at once; the outline would only flash by.
sub showSkeleton()
    m.skeleton.control = "start"
    glide(m.skeleton, "opacity", 1, 0.2, "linear", 0.3)
end sub

sub hideSkeleton()
    m.skeleton.control = "stop"
    glide(m.skeleton, "opacity", 0, 0.2)
end sub

' ---------- Billboard ----------

function slideItem() as dynamic
    if m.featured = invalid then return invalid
    return m.featured.getChild(m.index)
end function

sub showSlide()
    item = slideItem()
    if item = invalid then return
    m.hero.title = item
    listButton = {id: "list", text: "My List", icon: "plus"}
    if item.saved then listButton.icon = "check"
    m.buttons.buttons = [{id: "play", text: item.playLabel, icon: "play"}, {id: "info", text: "More Info", icon: "info"}, listButton]
    for i = 0 to m.dots.getChildCount() - 1
        dot = m.dots.getChild(i)
        dot.width = 12
        dot.opacity = 0.4
        if i = m.index
            dot.width = 34
            dot.opacity = 1
        end if
    end for
    if m.zone = "billboard" then showSlideArt()
end sub

' With what comes next, so that it is there in time.
sub showSlideArt()
    item = slideItem()
    if item = invalid then return
    following = ""
    if m.featured.getChildCount() > 1
        neighbour = m.featured.getChild((m.index + 1) mod m.featured.getChildCount())
        following = artOf(neighbour)
        if neighbour.logoPath <> "" then ask("logo", {path: neighbour.logoPath})
    end if
    setScenery("full", artOf(item), following)
end sub

sub makeDots()
    count = m.featured.getChildCount()
    if count = m.dots.getChildCount() then return
    m.dots.removeChildren(m.dots.getChildren(-1, 0))
    if count < 2 then return
    for i = 1 to count
        dot = m.dots.createChild("Rectangle")
        dot.height = 4
        dot.width = 12
    end for
end sub

sub advance()
    turn(1)
    ' After five minutes without a key nobody is looking any more.
    m.turns++
    if m.turns >= 30 then m.slideTimer.control = "stop"
end sub

' The text steps aside, changes and comes back while the artwork dissolves.
sub turn(direction as integer)
    count = m.featured.getChildCount()
    if count < 2 then return
    m.index = (m.index + direction + count) mod count
    glide(m.slide, "opacity", 0, 0.14, "linear")
    restart(m.swap)
end sub

sub swapSlide()
    showSlide()
    glide(m.slide, "opacity", 1, 0.3)
end sub

sub buttonPressed()
    ' The one on show. While a slide gives way to the next, that isn't slideItem() any more.
    item = m.hero.title
    if item = invalid then return
    pressed = m.buttons.selected
    if pressed = "play"
        play(item)
    else if pressed = "info"
        tell({go: "open", screen: "DetailsScreen", args: {title: item}})
    else
        item.saved = not item.saved
        showSlide()
        ask("toggleList", {key: item.key})
        if item.saved then tell({go: "toast", text: "Added to My List"}) else tell({go: "toast", text: "Removed from My List"})
    end if
end sub

' ---------- Rows ----------

sub showRows()
    m.zone = "rows"
    m.slideTimer.control = "stop"
    m.top.navigation = false
    m.rows.setFocus(true)
    glide(m.billboard, "opacity", 0, 0.16, "linear")
    glide(m.billboard, "translation", [0, -170], 0.42)
    glide(m.panel, "opacity", 1, 0.3, "linear", 0.14)
    glide(m.rows, "translation", [0, 400], 0.42)
    cardFocused()
end sub

sub showBillboard()
    m.zone = "billboard"
    m.artTimer.control = "stop"
    m.top.navigation = true
    m.buttons.setFocus(true)
    showHint(false)
    glide(m.panel, "opacity", 0, 0.12, "linear")
    glide(m.billboard, "opacity", 1, 0.3, "linear", 0.12)
    glide(m.billboard, "translation", [0, 0], 0.42)
    glide(m.rows, "translation", [0, 846], 0.42)
    showSlideArt()
    m.slideTimer.control = "start"
end sub

sub cardFocused()
    card = m.rows.focused
    if m.zone <> "rows" or card = invalid then return
    m.panel.title = card
    showHint(card.style = "continue")
    ' Artwork follows once the viewer pauses; hurrying past shouldn't load every picture.
    if m.top.scenery.mode <> "corner" then setScenery("corner", m.top.scenery.path)
    restart(m.artTimer)
    glance(card)
end sub

' OK plays these right away, so another key has to lead to their page.
sub showHint(shown as boolean)
    if shown = m.hinted then return
    m.hinted = shown
    if shown then glide(m.hint, "opacity", 1, 0.3, "linear", 0.14) else glide(m.hint, "opacity", 0, 0.12, "linear")
end sub

sub showArt()
    card = m.rows.focused
    if card <> invalid and m.active and m.zone = "rows" then setScenery("corner", artOf(card))
end sub

sub cardSelected(event as object)
    card = m.rows.callFunc("cardAt", event.getData())
    if card = invalid then return
    if card.style = "continue"
        play(card)
    else
        tell({go: "open", screen: "DetailsScreen", args: {title: card}})
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press or not m.ready then return false
    if m.zone = "billboard"
        ' Any key keeps the slide a while longer.
        m.turns = 0
        restart(m.slideTimer)
        if key = "down"
            click("navsingle")
            showRows()
            return true
        else if key = "right" or key = "left"
            if m.featured.getChildCount() > 1 then click("navsingle")
            if key = "right" then turn(1) else turn(-1)
            return true
        else if key = "play"
            m.buttons.selected = "play"
            return true
        end if
        return false
    end if
    if key = "up"
        click("navsingle")
        showBillboard()
        return true
    else if key = "play"
        if m.rows.focused <> invalid then play(m.rows.focused)
        return true
    else if key = "options" and m.hinted
        tell({go: "open", screen: "DetailsScreen", args: {title: m.rows.focused}})
        return true
    else if key = "replay"
        place = m.rows.rowItemFocused
        if place.count() > 1 then m.rows.jumpToRowItem = [place[0], 0]
        return true
    end if
    return false
end function
