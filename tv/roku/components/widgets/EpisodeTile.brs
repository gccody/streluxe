sub init()
    for each id in ["tile", "plate", "number", "mark", "note", "track", "bar", "ring"]
        m[id] = m.top.findNode(id)
    end for
    m.number.font = typeface("title")
    m.mark.font = typeface("icons")
    m.note.font = typeface("body")
    m.strength = -1
end sub

sub fill()
    item = m.top.itemContent
    if item = invalid then return
    m.number.text = item.episode.toStr()
    ' The check mark says enough.
    note = item.note
    if item.state = "watched" then note = ""
    m.note.text = note
    ' On its own, the number stands in the middle.
    m.number.translation = [20, 8]
    if note = "" then m.number.translation = [20, 32]
    m.track.visible = item.progress > 0
    m.bar.visible = item.progress > 0
    m.bar.width = 184 * item.progress
    m.mark.text = ""
    plate = "0x2A2A2AFF"
    ink = "0xFFFFFFFF"
    soft = "0xB4B4B4FF"
    if item.state = "watched"
        m.mark.text = icon("check")
        ink = "0xA8A8A8FF"
        soft = "0x8C8C8CFF"
        plate = "0x1C1C1CFF"
    else if item.state = "playing"
        plate = "0x5A5A5AFF"
        soft = "0xFFFFFFFF"
    else if item.state = "upcoming"
        ink = "0x6E6E6EFF"
        soft = "0x8C8C8CFF"
        plate = "0x141414FF"
    end if
    m.plate.blendColor = plate
    m.number.color = ink
    m.note.color = soft
    highlight()
end sub

sub highlight()
    strength = 0
    if m.top.gridHasFocus then strength = m.top.focusPercent
    if strength = m.strength then return
    if strength > 0.5 and m.strength <= 0.5 then claimFocus(m.top.itemContent)
    m.strength = strength
    m.ring.opacity = strength
    size = 0.94 + 0.06 * strength
    m.tile.scale = [size, size]
end sub
