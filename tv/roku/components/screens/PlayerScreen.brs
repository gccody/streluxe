sub init()
    for each id in ["video", "skip", "card", "cover", "art", "curtain", "info", "part", "spinner", "status", "notice", "watchdog", "checkpoint", "closing"]
        m[id] = m.top.findNode(id)
    end for
    m.part.font = typeface("strong")
    m.status.font = typeface("body")
    for each bar in [m.video.trickPlayBar, m.video.bufferingBar, m.video.retrievingBar]
        if bar <> invalid then bar.filledBarBlendColor = "0xE50914FF"
    end for
    m.unattended = 0
    m.started = false
    m.stopping = false
    m.content = invalid
    m.span = invalid
    m.art.observeFieldScoped("loadStatus", "artLoaded")
    m.video.observeFieldScoped("state", "stateChanged")
    m.video.observeFieldScoped("position", "positionChanged")
    m.video.observeFieldScoped("playbackActionButtonSelected", "pauseButtonPressed")
    m.watchdog.observeFieldScoped("fire", "sourceFailed")
    m.checkpoint.observeFieldScoped("fire", "savePlace")
    m.closing.observeFieldScoped("fire", "closed")
    m.skip.observeFieldScoped("selected", "skipSpan")
    m.card.observeFieldScoped("selected", "cardAnswered")
    m.notice.observeFieldScoped("selected", "noticeAnswered")
    ' Keeps the last video until the next one, which has to wait while it is still closing.
    if not m.global.hasField("video") then m.global.addField("video", "node", false)
    m.previous = m.global.video
    m.global.video = m.video
end sub

sub enter()
    if m.item <> invalid then return
    args = m.top.args
    m.item = args.title
    m.info.title = m.item
    setScenery("full", artOf(m.item))
    m.art.uri = imageUrl(artOf(m.item), "w1920_and_h1080_multi_faces")
    openPart(args.season, args.episode, args.fresh)
end sub

sub leave()
    drop(m.request)
    drop(m.lookup)
    m.request = invalid
    m.lookup = invalid
    savePlace()
    halt()
    m.video.visible = false
    m.spinner.turning = false
    m.art.uri = ""
    ask("revoke", {})
end sub

' ---------- Finding something that plays ----------

' "again" looks for sources anew instead of trusting the ones that didn't work.
sub openPart(season as integer, episode as integer, fresh as boolean, again = false as boolean)
    m.season = season
    m.episode = episode
    m.fresh = fresh
    m.index = 0
    m.place = 0
    m.length = 0
    m.played = false
    m.following = invalid
    m.autoplay = false
    m.dismissed = false
    m.warmed = false
    m.ranges = []
    drop(m.lookup)
    m.lookup = invalid
    describePart()
    showCurtain("Finding a source")
    m.request = ask("prepare", {key: m.item.key, season: season, episode: episode, fresh: fresh, again: again}, "partReady")
end sub

sub partReady(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    result = event.getData()
    if result.status <> 200
        fail(result.status, textOr(result.reason))
        return
    end if
    m.season = result.season
    m.episode = result.episode
    m.place = result.position
    m.autoplay = result.autoplay
    if result.nextEpisode > 0 then m.following = {season: result.nextSeason, episode: result.nextEpisode}
    describePart()
    findSource()
end sub

sub describePart()
    m.part.text = ""
    if m.episode > 0
        m.part.text = episodeText(m.season, m.episode)
    else if m.item.mediaType = "movie"
        m.part.text = m.item.facts
    end if
end sub

sub findSource()
    m.request = ask("grant", {index: m.index}, "sourceFound")
end sub

sub sourceFound(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    result = event.getData()
    if result.url <> ""
        startVideo(result.url, result.format, result.captions)
    else if result.over
        fail(result.status)
    else
        m.index++
        findSource()
    end if
end sub

sub sourceFailed()
    savePlace()
    halt()
    m.index++
    showCurtain("Trying another source")
    findSource()
end sub

' ---------- The video ----------

sub startVideo(url as string, format as string, captions as object)
    m.content = CreateObject("roSGNode", "ContentNode")
    m.content.setFields({title: m.item.title, url: url, streamFormat: format, playStart: m.place})
    if captions.count() > 0 then m.content.subtitleTracks = captions
    if m.episode > 0 then m.content.secondaryTitle = episodeText(m.season, m.episode)
    m.status.text = "Starting"
    if m.place > 0 then m.status.text = "Resuming at " + clockText(m.place)
    restart(m.watchdog)
    begin()
end sub

' Plays what startVideo has ready, unless another video is still closing: then it is called
' again after that.
sub begin()
    if m.content = invalid or m.stopping then return
    if m.previous <> invalid
        if m.previous.state = "stopping"
            m.previous.observeFieldScoped("state", "begin")
            return
        end if
        m.previous.unobserveFieldScoped("state")
        m.previous = invalid
    end if
    m.cover.opacity = 1
    m.video.content = m.content
    m.content = invalid
    m.video.playbackActionButtons = pauseButtons()
    m.video.visible = true
    m.video.control = "play"
end sub

' Stops the video. Players do that in their own time, so what comes next waits for "stopped".
sub halt()
    m.watchdog.control = "stop"
    m.checkpoint.control = "stop"
    m.started = false
    m.content = invalid
    hideOffers()
    state = m.video.state
    if state = "playing" or state = "paused" or state = "buffering"
        m.stopping = true
        restart(m.closing)
        m.video.control = "stop"
    end if
end sub

sub closed()
    m.closing.control = "stop"
    m.stopping = false
    begin()
end sub

sub stateChanged()
    state = m.video.state
    if m.stopping
        if state = "stopped" or state = "finished" or state = "error" then closed()
    else if state = "playing"
        m.watchdog.control = "stop"
        restart(m.checkpoint)
        if m.started then return
        m.started = true
        m.played = true
        hideCurtain()
        m.video.setFocus(true)
    else if state = "paused"
        m.watchdog.control = "stop"
        m.checkpoint.control = "stop"
        m.unattended = 0
        savePlace()
        hideOffers()
    else if state = "buffering"
        restart(m.watchdog)
    else if state = "finished" and m.started
        finished()
    else if state = "finished" and m.place > 0
        ' This one is shorter than where the viewer was. Better from the start than not at all.
        m.place = 0
        findSource()
    else if state = "finished" or state = "error"
        sourceFailed()
    else if state = "stopped"
        ' Not by this screen, so the viewer is done with it.
        tell({go: "back"})
    end if
end sub

sub positionChanged()
    if not m.started or m.video.state <> "playing" or m.video.position <= 0 then return
    ' Someone who moves through the video is watching.
    if m.length > 0 and abs(m.video.position - m.place) > 8 then m.unattended = 0
    m.place = m.video.position
    m.length = m.video.duration
    if m.length <= 0 then return
    if m.lookup = invalid then m.lookup = ask("segments", {duration: m.length}, "segmentsFound")
    if m.following <> invalid and m.autoplay and not m.warmed and m.length - m.place <= 90
        m.warmed = true
        ask("warm", {})
    end if
    showOffers()
end sub

sub savePlace()
    if m.started and m.length > 0 then ask("save", {position: m.place, duration: m.length, finished: false})
end sub

' ---------- Skipping, and the next episode ----------

sub segmentsFound(event as object)
    if answers(event, m.lookup) then m.ranges = event.getData().ranges
end sub

sub showOffers()
    ending = m.following <> invalid and offersNext(m.ranges, m.place, m.length)
    span = invalid
    if not ending then span = activeSegment(m.ranges, m.place, m.length)
    if span = invalid
        hideOffer(m.skip)
    else if m.span = invalid or m.span.finish <> span.finish
        m.skip.buttons = [{id: "skip", text: "Skip " + span.kind, icon: "next"}]
        m.skip.translation = [1824 - m.skip.length, 884]
        showOffer(m.skip)
        m.skip.setFocus(true)
    end if
    m.span = span
    if not ending or m.dismissed
        hideOffer(m.card)
        return
    end if
    if m.autoplay then m.card.seconds = cint(m.length - m.place + 0.5)
    if m.card.visible then return
    m.card.next = m.following
    showOffer(m.card)
    m.card.callFunc("takeFocus")
end sub

sub showOffer(node as object)
    node.visible = true
    glide(node, "opacity", 1, 0.25)
end sub

sub hideOffer(node as object)
    if not node.visible then return
    if node.isInFocusChain() then m.video.setFocus(true)
    node.visible = false
    node.opacity = 0
end sub

sub hideOffers()
    m.span = invalid
    hideOffer(m.skip)
    hideOffer(m.card)
end sub

sub skipSpan()
    if m.span = invalid then return
    m.unattended = 0
    target = m.span.finish
    if target > m.length - 0.25 then target = m.length - 0.25
    hideOffers()
    m.video.seek = target
end sub

sub cardAnswered()
    m.unattended = 0
    if m.card.selected = "next"
        playNext()
    else
        m.dismissed = true
        hideOffers()
    end if
end sub

sub playNext()
    ' An episode counts as watched once its credits roll.
    if m.started and offersNext(m.ranges, m.place, m.length)
        ask("save", {position: m.length, duration: m.length, finished: true})
    else
        savePlace()
    end if
    halt()
    openPart(m.following.season, m.following.episode, false)
end sub

' "Skip intro" without an intro means the same as "next", which is what Roku recommends.
function obey(command as string) as string
    if command <> "next" and command <> "skip" then return "unhandled"
    m.unattended = 0
    if command = "skip" and m.span <> invalid
        skipSpan()
    else if m.following <> invalid
        playNext()
    else
        return "error.generic"
    end if
    return "success"
end function

' ---------- The buttons on the player's own pause screen ----------

function pauseButtons() as object
    buttons = [{text: "Start over"}]
    if m.following <> invalid then buttons.push({text: "Next episode"})
    return buttons
end function

sub pauseButtonPressed()
    m.unattended = 0
    if m.video.playbackActionButtonSelected = 1 and m.following <> invalid
        playNext()
    else
        m.video.seek = 0
        m.video.control = "resume"
    end if
end sub

' ---------- Before, after and instead of the video ----------

sub artLoaded()
    if m.art.loadStatus = "ready" then glide(m.cover, "opacity", 1, 0.25)
end sub

sub showCurtain(status as string)
    m.status.text = status
    m.spinner.turning = true
    m.notice.visible = false
    m.notice.opacity = 0
    glide(m.curtain, "opacity", 1, 0.25)
    if m.video.visible then glide(m.cover, "opacity", 1, 0.25)
    m.top.setFocus(true)
end sub

sub hideCurtain()
    m.spinner.turning = false
    glide(m.curtain, "opacity", 0, 0.25)
    glide(m.cover, "opacity", 0, 0.5)
end sub

' A page with buttons in place of the video.
sub showPage(title as string, text as string, buttons as object)
    halt()
    m.spinner.turning = false
    glide(m.curtain, "opacity", 0, 0.2)
    if m.video.visible then glide(m.cover, "opacity", 1, 0.3)
    m.notice.view = {title: title, text: text, buttons: buttons}
    m.notice.visible = true
    glide(m.notice, "opacity", 1, 0.3, "linear", 0.15)
    m.notice.callFunc("takeFocus")
end sub

sub finished()
    ask("save", {position: m.length, duration: m.length, finished: true})
    m.started = false
    hideOffers()
    leaving = {id: "leave", text: "Leave player", icon: "back"}
    if m.following <> invalid and m.autoplay and not m.dismissed
        m.unattended++
        if m.unattended <= 3
            openPart(m.following.season, m.following.episode, false)
        else
            showPage("Still watching?", m.item.title + ": " + episodeText(m.following.season, m.following.episode) + " is next.", [{id: "next", text: "Keep watching", icon: "play"}, leaving])
        end if
    else if m.following <> invalid
        showPage("Up next", episodeText(m.following.season, m.following.episode), [{id: "next", text: "Next episode", icon: "play"}, {id: "over", text: "Watch again", icon: "replay"}, leaving])
    else
        showPage("That's the end", m.item.title, [{id: "over", text: "Watch again", icon: "replay"}, leaving])
    end if
end sub

' Nothing plays: says why, and what can be done about it.
sub fail(status as integer, reason = "" as string)
    leaving = {id: "leave", text: "Go back", icon: "back"}
    buttons = [{id: "retry", text: "Try again", icon: "replay"}, leaving]
    m.again = false
    if reason <> ""
        showPage("Nothing to play yet", reason, [leaving])
    else if status = 403
        showPage("Approval needed", troubleText(status), [leaving])
    else if status = 0
        showPage("Can't connect", troubleText(status), buttons)
    else if status <> 200
        showPage("That didn't work", troubleText(status), buttons)
    else
        m.again = true
        if m.played
            showPage("Playback stopped", "None of the sources responds any more. Your place is saved.", buttons)
        else if m.index = 0
            showPage("Nothing to play yet", "No source has this at the moment. It may turn up later.", buttons)
        else
            showPage("This won't play", "None of its " + plural(m.index, "source") + " plays on this Roku right now.", buttons)
        end if
    end if
end sub

sub noticeAnswered()
    pressed = m.notice.selected
    m.unattended = 0
    if pressed = "next"
        playNext()
    else if pressed = "over"
        openPart(m.season, m.episode, true)
    else if pressed = "retry"
        openPart(m.season, m.episode, m.fresh and not m.played, m.again)
    else
        tell({go: "back"})
    end if
end sub

' Back is for the scene. Anything else the video and the buttons left alone ends here.
function onKeyEvent(key as string, press as boolean) as boolean
    if key = "back" then return false
    if not press then return true
    m.unattended = 0
    offer = invalid
    if m.skip.visible then offer = m.skip
    if m.card.visible then offer = m.card
    if offer = invalid then return true
    if offer.isInFocusChain()
        ' From here on the keys are for the video, this one included if it was to pause.
        m.video.setFocus(true)
        if key = "play" and m.video.state = "playing" then m.video.control = "pause"
    else if key = "up" or key = "down" or key = "options"
        if offer.isSameNode(m.card) then m.card.callFunc("takeFocus") else m.skip.setFocus(true)
    end if
    return true
end function
