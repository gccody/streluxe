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
