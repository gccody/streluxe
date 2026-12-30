sub init()
    for each id in ["lettering", "logo", "meta", "rank", "star", "score", "facts", "overview", "patience"]
        m[id] = m.top.findNode(id)
    end for
    m.logos = {}
    m.key = ""
    m.patience.observeFieldScoped("fire", "showLettering")
    for each label in [m.rank, m.score, m.facts, m.overview]
        label.font = typeface("body")
    end for
    m.star.font = typeface("signs")
    m.star.text = icon("star")
    arrange()
end sub

sub arrange()
    m.meta.visible = not m.top.bare
    m.overview.visible = not m.top.bare
    m.overview.maxLines = m.top.lines
    if m.top.compact
        m.lettering.maxLines = 2
        m.lettering.height = 130
        m.lettering.translation = [0, -130]
    end if
end sub

sub show()
    item = m.top.title
    if item = invalid then return
    drop(m.request)
    m.request = invalid
    m.patience.control = "stop"
    if item.key <> m.key
        m.key = item.key
        m.lettering.text = ""
        still(m.logo, "opacity", 0)
        if not m.top.compact then still(m.lettering, "opacity", 0)
    end if
    m.path = item.logoPath
    known = m.logos[m.path]
    if m.top.compact or (m.path = "" and not m.top.expectLogo)
        showLettering()
    else if known <> invalid
        if known.uri = "" then showLettering() else showLogo(known)
    else
        ' Neither for now, until it's clear which: the lettering would only flash by.
        if m.path <> "" then m.request = ask("logo", {path: m.path}, "logoReady")
        if m.lettering.text = "" and m.logo.opacity = 0 then m.patience.control = "start"
    end if
    showFacts(item)
    overview = paragraph(item.overview)
    letter(m.overview, overview, "body")
    height = 0
    if overview <> "" then height = m.overview.boundingRect().height
    m.top.depth = 80 + height
end sub

' Only what there is to say takes part: an empty label would still keep its place in the line.
sub showFacts(item as object)
    parts = []
    gaps = []
    if item.rank > 0 and not m.top.compact
        m.rank.text = "No. " + item.rank.toStr() + " this week"
        parts.push(m.rank)
        gaps.push(18)
    end if
    if item.score <> ""
        m.score.text = item.score
        parts.append([m.star, m.score])
        gaps.append([8, 18])
    end if
    m.facts.text = item.facts
    parts.push(m.facts)
    m.meta.removeChildrenIndex(m.meta.getChildCount(), 0)
    m.meta.itemSpacings = gaps
    m.meta.appendChildren(parts)
end sub

sub logoReady(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    logo = event.getData()
    if logo.status <> 200 or logo.uri = "" then logo = {uri: ""}
    m.logos[m.path] = logo
    if logo.uri = "" then showLettering() else showLogo(logo)
end sub

sub showLettering()
    title = capitals(m.top.title.title)
    face = "title"
    if m.top.compact
        if len(title) > 20 then face = "heading"
    else if len(title) <= 14
        face = "display"
    else if len(title) > 50
        face = "heading"
    end if
    letter(m.lettering, title, face)
    if not m.top.compact then replace(m.logo, m.lettering)
end sub

' As large as fits a box of equal area for every logo, so that wide ones don't look small.
sub showLogo(logo as object)
    m.patience.control = "stop"
    width = 640
    height = width * logo.height / logo.width
    if height > 210
        height = 210
        width = height * logo.width / logo.height
    end if
    m.logo.width = width
    m.logo.height = height
    m.logo.translation = [0, -height]
    m.logo.uri = logo.uri
    replace(m.lettering, m.logo)
end sub

sub replace(leaving as object, arriving as object)
    glide(leaving, "opacity", 0, 0.2, "linear")
    glide(arriving, "opacity", 1, 0.25, "linear")
end sub
