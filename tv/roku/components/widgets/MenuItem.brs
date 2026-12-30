sub init()
    for each id in ["seat", "plate", "picture", "name", "note"]
        m[id] = m.top.findNode(id)
    end for
    m.picture.font = typeface("icons")
    m.strength = 0
end sub

sub fill()
    item = m.top.itemContent
    width = m.top.width
    height = m.top.height
    if item = invalid or width = 0 then return
    follow(item)
    for each part in [m.seat, m.plate]
        part.width = width
        part.height = height
    end for
    for each part in [m.picture, m.name, m.note]
        part.height = height
    end for
    x = 28
    m.picture.text = icon(item.icon)
    if item.icon <> "" then x = 80
    ' Without a width of its own it is as wide as its text.
    m.note.width = 0
    letter(m.note, item.note, "body")
    note = m.note.boundingRect().width
    if item.note = "" then note = 0
    m.note.width = note + 4
    m.note.translation = [width - note - 32, 0]
    m.name.translation = [x, 0]
    m.name.width = width - x - note - 56
    letter(m.name, item.title, "strong")
    highlight()
end sub

' A line can change while it is on show, such as a setting that was switched.
sub follow(item as object)
    if m.item <> invalid
        if m.item.isSameNode(item) then return
        m.item.unobserveFieldScoped("note")
        m.item.unobserveFieldScoped("chosen")
    end if
    m.item = item
    item.observeFieldScoped("note", "fill")
    item.observeFieldScoped("chosen", "highlight")
end sub

sub highlight()
    item = m.top.itemContent
    if item = invalid then return
    strength = 0
    if m.top.listHasFocus then strength = m.top.focusPercent
    if strength > 0.5 and m.strength <= 0.5 then claimFocus(item)
    m.strength = strength
    m.plate.opacity = strength
    m.seat.visible = item.chosen
    ink = "0xC8C8C8FF"
    soft = "0x9A9A9AFF"
    if item.chosen then ink = "0xFFFFFFFF"
    if strength > 0.5
        ink = "0x000000FF"
        soft = "0x505050FF"
    end if
    m.name.color = ink
    m.picture.color = ink
    m.note.color = soft
end sub
