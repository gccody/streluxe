sub init()
    m.sheets = m.top.findNode("sheets")
    m.next = m.top.findNode("next")
    m.next.observeFieldScoped("fire", "draw")
    large = "ETAOINSRHLDCUMFPGWYBVKXJQZ"
    others = "0123456789:'&-.,!?"
    text = lcase(large) + large + others + "()" + chr(183) + chr(8217) + chr(8220) + chr(8221) + chr(8230)
    signs = ""
    for i = 57345 to 57366
        signs += chr(i)
    end for
    ' In the order they are likely to be needed. Roku's own font is the one of its keyboard.
    m.work = [
        ["body", text], ["strong", text], ["title", large], ["card", large + others], ["heading", large]
        ["icons", signs], ["signs", icon("star") + icon("options")]
        ["title", others], ["font:MediumSystemFont", lcase(large) + "0123456789"]
        ["heading", others], ["display", large + others]
    ]
    m.sheet = invalid
    m.next.control = "start"
end sub

' The next few letters of a font: a new start costs as much as five of them. What is there
' stays, because the next ones may be due before the screen has shown these.
sub draw()
    if m.work.count() = 0
        m.top.removeChild(m.sheets)
        return
    end if
    count = 16
    pause = 0.02
    if m.top.pace = "wait"
        count = 5
        pause = 0.06
    end if
    if m.sheet = invalid
        m.sheet = m.sheets.createChild("Label")
        m.sheet.width = 1920
        m.sheet.wrap = true
        m.sheet.color = "0x00000001"
        face = m.work[0][0]
        if left(face, 5) = "font:" then m.sheet.font = face else m.sheet.font = typeface(face)
    end if
    m.sheet.text += left(m.work[0][1], count) + " "
    m.work[0][1] = mid(m.work[0][1], count + 1)
    if m.work[0][1] = ""
        m.work.shift()
        m.sheet = invalid
    end if
    m.next.duration = pause
    m.next.control = "start"
end sub

sub changePace()
    m.next.control = "stop"
    m.global.unobserveFieldScoped("stir")
    if m.top.pace <> "wait" then return
    m.global.observeFieldScoped("stir", "hold")
    hold()
end sub

sub hold()
    if m.work.count() = 0 then return
    m.next.duration = 0.7
    restart(m.next)
end sub
