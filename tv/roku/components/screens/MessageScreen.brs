sub init()
    m.notice = m.top.findNode("notice")
    m.spinner = m.top.findNode("spinner")
    m.site = m.top.findNode("site")
    m.site.font = typeface("body")
    m.top.findNode("wordmark").font = typeface("heading")
    m.notice.observeFieldScoped("selected", "chosen")
    setScenery("glow", "")
end sub

sub enter()
    m.notice.view = m.top.args
    m.site.text = m.top.args.site
    m.notice.callFunc("takeFocus")
end sub

sub chosen()
    if m.notice.selected = "forget"
        tell({go: "signedOut"})
        return
    end if
    m.notice.visible = false
    m.spinner.turning = true
    tell({go: "retry"})
end sub
