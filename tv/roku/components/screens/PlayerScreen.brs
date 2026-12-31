sub init()
    for each id in ["video", "keys", "bar", "panel", "rest", "restLead", "restTitle", "restText", "stalled", "skip", "card", "cover", "art", "curtain", "info", "part", "spinner", "status", "notice", "ideas", "watchdog", "checkpoint", "closing", "reconnect", "idle", "stepper", "winder", "landing", "lookout"]
        m[id] = m.top.findNode(id)
    end for
    m.part.font = typeface("strong")
    m.status.font = typeface("body")
    m.restLead.font = typeface("body")
    m.unattended = 0
    m.started = false
    m.untried = false
    m.stopping = false
    m.again = false
    ' Whether what the video says still matters: one that failed may add that it has finished.
    m.running = false
    ' And whether the one that was just started has said anything yet.
    m.unheard = false
    m.content = invalid
    m.span = invalid
    m.art.observeFieldScoped("loadStatus", "artLoaded")
    m.video.observeFieldScoped("state", "stateChanged")
    m.video.observeFieldScoped("position", "positionChanged")
    m.watchdog.observeFieldScoped("fire", "sourceFailed")
    m.checkpoint.observeFieldScoped("fire", "savePlace")
    m.closing.observeFieldScoped("fire", "closed")
    m.reconnect.observeFieldScoped("fire", "lookForNetwork")
    m.skip.observeFieldScoped("selected", "skipSpan")
    m.card.observeFieldScoped("selected", "cardAnswered")
    m.notice.observeFieldScoped("selected", "noticeAnswered")
    m.ideas.observeFieldScoped("rowItemSelected", "ideaSelected")
    prepareControls()
    prepareChoices()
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
    for each request in [m.request, m.lookup, m.listing, m.sizing, m.suggesting]
        drop(request)
    end for
    m.request = invalid
    m.lookup = invalid
    m.listing = invalid
    m.sizing = invalid
    m.suggesting = invalid
    m.reconnect.control = "stop"
    savePlace()
    halt()
    returnCaptions()
    m.video.visible = false
    m.spinner.turning = false
    m.art.uri = ""
    ask("revoke", {})
end sub

' ---------- Finding something that plays ----------

' "again" looks for sources anew instead of trusting the ones that didn't work, and "place" is
' where to go on, when that is known better here than on the site.
sub openPart(season as integer, episode as integer, fresh as boolean, again = false as boolean, place = 0 as float)
    m.season = season
    m.episode = episode
    m.fresh = fresh
    m.index = 0
    m.place = 0
    m.kept = place
    m.length = 0
    m.played = false
    m.chosen = false
    m.name = ""
    m.following = invalid
    m.seasons = []
    m.dismissed = false
    m.warmed = false
    m.ranges = []
    m.level = -1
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
    if m.kept > 0 then m.place = m.kept
    m.prefs = result.prefs
    m.seasons = result.seasons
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
    m.bar.heading = {title: m.item.title, text: m.part.text}
    showButtons()
end sub

sub findSource()
    m.request = ask("grant", {index: m.index}, "sourceFound")
end sub

sub sourceFound(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    result = event.getData()
    if result.url <> ""
        m.source = result
        m.levels = []
        startVideo()
        if result.format = "hls" then m.sizing = ask("levels", {url: result.url}, "levelsFound")
    else if m.chosen
        refuse()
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
    if not isOnline()
        ' No source is to blame. It goes on from here by itself.
        showCurtain("You're offline. Playback goes on once you're connected again.")
        m.reconnect.control = "start"
    else if m.level >= 0
        ' This one plays, just not in the size that was asked for.
        m.level = -1
        tell({go: "toast", text: "That quality doesn't play here"})
        showCurtain("Going back to automatic quality")
        startVideo()
    else if m.chosen
        refuse()
    else
        m.index++
        showCurtain("Trying another source")
        findSource()
    end if
end sub

' The source the viewer chose is no good. What to do next is up to them as well.
sub refuse()
    m.chosen = false
    showPage("This source won't play", m.name + " didn't work here. Choose another source, or let Streluxe find one.", [{id: "sources", text: "Choose a source", icon: "tune"}, {id: "retry", text: "Find one for me", icon: "replay"}, {id: "leave", text: "Go back", icon: "back"}])
end sub

function isOnline() as boolean
    return CreateObject("roDeviceInfo").getLinkStatus()
end function

sub lookForNetwork()
    if not isOnline() then return
    m.reconnect.control = "stop"
    showCurtain("Finding a source")
    findSource()
end sub

' ---------- The video ----------

' Plays the source that was found, from where the viewer is.
sub startVideo()
    m.content = CreateObject("roSGNode", "ContentNode")
    m.content.setFields({title: m.item.title, url: m.source.url, streamFormat: m.source.format, playStart: int(m.place)})
    if m.source.captions.count() > 0 then m.content.subtitleTracks = m.source.captions
    if m.level >= 0
        if m.levels[m.level].least > 0 then m.content.minBandwidth = m.levels[m.level].least
        if m.levels[m.level].most > 0 then m.content.maxBandwidth = m.levels[m.level].most
    end if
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
    forgetTracks()
    m.video.content = m.content
    m.content = invalid
    m.video.visible = true
    m.running = true
    m.unheard = true
    m.video.control = "play"
end sub

' Stops the video. Players do that in their own time, so what comes next waits for "stopped".
sub halt()
    m.watchdog.control = "stop"
    m.checkpoint.control = "stop"
    m.started = false
    m.running = false
    m.content = invalid
    hideOffers()
    clearControls()
    showStall(false)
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
    if state = "buffering" or state = "playing" then m.unheard = false
    if m.stopping
        if state = "stopped" or state = "finished" or state = "error" then closed()
    else if not m.running
        return
    else if m.unheard and (state = "finished" or state = "stopped")
        ' Still about the one before: a video that failed says afterwards that it has finished.
        return
    else if state = "playing" and m.frozen and m.started
        m.watchdog.control = "stop"
        showStall(false)
        m.frozen = false
        m.video.control = "pause"
    else if state = "playing"
        m.watchdog.control = "stop"
        restart(m.checkpoint)
        showStall(false)
        if m.wind = 0 then m.holding = false
        showButtons()
        if m.started
            restart(m.idle)
        else
            videoStarted()
        end if
    else if state = "paused"
        m.watchdog.control = "stop"
        m.checkpoint.control = "stop"
        showStall(false)
        ' Not by the viewer: winding and a new speed need it for a moment.
        if m.holding then return
        m.unattended = 0
        savePlace()
        showButtons()
        wake("row")
    else if state = "buffering"
        restart(m.watchdog)
        if m.started then showStall(true)
    else if state = "finished" and m.started
        finished()
    else if state = "finished" and m.place > 0
        ' This one is shorter than where the viewer was. Better from the start than not at all.
        halt()
        m.place = 0
        findSource()
    else if state = "finished" or state = "error"
        sourceFailed()
    else if state = "stopped"
        ' Not by this screen, so the viewer is done with it.
        tell({go: "back"})
    end if
end sub

sub videoStarted()
    m.started = true
    m.untried = true
    m.played = true
    ' Should it fail later on, the next one may take over.
    m.chosen = false
    hideCurtain()
    applyPrefs()
    m.bar.current = "toggle"
    wake("row")
end sub

sub showStall(stalled as boolean)
    m.stalled.turning = stalled
    ' A short one is over before anybody would notice.
    if stalled then glide(m.stalled, "opacity", 1, 0.2, "linear", 0.5) else still(m.stalled, "opacity", 0)
end sub

sub positionChanged()
    if not m.started or (m.video.state <> "playing" and m.video.state <> "paused") or m.video.position <= 0 then return
    if m.untried
        m.untried = false
        ' Shorter than where the viewer was: a Roku would play its last seconds and call it watched.
        if m.video.duration > 0 and m.place > m.video.duration
            m.length = m.video.duration
            seekTo(0)
            return
        end if
    end if
    ' Someone who moves through the video is watching.
    if m.length > 0 and abs(m.video.position - m.place) > 8 then m.unattended = 0
    m.place = m.video.position
    m.length = m.video.duration
    m.bar.position = m.place
    m.bar.duration = m.length
    endReplay()
    if m.length <= 0 then return
    if m.lookup = invalid then m.lookup = ask("segments", {duration: m.length}, "segmentsFound")
    if m.following <> invalid and m.prefs.autoplayNext and not m.warmed and m.length - m.place <= 90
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
        showOffer(m.skip)
    end if
    m.span = span
    if not ending or m.dismissed
        hideOffer(m.card)
        return
    end if
    if m.prefs.autoplayNext then m.card.seconds = cint((m.length - m.place) / m.pace + 0.5)
    if m.card.visible then return
    m.card.next = m.following
    showOffer(m.card)
end sub

' They take the focus, unless the viewer is busy with something else.
sub showOffer(node as object)
    node.visible = true
    placeOffers(false)
    glide(node, "opacity", 1, 0.25)
    if not m.awake and not m.panel.open then focusOffer()
end sub

' Above the bar, or in its place.
sub placeOffers(moving as boolean)
    lift = 0
    if m.awake then lift = 226
    places = {skip: [1824 - m.skip.length, 884 - lift], card: [1184, 782 - lift]}
    for each id in places
        if moving and m[id].visible then glide(m[id], "translation", places[id], 0.25) else still(m[id], "translation", places[id])
    end for
end sub

function focusOffer() as boolean
    if m.card.visible
        m.card.callFunc("takeFocus")
    else if m.skip.visible
        m.skip.setFocus(true)
    else
        return false
    end if
    return true
end function

sub hideOffer(node as object)
    if not node.visible then return
    focused = node.isInFocusChain()
    node.visible = false
    still(node, "opacity", 0)
    if focused then settleFocus()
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
    hideOffers()
    seekTo(target)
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

' ---------- Before, after and instead of the video ----------

sub artLoaded()
    if m.art.loadStatus = "ready" then glide(m.cover, "opacity", 1, 0.25)
end sub

sub showCurtain(status as string)
    m.status.text = status
    m.spinner.turning = true
    m.notice.visible = false
    m.notice.opacity = 0
    hideIdeas()
    glide(m.curtain, "opacity", 1, 0.25)
    if m.video.visible then glide(m.cover, "opacity", 1, 0.25)
    m.keys.setFocus(true)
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
    hideIdeas()
    m.notice.view = {title: title, text: text, buttons: buttons}
    m.notice.visible = true
    glide(m.notice, "opacity", 1, 0.3, "linear", 0.15)
    m.notice.callFunc("takeFocus")
end sub

sub finished()
    ask("save", {position: m.length, duration: m.length, finished: true})
    m.started = false
    m.running = false
    hideOffers()
    clearControls()
    leaving = {id: "leave", text: "Leave player", icon: "back"}
    if m.following <> invalid and m.prefs.autoplayNext and not m.dismissed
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
        m.suggesting = ask("ideas", {key: m.item.key}, "ideasFound")
    end if
end sub

' Something else to watch, below the page after a film or the last episode.
sub ideasFound(event as object)
    if not answers(event, m.suggesting) then return
    request = m.suggesting
    m.suggesting = invalid
    if event.getData().status <> 200 or event.getData().count = 0 or not m.notice.visible then return
    m.ideas.callFunc("load", request.content)
    m.ideas.visible = true
    still(m.notice, "translation", [96, 200])
    glide(m.ideas, "opacity", 1, 0.3)
end sub

sub hideIdeas()
    m.ideas.visible = false
    still(m.ideas, "opacity", 0)
    still(m.notice, "translation", [96, 500])
end sub

' Back from there goes to where the viewer was before the film.
sub ideaSelected(event as object)
    card = m.ideas.callFunc("cardAt", event.getData())
    if card <> invalid then tell({go: "open", screen: "DetailsScreen", args: {title: card}, instead: true})
end sub

' Nothing plays: says why, and what can be done about it.
sub fail(status as integer, reason = "" as string)
    leaving = {id: "leave", text: "Go back", icon: "back"}
    retry = {id: "retry", text: "Try again", icon: "replay"}
    buttons = [retry, leaving]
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
        if m.index > 1 then buttons = [retry, {id: "sources", text: "Choose a source", icon: "tune"}, leaving]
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
        openPart(m.season, m.episode, m.fresh and not m.played, m.again = true, m.place)
    else if pressed = "sources"
        openPanel("options")
    else
        tell({go: "back"})
    end if
end sub
