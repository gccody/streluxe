sub init()
    for each id in ["stage", "lower", "upper", "full", "corner", "glow", "glowLower", "glowUpper", "dusk", "settled"]
        m[id] = m.top.findNode(id)
    end for
    m.mode = ""
    m.path = ""
    ' The picture on show, and how wide it was loaded.
    m.shown = ""
    m.width = 0
    m.onTop = false
    m.fading = false
    for each layer in [m.lower, m.upper]
        layer.observeFieldScoped("loadStatus", "artLoaded")
    end for
    m.settled.observeFieldScoped("fire", "faded")
end sub

sub restage()
    view = m.top.view
    mode = textOr(view.mode, "glow")
    path = textOr(view.path)
    if mode <> m.mode then changeMode(mode)
    m.path = path
    m.next = textOr(view.next)
    loadNext()
end sub

' How wide a picture each mode needs. Without the artwork itself on show, a small one will do.
function widthFor(mode as string) as integer
    if mode = "full" then return 1920
    if mode = "corner" then return 1280
    return 500
end function

sub changeMode(mode as string)
    m.mode = mode
    if mode = "glow"
        glide(m.stage, "opacity", 0, 0.4)
        glide(m.glow, "opacity", 0.32, 0.4)
        glide(m.dusk, "opacity", 1, 0.4)
        return
    end if
    corner = mode = "corner"
    size = [1, 1]
    shade = 0
    glow = 0.10
    if corner
        size = [0.72, 0.72]
        shade = 1
        glow = 0.12
    end if
    if m.stage.opacity = 0
        m.stage.scale = size
        m.corner.opacity = shade
        m.full.opacity = 1 - shade
    end if
    ' The corner shade hides the edges of the smaller picture: it has to be there before
    ' they come into view, and to stay until they are gone.
    if corner
        glide(m.corner, "opacity", 1, 0.15, "linear")
        glide(m.full, "opacity", 0, 0.45)
        glide(m.stage, "scale", size, 0.45, "inOutCubic", 0.07)
    else
        glide(m.corner, "opacity", 0, 0.5, "inCubic")
        glide(m.full, "opacity", 1, 0.45)
        glide(m.stage, "scale", size, 0.5, "inOutCubic")
    end if
    glide(m.stage, "opacity", 1, 0.4)
    glide(m.glow, "opacity", glow, 0.4)
    glide(m.dusk, "opacity", 0, 0.4)
end sub

' Loads the wanted artwork into the layer that isn't showing. That can be the same picture in a
' larger size, for a title that was only seen in a list so far.
sub loadNext()
    width = widthFor(m.mode)
    if m.fading then return
    if m.path = m.shown and (m.path = "" or width <= m.width)
        if m.next <> "" then load(m.next, width)
        return
    end if
    if m.path = ""
        m.shown = ""
        m.width = 0
        glide(m.lower, "opacity", 0, 0.4)
        glide(m.upper, "opacity", 0, 0.4)
        glide(m.glowLower, "opacity", 0, 0.4)
        glide(m.glowUpper, "opacity", 0, 0.4)
        m.onTop = false
        startFade()
        return
    end if
    m.loading = {path: m.path, width: width}
    ' It may be there already, and then there is no new "ready" to wait for.
    if load(m.path, width) then dissolve()
end sub

' Loads a picture into the layer that isn't showing. True when it was there before.
function load(path as string, width as integer) as boolean
    layer = m.upper
    glow = m.glowUpper
    if m.onTop
        layer = m.lower
        glow = m.glowLower
    end if
    address = imageUrl(path, "w" + width.toStr() + "_and_h" + ((width * 9 + 15) \ 16).toStr() + "_multi_faces")
    if layer.uri = address and layer.loadStatus = "ready" then return true
    if layer.loadStatus = "failed" then layer.uri = ""
    glow.uri = imageUrl(path, "w500_and_h282_multi_faces_filter(blur)")
    layer.uri = address
    return false
end function

sub artLoaded(event as object)
    layer = m.upper
    if m.onTop then layer = m.lower
    if event.getData() = "ready" and layer.isSameNode(event.getRoSGNode()) and m.path <> "" and m.loading.path = m.path then dissolve()
end sub

' The upper layer fades in over the lower one or away from it, so the picture never goes dark between two.
sub dissolve()
    if m.shown = m.path and m.width >= m.loading.width then return
    first = m.shown = ""
    m.shown = m.path
    m.width = m.loading.width
    m.onTop = not m.onTop
    if m.onTop
        glide(m.upper, "opacity", 1, 0.45, "inOutQuad")
        glide(m.glowUpper, "opacity", 1, 0.45, "inOutQuad")
        if first then m.lower.opacity = 0
    else
        m.lower.opacity = 1
        m.glowLower.opacity = 1
        glide(m.upper, "opacity", 0, 0.45, "inOutQuad")
        glide(m.glowUpper, "opacity", 0, 0.45, "inOutQuad")
    end if
    startFade()
end sub

sub startFade()
    m.fading = true
    m.settled.control = "start"
end sub

sub faded()
    m.fading = false
    if m.onTop
        m.lower.opacity = 0
        m.glowLower.opacity = 0
    end if
    loadNext()
end sub
