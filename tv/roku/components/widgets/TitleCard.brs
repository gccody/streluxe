sub init()
    m.card = m.top.findNode("card")
    m.plate = m.top.findNode("plate")
    m.art = m.top.findNode("art")
    m.style = ""
    m.strength = 0
    m.art.observeFieldScoped("loadStatus", "artLoaded")
end sub

' Prepares the card for a kind of row. Rows reuse cards, so this runs again when the kind changes.
sub reshape(style as string)
    m.style = style
    shape = cardShape(style)
    m.shape = shape
    width = shape.art[0]
    height = shape.art[1]
    m.card.translation = [shape.left, 8]
    m.card.scaleRotateCenter = [0, height / 2]
    for each part in [m.plate, m.art]
        part.width = width
        part.height = height
    end for
    m.art.loadWidth = width
    m.art.loadHeight = height
    if m.ring <> invalid then placeRing()
    m.wide = style = "wide" or style = "continue"
    if m.wide and m.name = invalid
        m.fade = m.card.createChild("Poster")
        m.fade.uri = "pkg:/images/fade.png"
        m.fade.width = width
        m.name = m.card.createChild("Label")
        m.name.color = "0xFFFFFFFF"
        ' High enough for two lines with room to spare: a TV leaves out a line that doesn't quite fit.
        m.name.translation = [18, height - 112]
        m.name.width = width - 36
        m.name.height = 96
        m.name.vertAlign = "bottom"
        m.name.wrap = true
        m.name.maxLines = 2
        m.name.lineSpacing = -6
    end if
    if m.name <> invalid
        m.fade.visible = m.wide
        m.name.visible = m.wide
    end if
    captioned = style = "continue" or style = "person"
    if captioned and m.caption = invalid
        m.caption = m.top.createChild("Label")
        m.caption.color = "0xD2D2D2FF"
        m.caption.maxLines = 2
        m.caption.lineSpacing = 0
    end if
    if m.caption <> invalid
        m.caption.visible = captioned
        m.caption.translation = [shape.left, height + 16]
        m.caption.width = width
        ' Names of people take two lines, first and last.
        m.caption.wrap = style = "person"
        m.caption.height = 40
        m.caption.vertAlign = "center"
        if style = "person"
            m.caption.height = 70
            m.caption.vertAlign = "top"
        end if
    end if
    if m.rank <> invalid then m.rank.visible = style = "ranked"
end sub

sub fill()
    item = m.top.itemContent
    if item = invalid then return
    if item.style <> m.style then reshape(item.style)
    path = item.posterPath
    if m.wide then path = item.backdropPath
    if path = "" and m.style <> "person" then path = item.posterPath + item.backdropPath
    if m.fallback <> invalid then m.fallback.visible = false
    m.art.uri = imageUrl(path, m.shape.size)
    ' An address that has failed before doesn't fail again.
    if path = "" or m.art.loadStatus = "failed" then showFallback()
    if m.wide then showName(item.title)
    if m.style = "ranked" then showRank(item.rank)
    if m.style = "continue"
        letter(m.caption, joined([item.code, item.note], "   ·   "), "body")
    else if m.style = "person"
        letter(m.caption, item.title, "body")
    end if
    showProgress(item.progress)
    highlight()
end sub

sub showName(name as string)
    letter(m.name, capitals(name), "card")
    ' A name of two lines reaches higher into the picture, and so does the shade behind it. The
    ' upper third of the shade is clear, so nothing shows above the card.
    m.fade.height = 130
    if len(name) > 17 then m.fade.height = 270
    m.fade.translation = [0, m.shape.art[1] - m.fade.height]
end sub

sub artLoaded()
    if m.art.loadStatus = "failed"
        showFallback()
    else if m.art.loadStatus = "ready" and m.fallback <> invalid
        m.fallback.visible = false
    end if
end sub

' What a card has to say when there is no picture. Wide ones always bear the name.
sub showFallback()
    if m.wide then return
    if m.fallback = invalid
        m.fallback = m.card.createChild("Label")
        m.fallback.color = "0xA3A3A3FF"
        m.fallback.horizAlign = "center"
        m.fallback.vertAlign = "center"
        m.fallback.wrap = true
        m.fallback.translation = [8, 0]
    end if
    m.fallback.width = m.shape.art[0] - 16
    m.fallback.height = m.shape.art[1]
    m.fallback.visible = true
    if m.style = "person"
        m.fallback.font = typeface("icons", 88)
        m.fallback.text = icon("user")
    else
        letter(m.fallback, m.top.itemContent.title, "body")
    end if
end sub

sub showRank(rank as integer)
    if m.rank = invalid
        m.rank = CreateObject("roSGNode", "Poster")
        ' Behind the poster.
        m.top.insertChild(m.rank, 0)
    end if
    m.rank.uri = "pkg:/images/rank-" + rank.toStr() + ".png"
    m.rank.width = 162
    m.rank.height = 293
    if rank = 1 then m.rank.width = 146
    ' It stands on the line where the posters without the focus end.
    m.rank.translation = [m.shape.left + 14 - m.rank.width, 38]
end sub

sub showProgress(progress as float)
    if progress <= 0
        if m.track <> invalid
            m.track.visible = false
            m.bar.visible = false
        end if
        return
    end if
    if m.track = invalid
        m.track = m.card.createChild("Rectangle")
        m.track.color = "0xFFFFFF55"
        m.bar = m.card.createChild("Rectangle")
        m.bar.color = "0xE50914FF"
        m.track.height = 6
        m.bar.height = 6
    end if
    place = [0, m.shape.art[1] - 6]
    m.track.translation = place
    m.bar.translation = place
    m.track.width = m.shape.art[0]
    m.bar.width = m.shape.art[0] * progress
    m.track.visible = true
    m.bar.visible = true
end sub

' A focused card fills its cell; the others stand back a little.
sub highlight()
    strength = 0
    if m.top.rowListHasFocus then strength = m.top.focusPercent * m.top.rowFocusPercent
    if strength = m.strength then return
    if strength > 0.5 and m.strength <= 0.5 then claimFocus(m.top.itemContent)
    m.strength = strength
    if m.ring = invalid
        m.ring = m.top.createChild("Poster")
        m.ring.uri = "pkg:/images/ring.9.png"
        if m.shape <> invalid then placeRing()
    end if
    m.ring.opacity = strength
    size = 0.94 + 0.06 * strength
    m.card.scale = [size, size]
end sub

sub placeRing()
    m.ring.translation = [m.shape.left - 8, 0]
    m.ring.width = m.shape.art[0] + 16
    m.ring.height = m.shape.art[1] + 16
end sub
