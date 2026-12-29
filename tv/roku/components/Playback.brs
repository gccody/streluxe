sub startWatch()
    request("resume", "/api/account/tv-history", "Checking progress...", historyBody("resume"))
end sub

sub nextSource()
    m.sourceIndex++
    if m.sourceIndex >= m.sources.count()
        restoreFocus()
        m.status.text = "No playable source. Press OK to try again."
        return
    end if
    m.source = m.sources[m.sourceIndex]
    request("grant", "/api/account/cast", "Starting video " + (m.sourceIndex + 1).toStr() + " of " + m.sources.count().toStr() + "...", {account: m.account.id, stream: m.source.id})
end sub

sub playVideo(url as string)
    content = CreateObject("roSGNode", "ContentNode")
    content.title = m.item.title
    if m.season > 0 then content.title += "   S" + m.season.toStr() + " E" + m.episode.toStr()
    content.url = url
    content.streamFormat = m.source.format
    if m.resumeAt > 0 then content.playStart = m.resumeAt
    m.started = false
    m.video = m.top.createChild("Video")
    m.video.width = 1920
    m.video.height = 1080
    m.video.content = content
    m.video.observeField("state", "videoState")
    m.skipEnd = invalid
    m.ranges = []
    m.automatic = []
    m.lookupStarted = false
    m.following = invalid
    if m.item.mediaType = "tv" then m.following = followingEpisode(m.seasons, m.season, m.episode)
    m.skipButton = m.video.createChild("Button")
    m.skipButton.translation = [1430, 770]
    m.skipButton.visible = false
    m.skipButton.observeField("buttonSelected", "selectSkip")
    m.video.notificationInterval = 0.5
    m.video.observeField("position", "updateSkip")
    m.video.observeField("duration", "updateSkip")
    m.video.setFocus(true)
    m.video.control = "play"
    m.watchdog.control = "start"
end sub

sub videoState(event as object)
    if m.video = invalid or not m.video.isSameNode(event.getRoSGNode()) then return
    state = event.getData()
    if state = "playing" or state = "paused"
        m.watchdog.control = "stop"
        if state = "playing"
            m.started = true
            m.checkpoint.control = "start"
        else
            m.checkpoint.control = "stop"
            recordPosition()
        end if
    else if state = "buffering"
        m.watchdog.control = "start"
    else if state = "error"
        sourceFailed()
    else if state = "finished" or state = "stopped"
        leaveVideo(state = "finished")
    end if
end sub

sub saveCheckpoint()
    recordPosition()
end sub

sub removeVideo()
    m.checkpoint.control = "stop"
    m.watchdog.control = "stop"
    if m.lookup <> invalid
        m.lookup.unobserveField("response")
        m.lookup.control = "STOP"
        m.lookup = invalid
    end if
    m.skipButton.unobserveField("buttonSelected")
    m.skipButton = invalid
    m.video.unobserveField("position")
    m.video.unobserveField("duration")
    m.video.unobserveField("state")
    m.video.control = "stop"
    m.top.removeChild(m.video)
    m.video = invalid
end sub

sub sourceFailed()
    if m.video = invalid then return
    if m.video.position > 0 then m.resumeAt = int(m.video.position)
    removeVideo()
    nextSource()
end sub

sub leaveVideo(finished = false as boolean)
    recordPosition(finished)
    removeVideo()
    request("revoke", "/api/account/cast", "Closing video...", {account: m.account.id, stream: invalid})
end sub

' Independent of the playback grant and history tasks. Only the fallback uses the site cookie.
sub lookupSegments(fallback as boolean)
    m.lookupStarted = true
    suffix = ""
    if m.item.mediaType = "tv" then suffix = "season=" + m.season.toStr() + "&episode=" + m.episode.toStr()
    if fallback
        site = m.site
        token = m.token
        path = "/api/segments/" + m.item.mediaType + "/" + m.item.id.toStr()
        if suffix <> "" then path += "?" + suffix
    else
        site = "https://api.theintrodb.org"
        token = ""
        path = "/v4/media?tmdb_id=" + m.item.id.toStr() + "&details=true&duration_ms=" + int(m.video.duration * 1000).toStr()
        if suffix <> "" then path += "&" + suffix
    end if
    m.lookup = CreateObject("roSGNode", "ApiTask")
    m.lookup.request = {action: "segments", site: site, path: path, token: token, fallback: fallback}
    m.lookup.observeField("response", "segmentsLoaded")
    m.lookup.control = "RUN"
end sub

sub segmentsLoaded(event as object)
    if m.lookup = invalid or m.video = invalid or not m.lookup.isSameNode(event.getRoSGNode()) then return
    fallback = m.lookup.request.fallback
    m.lookup = invalid
    ranges = segmentRanges(event.getData().data, m.video.duration)
    m.automatic = mergeSegments(m.automatic, ranges)
    m.ranges = applyMarkers(m.automatic, m.manual, m.video.duration)
    if not fallback and (not hasSegment(ranges, "credits") or (m.item.mediaType = "tv" and not hasSegment(ranges, "intro")))
        lookupSegments(true)
    end if
    updateSkip()
end sub

sub updateSkip()
    if m.video = invalid or m.video.duration <= 0 then return
    if not m.lookupStarted
        m.ranges = applyMarkers([], m.manual, m.video.duration)
        lookupSegments(false)
    end if
    span = activeSegment(m.ranges, m.video.position, m.video.duration)
    if span = invalid
        if m.skipButton.visible then m.video.setFocus(true)
        m.skipButton.visible = false
        m.skipEnd = invalid
    else if m.skipEnd <> span.finish
        m.skipEnd = span.finish
        m.skipButton.text = "Skip " + span.kind
        if span.kind = "credits" and span.finish >= m.video.duration - 1 and m.following <> invalid
            m.skipButton.text = "Next episode"
        end if
        m.skipButton.visible = true
        m.skipButton.setFocus(true)
    end if
end sub

sub selectSkip(event as object)
    if m.video = invalid or not event.getRoSGNode().isSameNode(m.skipButton) then return
    span = activeSegment(m.ranges, m.video.position, m.video.duration)
    if span = invalid then return
    if span.kind = "credits" and span.finish >= m.video.duration - 1 and m.following <> invalid
        recordPosition(true)
        removeVideo()
        m.season = m.following.season
        m.episode = m.following.episode
        startWatch()
    else
        m.skipButton.visible = false
        m.video.setFocus(true)
        target = span.finish
        if target >= m.video.duration then target = m.video.duration - 0.25
        m.video.seek = target
    end if
end sub
