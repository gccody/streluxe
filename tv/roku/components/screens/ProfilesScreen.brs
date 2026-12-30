sub init()
    m.people = m.top.findNode("people")
    title = m.top.findNode("title")
    title.font = typeface("title")
    title.text = "WHO'S WATCHING?"
    m.tiles = []
    m.index = 0
    setScenery("glow", "")
end sub

sub enter()
    if m.tiles.count() = 0 then build()
    m.top.setFocus(true)
    paint(false)
end sub

sub build()
    profiles = m.top.args.profiles
    pitch = 296
    x = (1920 - pitch * profiles.count()) / 2
    for each profile in profiles
        tile = m.people.createChild("Group")
        tile.id = "tile" + m.tiles.count().toStr()
        tile.translation = [x + 20, 0]
        tile.scaleRotateCenter = [128, 128]
        face = tile.createChild("ProfileFace")
        face.profile = profile
        face.translation = [8, 8]
        ring = tile.createChild("Poster")
        ring.uri = "pkg:/images/ring.9.png"
        ring.width = 256
        ring.height = 256
        ring.visible = false
        name = tile.createChild("Label")
        name.width = 280
        name.translation = [-12, 276]
        name.horizAlign = "center"
        name.wrap = true
        name.maxLines = 2
        name.lineSpacing = 0
        letter(name, profile.name, "strong")
        if profile.id = m.top.args.last then m.index = m.tiles.count()
        m.tiles.push({group: tile, ring: ring, name: name})
        x += pitch
    end for
end sub

sub paint(moving = true as boolean)
    for i = 0 to m.tiles.count() - 1
        tile = m.tiles[i]
        size = [0.9, 0.9]
        color = "0xA3A3A3FF"
        if i = m.index
            size = [1, 1]
            color = "0xFFFFFFFF"
        end if
        tile.ring.visible = i = m.index
        tile.name.color = color
        if moving then glide(tile.group, "scale", size, 0.18) else tile.group.scale = size
    end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "OK"
        click("select")
        tell({go: "profile", profile: m.top.args.profiles[m.index]})
        return true
    end if
    move = 0
    if key = "left" then move = -1
    if key = "right" then move = 1
    if move = 0 then return false
    if m.index + move >= 0 and m.index + move < m.tiles.count()
        m.index += move
        click("navsingle")
        paint()
    end if
    return true
end function
