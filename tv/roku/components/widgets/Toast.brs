sub init()
    m.body = m.top.findNode("body")
    m.plate = m.top.findNode("plate")
    m.text = m.top.findNode("text")
    m.timer = m.top.findNode("timer")
    m.timer.observeFieldScoped("fire", "leave")
end sub

sub show()
    if m.top.message = "" then return
    letter(m.text, m.top.message, "strong")
    width = m.text.boundingRect().width + 72
    m.plate.width = width
    m.plate.translation = [(1920 - width) / 2, 940]
    m.text.translation = [(1920 - width) / 2 + 36, 940]
    glide(m.body, "opacity", 1, 0.2)
    glide(m.body, "translation", [0, 0], 0.25)
    restart(m.timer)
end sub

sub leave()
    glide(m.body, "opacity", 0, 0.3)
    glide(m.body, "translation", [0, 24], 0.3)
end sub
