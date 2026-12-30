sub init()
    m.top.itemComponentName = "TitleCard"
    m.top.numRows = 3
    m.top.itemSize = [1920, 404]
    m.top.itemSpacing = [0, 26]
    m.top.rowItemSpacing = [[8, 0]]
    m.top.focusXOffset = [88]
    m.top.showRowLabel = [true]
    m.top.rowLabelOffset = [[96, 10]]
    m.top.rowLabelFont = typeface("strong")
    m.top.rowLabelColor = "0xFFFFFFFF"
    m.top.drawFocusFeedback = false
    m.top.rowFocusAnimationStyle = "floatingFocus"
    m.top.vertFocusAnimationStyle = "fixedFocus"
    m.top.observeFieldScoped("rowItemFocused", "arrived")
end sub

' Shows new rows. The focus stays with the card it is on, even when that moves.
sub load(content as object)
    card = m.top.focused
    place = m.top.rowItemFocused
    if place = invalid or place.count() < 2 then place = [0, 0]
    row = ""
    key = ""
    if card <> invalid
        row = card.getParent().rowId
        ' At the start of a row it stays there, unless someone is looking at that very card.
        if place[1] > 0 or m.top.hasFocus() then key = card.key
    end if
    if sameRows(content) then renew(content) else fill(content)
    if card <> invalid
        place = placeOf(row, key, place)
        m.top.jumpToRowItem = place
    end if
    m.top.focused = cardAt(place)
end sub

' While the rows are the same ones as before, only those with something new in them are replaced,
' and the others may come in empty. A list that gets all new content loads every card again, and
' it shows.
sub renew(content as object)
    rows = content.getChildren(-1, 0)
    for i = 0 to rows.count() - 1
        if m.top.content.getChild(i).mark <> rows[i].mark then m.top.content.replaceChild(rows[i], i)
    end for
end sub

sub fill(content as object)
    ' The sizes go in first, or the list lays everything out twice.
    sizes = []
    heights = []
    for each row in content.getChildren(-1, 0)
        cell = cardShape(row.style).cell
        sizes.push(cell)
        heights.push(cell[1] + 58)
    end for
    m.top.rowItemSize = sizes
    m.top.rowHeights = heights
    m.top.content = content
    listen(content)
end sub

function sameRows(content as object) as boolean
    if m.top.content = invalid or m.top.content.getChildCount() <> content.getChildCount() then return false
    for i = 0 to content.getChildCount() - 1
        if m.top.content.getChild(i).rowId <> content.getChild(i).rowId then return false
    end for
    return true
end function

sub arrived()
    m.top.focused = cardAt(m.top.rowItemFocused)
end sub

' The card at a place as the list tells it: [row, column].
function cardAt(place as dynamic) as dynamic
    if m.top.content = invalid or place = invalid or place.count() < 2 then return invalid
    row = m.top.content.getChild(place[0])
    if row = invalid then return invalid
    return row.getChild(place[1])
end function

' Where a card is by its row and key, or the nearest thing left of it after the rows changed.
function placeOf(rowId as string, key as string, before as object) as object
    rows = m.top.content.getChildren(-1, 0)
    for r = 0 to rows.count() - 1
        if rows[r].rowId = rowId
            cards = rows[r].getChildren(-1, 0)
            for c = 0 to cards.count() - 1
                if cards[c].key = key then return [r, c]
            end for
            column = before[1]
            if column >= cards.count() then column = cards.count() - 1
            return [r, column]
        end if
    end for
    row = before[0]
    if row >= rows.count() then row = rows.count() - 1
    return [row, 0]
end function
