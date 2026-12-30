' Which item of a list has the focus. A list tells only once the focus has come to rest, a third
' of a second after the key, and text that waits for that feels slow. So the items speak up
' themselves, as soon as most of the focus is with them.

' For an item: tells its list, by way of the content they share. A list may move the focus to an
' item before that has any.
sub claimFocus(item as dynamic)
    if item = invalid then return
    m.global.stir = ""
    list = item.getParent()
    if list <> invalid and list.subtype() = "RowNode" then list = list.getParent()
    if list <> invalid then list.nearest = item
end sub

' For a list: lets its field "focused" follow what the items of new content say.
sub listen(content as object)
    content.observeFieldScoped("nearest", "approached")
end sub

sub approached(event as object)
    m.top.focused = event.getData()
end sub
