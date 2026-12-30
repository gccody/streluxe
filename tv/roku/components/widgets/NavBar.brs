sub init()
    m.top.focusable = true
    m.wordmark = m.top.findNode("wordmark")
    m.wordmark.font = typeface("heading")
    m.pill = m.top.findNode("pill")
    m.ring = m.top.findNode("ring")
    m.items = []
    x = 96 + m.wordmark.boundingRect().width + 44
    for each page in [{id: "home", text: "Home"}, {id: "tv", text: "TV Shows"}, {id: "movie", text: "Movies"}, {id: "list", text: "My List"}]
        label = m.top.createChild("Label")
        label.font = typeface("strong")
        label.text = page.text
        label.height = 60
        label.vertAlign = "center"
        label.translation = [x + 28, 40]
        width = label.boundingRect().width + 56
        m.items.push({id: page.id, label: label, x: x, width: width})
        x += width + 4
    end for
    search = m.top.createChild("Label")
    search.font = typeface("icons")
    search.text = icon("search")
    search.width = 60
    search.height = 60
    search.horizAlign = "center"
    search.vertAlign = "center"
    search.translation = [1682, 40]
    m.items.push({id: "search", label: search, x: 1682, width: 60})
    m.items.push({id: "profile"})
    m.index = 0
    m.focused = false
    m.top.observeFieldScoped("focusedChild", "focusMoved")
    paint()
end sub

sub focusMoved()
    focused = m.top.hasFocus()
    if focused = m.focused then return
    m.focused = focused
    if focused
        ' Always starts at the page on show.
        for i = 0 to m.items.count() - 1
            if m.items[i].id = m.top.active then m.index = i
        end for
        place = m.items[m.index]
        if place.label <> invalid
            m.pill.translation = [place.x, 40]
            m.pill.width = place.width
        end if
    end if
    paint()
end sub

sub paint()
    for i = 0 to m.items.count() - 1
        item = m.items[i]
        if item.label <> invalid
            color = "0xC8C8C8FF"
            if item.id = "search" then color = "0xE8E8E8FF"
            if item.id = m.top.active then color = "0xFFFFFFFF"
            if m.focused and i = m.index then color = "0x000000FF"
            item.label.color = color
        end if
    end for
    m.top.current = m.items[m.index].id
    onProfile = m.top.current = "profile"
    m.ring.visible = m.focused and onProfile
    if m.focused and not onProfile then m.pill.opacity = 1 else m.pill.opacity = 0
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "OK"
        click("select")
        m.top.selected = m.items[m.index].id
        return true
    end if
    move = 0
    if key = "left" then move = -1
    if key = "right" then move = 1
    if move = 0 then return false
    if m.index + move < 0 or m.index + move >= m.items.count() then return true
    m.index += move
    click("navsingle")
    item = m.items[m.index]
    if item.label <> invalid
        m.pill.width = item.width
        glide(m.pill, "translation", [item.x, 40], 0.16)
    end if
    paint()
    return true
end function
