sub turn()
    m.top.findNode("arc").visible = m.top.turning
    if m.top.turning then m.top.findNode("turner").control = "start" else m.top.findNode("turner").control = "stop"
end sub
