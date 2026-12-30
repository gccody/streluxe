sub init()
    m.title = m.top.findNode("title")
    m.text = m.top.findNode("text")
    m.row = m.top.findNode("row")
end sub

sub show()
    letter(m.title, capitals(m.top.view.title), "title")
    letter(m.text, m.top.view.text, "body")
    m.row.buttons = m.top.view.buttons
    m.row.translation = [0, 156 + m.text.boundingRect().height]
end sub

sub takeFocus()
    m.row.setFocus(true)
end sub
