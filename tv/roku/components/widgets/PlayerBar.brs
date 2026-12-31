sub init()
    for each id in ["title", "text", "gone", "left", "track", "whole", "done", "knob", "tip", "plate", "target", "row"]
        m[id] = m.top.findNode(id)
    end for
    m.text.font = typeface("body")
    m.gone.font = typeface("body")
    m.left.font = typeface("body")
    m.target.font = typeface("strong")
    m.focused = invalid
    m.track.observeFieldScoped("focusedChild", "trackFocused")
    trackFocused()
end sub

sub showHeading()
    letter(m.title, capitals(m.top.heading.title), "heading")
    letter(m.text, m.top.heading.text, "body")
end sub

sub takeFocus(part as string)
    if part = "track" then m.track.setFocus(true) else m.row.setFocus(true)
end sub

' Thicker while the arrows move through the video.
sub trackFocused()
    focused = m.track.hasFocus()
    if m.focused <> invalid and m.focused = focused then return
    m.focused = focused
    thick = 8
    knob = 24
    if focused
        thick = 14
        knob = 38
    end if
    for each bar in [m.whole, m.done]
        bar.height = thick
        bar.translation = [0, -thick / 2]
    end for
    m.knob.width = knob
    m.knob.height = knob
    showTime()
end sub

sub showTime()
    duration = m.top.duration
    position = m.top.position
    aiming = m.top.aim >= 0
    if aiming then position = m.top.aim
    if duration > 0 and position > duration then position = duration
    share = 0
    m.left.text = ""
    if duration > 0
        share = position / duration
        m.left.text = "-" + clockText(duration - position)
    end if
    m.gone.text = clockText(position)
    at = 1416 * share
    m.done.visible = at >= 1
    m.done.width = at
    m.knob.translation = [at - m.knob.width / 2, -m.knob.height / 2]
    m.tip.visible = aiming
    if not aiming then return
    m.target.text = joined([m.top.pace, clockText(position)], "   ")
    m.target.width = 0
    width = m.target.boundingRect().width + 48
    m.target.width = width
    m.plate.width = width
    x = 246 + at - width / 2
    if x < 96 then x = 96
    if x + width > 1824 then x = 1824 - width
    m.tip.translation = [x, 792]
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if m.track.hasFocus()
        if key <> "down" then return false
        click("navsingle")
        m.row.setFocus(true)
        return true
    end if
    if key = "up"
        click("navsingle")
        m.top.moved = true
        m.track.setFocus(true)
        return true
    end if
    ' Past the last button these would move through the video.
    return key = "left" or key = "right"
end function
