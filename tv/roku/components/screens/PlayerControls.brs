' The keys, the bar at the bottom and moving through the video. Part of PlayerScreen.

sub prepareControls()
    ' Whether the bar shows, and whether the title does instead after a while in pause.
    m.awake = false
    m.resting = false
    ' Set while the video pauses for a moment only.
    m.holding = false
    ' Set while a paused video looks for another place: it has to stay paused there.
    m.frozen = false
    ' Where the viewer is about to go, or -1; how far each step takes them; how fast it winds.
    m.aim = -1
    m.stride = 0
    m.steps = 0
    m.wind = 0
    ' Otherwise it goes to the start of a segment, which can be ten seconds off.
    if m.video.hasField("seekMode") then m.video.seekMode = "accurate"
    m.bar.observeFieldScoped("selected", "barPressed")
    m.bar.observeFieldScoped("moved", "stirred")
    m.skip.observeFieldScoped("moved", "stirred")
    m.idle.observeFieldScoped("fire", "idled")
    m.stepper.observeFieldScoped("fire", "stepAgain")
    m.winder.observeFieldScoped("fire", "windOn")
    m.landing.observeFieldScoped("fire", "land")
end sub

' ---------- The bar ----------

sub showButtons()
    face = "pause"
    if m.video.state = "paused" then face = "play"
    buttons = [{id: "toggle", text: "", icon: face}, {id: "back", text: "", icon: "back10", inside: "10"}, {id: "forward", text: "", icon: "forward10", inside: "10"}, {id: "over", text: "", icon: "first"}]
    choices = []
    if m.following <> invalid then choices.push({id: "next", text: "Next", icon: "next"})
    if m.seasons.count() > 0 then choices.push({id: "episodes", text: "Episodes", icon: "episodes"})
    if hasLanguages() then choices.push({id: "languages", text: "Audio & subtitles", icon: "subtitles"})
    choices.push({id: "options", text: optionsTitle(), icon: "tune"})
    choices[0].far = true
    buttons.append(choices)
    ' Most of the time nothing changed, and drawing them again takes a moment.
    mark = formatJson(buttons)
    if mark = m.buttonMark then return
    m.buttonMark = mark
    m.bar.buttons = buttons
end sub

sub barPressed()
    stirred()
    pressed = m.bar.selected
    if pressed = "toggle"
        toggle()
    else if pressed = "back"
        stepBy(-10)
    else if pressed = "forward"
        stepBy(10)
    else if pressed = "over"
        seekTo(0)
    else if pressed = "next"
        playNext()
    else
        openPanel(pressed)
    end if
end sub

' Brings the bar up; it leaves again when nothing happens for a while.
sub wake(part as string)
    restart(m.idle)
    if not m.started or m.panel.open then return
    if m.resting
        m.resting = false
        glide(m.rest, "opacity", 0, 0.2)
    end if
    if m.awake then return
    m.awake = true
    m.bar.visible = true
    glide(m.bar, "opacity", 1, 0.2)
    placeOffers(true)
    placeCaptions()
    m.bar.callFunc("takeFocus", part)
end sub

sub doze()
    m.idle.control = "stop"
    if not m.awake then return
    m.awake = false
    glide(m.bar, "opacity", 0, 0.25)
    placeOffers(true)
    placeCaptions()
    settleFocus()
end sub

' The focus goes to whatever is there for it.
sub settleFocus()
    if m.panel.open or m.notice.visible then return
    if m.awake
        m.bar.callFunc("takeFocus", "row")
    else if not m.started or not focusOffer()
        m.keys.setFocus(true)
    end if
end sub

sub stirred()
    m.unattended = 0
    if m.awake then restart(m.idle)
end sub

sub idled()
    if not m.started or m.panel.open or m.aim >= 0 then return
    if m.video.state = "paused"
        showRest()
    else if m.video.state = "playing"
        doze()
    else
        restart(m.idle)
    end if
end sub

' Who comes back after a phone call sees what this was.
sub showRest()
    m.resting = true
    letter(m.restTitle, capitals(m.item.title), "title")
    text = paragraph(m.item.overview)
    if m.episode > 0 then text = m.part.text + chr(10) + text
    letter(m.restText, text, "body")
    m.restText.translation = [96, 402 + m.restTitle.boundingRect().height]
    doze()
    glide(m.rest, "opacity", 1, 0.5)
    m.keys.setFocus(true)
end sub

' With the video everything on top of it goes.
sub clearControls()
    for each timer in [m.idle, m.stepper, m.winder, m.landing, m.lookout]
        timer.control = "stop"
    end for
    m.awake = false
    m.resting = false
    m.holding = false
    m.frozen = false
    m.aim = -1
    m.wind = 0
    m.stride = 0
    m.panel.open = false
    m.showing = ""
    endReplay(true)
    m.bar.aim = -1
    m.bar.pace = ""
    still(m.bar, "opacity", 0)
    m.bar.visible = false
    still(m.rest, "opacity", 0)
    m.bar.position = 0
    m.bar.duration = 0
end sub

' ---------- Moving through the video ----------

sub toggle()
    if m.aim >= 0
        land()
    else if m.video.state = "playing"
        m.video.control = "pause"
    else
        m.frozen = false
        if m.video.state = "paused" then m.video.control = "resume"
    end if
end sub

sub seekTo(target as float)
    if target > m.length - 0.25 then target = m.length - 0.25
    if target < 0 then target = 0
    ' A paused video stays that way. There is a field for it, but a Roku TV plays on regardless.
    if m.video.state = "paused" then m.frozen = true
    if m.video.hasField("autoplayAfterSeek") then m.video.autoplayAfterSeek = not m.frozen
    m.place = target
    m.bar.position = target
    m.video.seek = target
end sub

' The bar moves at once, and the video follows when no other step comes after it: it has to load
' anew each time.
sub stepBy(seconds as float)
    if m.length <= 0 then return
    stopWinding()
    aimAt(seconds)
    restart(m.landing)
end sub

sub aimAt(seconds as float)
    if m.aim < 0 then m.aim = m.place
    m.aim += seconds
    if m.aim > m.length - 2 then m.aim = m.length - 2
    if m.aim < 0 then m.aim = 0
    m.bar.aim = m.aim
    restart(m.idle)
end sub

' An arrow stays down: smaller steps first, then larger ones.
sub stepAgain()
    m.steps++
    size = 1
    if m.steps > 10 then size = 3
    if m.steps > 25 then size = 6
    stepBy(m.stride * size)
    m.stepper.duration = 0.12
    m.stepper.control = "start"
end sub

sub endSteps()
    m.stepper.control = "stop"
    m.stride = 0
end sub

' Rewind and fast forward, faster with each press. OK or Play goes on from there.
sub windBy(direction as integer)
    if m.length <= 0 then return
    m.landing.control = "stop"
    if m.wind * direction < 0 or abs(m.wind) = 3 then m.wind = 0
    m.wind += direction
    if m.video.state = "playing"
        m.holding = true
        m.video.control = "pause"
    end if
    m.bar.pace = ["", "1x", "2x", "3x"][abs(m.wind)]
    aimAt(0)
    m.winder.control = "start"
end sub

sub windOn()
    speed = [0, 1, 4, 12][abs(m.wind)]
    if m.wind < 0 then speed = -speed
    aimAt(speed)
    if m.aim <= 0 or m.aim >= m.length - 2 then land()
end sub

sub stopWinding()
    m.wind = 0
    m.winder.control = "stop"
    m.bar.pace = ""
end sub

sub land()
    m.landing.control = "stop"
    if m.aim < 0 then return
    target = m.aim
    letGoOfAim()
    seekTo(target)
    goOn()
end sub

' Stays where it was after all.
sub letGoOfAim()
    stopWinding()
    m.landing.control = "stop"
    m.aim = -1
    m.bar.aim = -1
end sub

' Ends a pause the viewer didn't ask for.
sub goOn()
    if not m.holding then return
    m.frozen = false
    if m.video.hasField("autoplayAfterSeek") then m.video.autoplayAfterSeek = true
    m.video.control = "resume"
end sub

' ---------- Keys ----------

' From the scene. Undoes one thing at a time before it leaves the player.
function goBack() as boolean
    m.unattended = 0
    if m.panel.open
        closePanel()
    else if m.aim >= 0
        letGoOfAim()
        goOn()
    else if m.awake and m.video.state <> "paused"
        doze()
    else
        return false
    end if
    return true
end function

' Whatever the buttons and lists left alone ends here.
function onKeyEvent(key as string, press as boolean) as boolean
    if key = "back" then return false
    if not press
        if m.stride <> 0 then endSteps()
        return true
    end if
    m.unattended = 0
    if m.panel.open
        if key = "options" then closePanel()
        return true
    end if
    if m.notice.visible
        if key = "down" and m.ideas.visible
            click("navsingle")
            m.ideas.setFocus(true)
        else if key = "up" and m.ideas.hasFocus()
            click("navsingle")
            m.notice.callFunc("takeFocus")
        end if
        return true
    end if
    if not m.started then return true
    if m.resting and key <> "play" and key <> "options"
        wake("row")
        return true
    end if
    if key = "play"
        wake("track")
        toggle()
    else if key = "left" or key = "right"
        m.stride = 10
        if key = "left" then m.stride = -10
        m.steps = 0
        wake("track")
        stepBy(m.stride)
        m.stepper.duration = 0.45
        restart(m.stepper)
    else if key = "rewind" or key = "fastforward"
        wake("track")
        if key = "rewind" then windBy(-1) else windBy(1)
    else if key = "replay"
        wake("track")
        startReplay()
        stepBy(-10)
    else if key = "options"
        if hasLanguages() then openPanel("languages") else openPanel("options")
    else if key = "OK"
        ' On the track, or with nothing on the picture.
        if m.awake then toggle() else wake("row")
    else if key = "up"
        if not m.awake then wake("row") else focusOffer()
    else if key = "down"
        if m.awake and (m.skip.isInFocusChain() or m.card.isInFocusChain())
            m.bar.callFunc("takeFocus", "track")
        else if m.awake
            doze()
        else
            wake("row")
        end if
    end if
    return true
end function

' Spoken. "Skip intro" without an intro means the same as "next", which is what Roku recommends.
function obey(command as object) as string
    name = lcase(textOr(command.command))
    m.unattended = 0
    if name = "skip" and m.span <> invalid
        skipSpan()
        return "success"
    else if name = "next" or name = "skip"
        if m.following = invalid then return "error.generic"
        playNext()
        return "success"
    end if
    if not m.started then return "unhandled"
    if name = "play" or name = "resume"
        if m.aim >= 0 then land()
        m.frozen = false
        if m.video.state = "paused" then m.video.control = "resume"
    else if name = "pause"
        if m.video.state = "playing" then m.video.control = "pause"
    else if name = "startover"
        seekTo(0)
    else if name = "replay"
        wake("track")
        startReplay()
        stepBy(-10)
    else if name = "forward" or name = "rewind"
        wake("track")
        if name = "rewind" then windBy(-1) else windBy(1)
    else if name = "seek"
        seconds = textOr(command.duration).toFloat()
        if seconds <= 0 then return "error.generic"
        if textOr(command.direction) = "backward" then seconds = -seconds
        wake("track")
        stepBy(seconds)
    else
        return "unhandled"
    end if
    return "success"
end function
