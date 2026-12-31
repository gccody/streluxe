sub init()
    m.top.focusable = true
    m.items = []
    m.index = 0
    m.focused = false
    m.top.observeFieldScoped("focusedChild", "focusMoved")
end sub

sub build()
    current = ""
    if m.items.count() > 0 then current = m.items[m.index].id
    m.top.removeChildren(m.top.getChildren(-1, 0))
    m.motions = {}
    m.items = []
    m.index = 0
    x = 0
    for each button in m.top.buttons
        item = makeButton(button)
        if m.top.room > 0 and x > 0 and x + item.width > m.top.room
            m.top.removeChild(item.group)
            exit for
        end if
        item.group.translation = [x, 0]
        if item.id = current then m.index = m.items.count()
        m.items.push(item)
        x += item.width + 20
    end for
    m.top.length = x - 20
    shift = 0
    for i = 0 to m.items.count() - 1
        if m.top.buttons[i].far = true and shift = 0 then shift = m.top.room - m.top.length
        m.items[i].group.translation = [m.items[i].group.translation[0] + shift, 0]
    end for
    if m.top.centered
        for each item in m.items
            item.group.translation = [item.group.translation[0] - m.top.length / 2, 0]
        end for
    end if
    paint()
end sub

function makeButton(button as object) as object
    group = m.top.createChild("Group")
    plate = group.createChild("Poster")
    plate.uri = "pkg:/images/panel.9.png"
    plate.height = 76
    x = 34
    picture = invalid
    if textOr(button.icon) <> ""
        picture = group.createChild("Label")
        picture.font = typeface("icons")
        picture.text = icon(button.icon)
        picture.height = 76
        picture.vertAlign = "center"
        picture.translation = [28, 0]
        x = 80
    end if
    figure = invalid
    if textOr(button.inside) <> ""
        ' A larger ring, with room for it.
        picture.font = typeface("icons", 60)
        picture.width = 92
        picture.horizAlign = "center"
        picture.translation = [0, -2]
        figure = group.createChild("Label")
        figure.font = typeface("strong", 20)
        figure.text = button.inside
        figure.width = 92
        figure.height = 76
        figure.horizAlign = "center"
        figure.vertAlign = "center"
        figure.translation = [0, 1]
    end if
    label = group.createChild("Label")
    letter(label, button.text, "strong")
    label.height = 76
    label.vertAlign = "center"
    label.translation = [x, 0]
    width = x + label.boundingRect().width + 34
    if button.text = "" then width = 92
    plate.width = width
    return {id: button.id, group: group, plate: plate, picture: picture, figure: figure, label: label, width: width}
end function

sub choose()
    for i = 0 to m.items.count() - 1
        if m.items[i].id = m.top.current then m.index = i
    end for
    paint()
end sub

sub focusMoved()
    focused = m.top.hasFocus()
    if focused = m.focused then return
    m.focused = focused
    paint()
end sub

sub paint()
    for i = 0 to m.items.count() - 1
        item = m.items[i]
        chosen = m.focused and i = m.index
        ink = "0xFFFFFFFF"
        fill = "0x6D6D6E99"
        if chosen
            ink = "0x000000FF"
            fill = "0xFFFFFFFF"
        end if
        item.plate.blendColor = fill
        item.label.color = ink
        if item.picture <> invalid then item.picture.color = ink
        if item.figure <> invalid then item.figure.color = ink
    end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press or m.items.count() = 0 then return false
    if key = "OK"
        click("select")
        m.top.selected = m.items[m.index].id
        return true
    end if
    move = 0
    if key = "left" then move = -1
    if key = "right" then move = 1
    if move = 0 or m.index + move < 0 or m.index + move >= m.items.count() then return false
    m.index += move
    m.top.moved = true
    click("navsingle")
    paint()
    return true
end function
