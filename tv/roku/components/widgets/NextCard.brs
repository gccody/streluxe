sub init()
    for each id in ["heading", "countdown", "name", "row"]
        m[id] = m.top.findNode(id)
    end for
    m.heading.font = typeface("body")
    m.countdown.font = typeface("strong")
    m.name.font = typeface("strong")
    m.row.buttons = [{id: "next", text: "Play now", icon: "play"}, {id: "dismiss", text: "Watch credits"}]
end sub

sub show()
    m.name.text = episodeText(m.top.next.season, m.top.next.episode)
    m.row.current = "next"
end sub

sub countDown()
    m.countdown.text = ""
    if m.top.seconds > 0 then m.countdown.text = "Starts in " + m.top.seconds.toStr()
end sub

sub takeFocus()
    m.row.setFocus(true)
end sub

' Beyond the last button these would move through the video.
function onKeyEvent(key as string, press as boolean) as boolean
    return press and (key = "left" or key = "right")
end function
