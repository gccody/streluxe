sub loadHome()
    request("history", "/api/account/tv-history", "Loading watch history...", {account: m.account.id, profile: m.profile})
end sub

sub chooseProfile()
    names = []
    for each profile in m.profiles
        names.push(profile.name)
    end for
    menuPage("profiles", "STRELUXE", "Who's watching?", "Watch history is separate for each profile.", names)
end sub

sub historyLoaded(data as object)
    m.profiles = data.profiles
    if m.profile = invalid and m.profiles.count() > 1
        chooseProfile()
        return
    end if
    m.profile = data.profile
    m.historyRows = shelves(data, "")
    request("home", "/api/home", "Loading Home...")
end sub

function historyBody(mode as string) as object
    ' Quote mixed-case JSON keys or BrightScript sends them in lowercase.
    body = {mode: mode, profile: m.profile, account: m.account.id, "mediaType": m.item.mediaType, id: m.item.id}
    if m.item.mediaType = "tv"
        body.season = m.season
        body.episode = m.episode
    end if
    return body
end function

' One write in flight. Keep the most recent position, including a backwards seek.
sub recordPosition(finished = false as boolean)
    if m.video = invalid or not m.started or m.video.duration <= 0 then return
    edit = historyBody("save")
    edit.item = m.item
    edit.position = int(m.video.position)
    edit.duration = int(m.video.duration)
    if finished then edit.position = edit.duration
    if m.item.mediaType = "tv"
        edit.seasons = []
        for each part in m.seasons
            edit.seasons.push({number: part.season, episodes: part.episodes})
        end for
    end if
    m.queuedEdit = edit
    flushPosition()
end sub

sub flushPosition()
    if m.saving <> invalid or m.queuedEdit = invalid then return
    m.saving = CreateObject("roSGNode", "ApiTask")
    m.saving.request = {action: "save", site: m.site, token: m.token, path: "/api/account/tv-history", body: m.queuedEdit}
    m.queuedEdit = invalid
    m.saving.observeField("response", "positionSaved")
    m.saving.control = "RUN"
end sub

sub positionSaved(event as object)
    if m.saving = invalid or not m.saving.isSameNode(event.getRoSGNode()) then return
    m.saving = invalid
    if event.getData().status <> 200 then m.status.text = "Watch history could not sync."
    flushPosition()
end sub
