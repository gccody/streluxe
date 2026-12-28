sub showTitle()
    item = m.top.itemContent
    if item = invalid then return
    m.top.findNode("caption").text = item.title
    m.top.findNode("art").uri = item.hdPosterUrl
end sub
