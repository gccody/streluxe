' Type, movement and sound shared by the screens and widgets.

' The type in use, by name: a file in fonts/ and a size. These are few on purpose, because a
' Roku stops for every letter that is new in a size; see widgets/Glyphs.
function typeScale() as object
    return {
        display: ["poster", 118], title: ["poster", 84], heading: ["poster", 60], card: ["poster", 40]
        strong: ["bold", 32], body: ["text", 30], icons: ["icons", 38], signs: ["icons", 30]
    }
end function

' A font of the channel. A size of its own is for a letter that stands alone. All components
' share the node, so that a page full of cards doesn't load it for each of them.
function typeface(name as string, size = 0 as integer) as object
    if m.faces = invalid then m.faces = {}
    key = name + size.toStr()
    if m.faces[key] = invalid
        if not m.global.hasField(key)
            face = typeScale()[name]
            font = CreateObject("roSGNode", "Font")
            font.uri = "pkg:/fonts/" + face[0] + ".ttf"
            font.size = face[1]
            if size > 0 then font.size = size
            m.global.addField(key, "node", false)
            m.global.setField(key, font)
        end if
        m.faces[key] = m.global.getField(key)
    end if
    return m.faces[key]
end function

' A character of fonts/icons.ttf. The names are in the order tools/artwork.py draws them.
function icon(name as string) as string
    names = ["play", "info", "plus", "check", "close", "back", "search", "star", "recent", "next", "episodes", "replay", "user", "signOut", "globe", "options", "pause", "back10", "forward10", "subtitles", "tune", "first"]
    for i = 0 to names.count() - 1
        if names[i] = name then return chr(57345 + i)
    end for
    return ""
end function

' Sets a title or a name, in a system font where the channel's own lacks a letter.
sub letter(label as object, text as string, name as string, size = 0 as integer)
    font = typeface(name, size)
    if not fontCovers(text) then text = withoutMarks(text)
    if fontCovers(text)
        label.font = font
    else
        label.font = "font:MediumBoldSystemFont"
        if name = "body" then label.font = "font:MediumSystemFont"
        label.font.size = cint(font.size * 0.86)
    end if
    label.text = text
end sub

' Moves a field of a node inside this component to a new value, from wherever it is now.
' The node needs an id. Slower players skip the way and go straight to the end.
sub glide(node as object, field as string, target as object, seconds = 0.25 as float, curve = "outCubic" as string, delay = 0 as float)
    if m.motions = invalid then m.motions = {}
    key = node.id + "." + field
    motion = m.motions[key]
    if motion = invalid
        motion = m.top.createChild("Animation")
        motion.optional = true
        kind = "FloatFieldInterpolator"
        if type(target) = "roArray" then kind = "Vector2DFieldInterpolator"
        path = motion.createChild(kind)
        path.key = [0, 1]
        path.fieldToInterp = key
        m.motions[key] = motion
    end if
    motion.control = "stop"
    motion.delay = delay
    motion.duration = seconds
    motion.easeFunction = curve
    motion.getChild(0).keyValue = [node.getField(field), target]
    motion.control = "start"
end sub

' Puts a field at a value at once, even while it is on its way to another.
sub still(node as object, field as string, value as object)
    if m.motions <> invalid
        motion = m.motions[node.id + "." + field]
        if motion <> invalid then motion.control = "stop"
    end if
    node.setField(field, value)
end sub

' Starts a timer from the beginning, whether or not it was running.
sub restart(timer as object)
    timer.control = "stop"
    timer.control = "start"
end sub

' The sound a list makes by itself, for the parts that aren't lists: "navsingle" or "select".
' Only the main thread can make one, so it listens for this; see source/main.brs.
sub click(kind as string)
    m.global.stir = kind
end sub
