sub init()
    for each id in ["sheet", "ground", "title", "lists", "board", "hint", "gone"]
        m[id] = m.top.findNode(id)
    end for
    m.title.font = typeface("heading")
    m.hint.font = typeface("body")
    m.columns = []
    m.at = 0
    m.width = 0
    m.gone.observeFieldScoped("fire", "clear")
end sub

sub show()
    view = m.top.view
    m.title.text = capitals(view.title)
    m.hint.text = textOr(view.hint)
    m.board.visible = view.board <> invalid
    m.lists.visible = view.board = invalid
    if view.board <> invalid
        m.width = 1200
        m.board.view = view.board
    else if sameColumns(view.columns)
        for i = 0 to view.columns.count() - 1
            renew(m.columns[i].list, view.columns[i].items)
        end for
    else
        build(view.columns)
    end if
    m.ground.width = m.width
    if m.top.open then m.sheet.translation = [1920 - m.width, 0]
end sub

function sameColumns(columns as object) as boolean
    if columns.count() <> m.columns.count() then return false
    for i = 0 to columns.count() - 1
        if columns[i].id <> m.columns[i].id then return false
    end for
    return true
end function

sub build(columns as object)
    focused = m.lists.isInFocusChain()
    m.lists.removeChildren(m.lists.getChildren(-1, 0))
    m.columns = []
    m.at = 0
    x = 48
    for each column in columns
        heading = m.lists.createChild("Label")
        heading.font = typeface("strong")
        heading.color = "0xFFFFFFFF"
        heading.text = column.title
        heading.translation = [x, 156]
        list = m.lists.createChild("Menu")
        list.id = column.id
        list.translation = [x, 214]
        height = 72
        list.numRows = 9
        if column.tall = true
            height = 104
            list.numRows = 6
        end if
        list.itemSize = [column.width, height]
        list.callFunc("load", column.items)
        list.jumpToItem = chosenIn(column.items)
        list.observeFieldScoped("itemSelected", "choose")
        m.columns.push({id: column.id, list: list})
        x += column.width + 36
    end for
    m.width = x + 12
    ' A single narrow list still leaves room for the title.
    least = m.title.boundingRect().width + 96
    if m.width < least then m.width = least
    if focused then takeFocus()
end sub

' Takes over what changed. The list only starts anew when there are other lines in it.
sub renew(list as object, items as object)
    lines = list.content.getChildren(-1, 0)
    same = lines.count() = items.count()
    for i = 0 to lines.count() - 1
        if same and lines[i].key <> items[i].key then same = false
    end for
    if same
        for i = 0 to lines.count() - 1
            lines[i].setFields(items[i])
        end for
        return
    end if
    ' Where the viewer was in it, unless there was nowhere else to be.
    key = ""
    if list.focused <> invalid and lines.count() > 1 then key = list.focused.key
    list.callFunc("load", items)
    place = chosenIn(items)
    for i = 0 to items.count() - 1
        if items[i].key = key then place = i
    end for
    list.jumpToItem = place
end sub

function chosenIn(items as object) as integer
    for i = 0 to items.count() - 1
        if items[i].chosen = true then return i
    end for
    return 0
end function

sub takeFocus()
    if m.board.visible
        m.board.callFunc("takeFocus")
    else if m.columns.count() > 0
        m.columns[m.at].list.setFocus(true)
    end if
end sub

sub slide()
    m.gone.control = "stop"
    if m.top.open
        m.sheet.visible = true
        m.at = 0
        glide(m.sheet, "translation", [1920 - m.width, 0], 0.3)
    else
        glide(m.sheet, "translation", [1920, 0], 0.25)
        m.gone.control = "start"
    end if
end sub

' Out of sight, the lists give their memory back.
sub clear()
    m.sheet.visible = false
    m.lists.removeChildren(m.lists.getChildren(-1, 0))
    m.columns = []
end sub

sub choose(event as object)
    list = event.getRoSGNode()
    line = list.content.getChild(event.getData())
    if line <> invalid then m.top.picked = {column: list.id, key: line.key}
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press or m.board.visible then return false
    move = 0
    if key = "left" then move = -1
    if key = "right" then move = 1
    if move = 0 then return false
    if m.at + move >= 0 and m.at + move < m.columns.count()
        click("navsingle")
        m.at += move
        takeFocus()
    end if
    return true
end function
