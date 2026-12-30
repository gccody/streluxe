sub init()
    m.top.itemComponentName = "GridCard"
    m.top.itemSize = cardShape("poster").cell
    m.top.itemSpacing = [15, 14]
    m.top.numRows = 3
    m.top.drawFocusFeedback = false
    m.top.vertFocusAnimationStyle = "fixedFocus"
    m.top.observeFieldScoped("itemFocused", "arrived")
end sub

' Shows new cards, or none, with the focus at a place or as near to it as there are cards.
sub load(content as dynamic, place as integer)
    m.top.content = content
    if content <> invalid and content.getChildCount() > 0
        listen(content)
        if place >= content.getChildCount() then place = content.getChildCount() - 1
        if place < 0 then place = 0
        m.top.jumpToItem = place
    end if
    m.top.focused = cardAt(place)
end sub

sub arrived()
    m.top.focused = cardAt(m.top.itemFocused)
end sub

function cardAt(place as integer) as dynamic
    if m.top.content = invalid then return invalid
    return m.top.content.getChild(place)
end function

' Where the card with the focus is among new ones, or the place it had when it's gone.
function placeIn(content as object) as integer
    if m.top.focused <> invalid
        cards = content.getChildren(-1, 0)
        for i = 0 to cards.count() - 1
            if cards[i].key = m.top.focused.key then return i
        end for
    end if
    return m.top.itemFocused
end function
