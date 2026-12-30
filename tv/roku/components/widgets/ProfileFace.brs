sub draw()
    profile = m.top.profile
    if profile = invalid then return
    gel = m.top.findNode("gel")
    initial = m.top.findNode("initial")
    gel.uri = "pkg:/images/gel-" + profile.gel + ".png"
    for each part in [gel, initial]
        part.width = m.top.size
        part.height = m.top.size
    end for
    letter(initial, capitals(left(profile.name.trim(), 1)), "title", cint(m.top.size * 0.58))
end sub
