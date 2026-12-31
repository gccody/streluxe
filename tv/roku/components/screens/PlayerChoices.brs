' What the viewer can choose while something plays: episodes, sound, subtitles, speed, picture
' size and source. Part of PlayerScreen. The choices of sound, subtitles and speed are kept in the
' profile, so they count on the website and the phone too.

sub prepareChoices()
    m.prefs = {autoplayNext: false, speed: 1}
    m.levels = []
    m.level = -1
    m.sources = {sources: [], missing: 0, looking: false}
    m.showing = ""
    m.pace = 1
    ' Not in Roku's documentation, and not on every Roku.
    m.canPace = m.video.hasField("playbackSpeed")
    ' The caption mode belongs to the whole Roku. What it was, when only the profile changed it.
    m.captionsBefore = ""
    m.replayEnd = 0
    forgetTracks()
    m.panel.observeFieldScoped("picked", "picked")
    m.panel.observeFieldScoped("episode", "episodePicked")
    m.lookout.observeFieldScoped("fire", "listSources")
    m.video.observeFieldScoped("availableAudioTracks", "tracksChanged")
    m.video.observeFieldScoped("currentAudioTrack", "renderPanel")
    m.video.observeFieldScoped("availableSubtitleTracks", "tracksChanged")
    m.video.observeFieldScoped("currentSubtitleTrack", "renderPanel")
end sub

' ---------- The panel ----------

sub openPanel(name as string)
    if m.aim >= 0 then land()
    m.showing = name
    if name = "options" then listSources()
    renderPanel()
    m.panel.open = true
    if m.resting
        m.resting = false
        glide(m.rest, "opacity", 0, 0.2)
    end if
    doze()
    placeCaptions()
    m.panel.callFunc("takeFocus")
end sub

sub closePanel()
    m.panel.open = false
    m.lookout.control = "stop"
    if m.notice.visible
        m.notice.callFunc("takeFocus")
    else if m.started
        m.bar.current = m.showing
        wake("row")
    else
        m.keys.setFocus(true)
    end if
    placeCaptions()
    m.showing = ""
end sub

sub renderPanel()
    if m.showing = "languages"
        m.panel.view = {title: "Audio & subtitles", columns: languageColumns()}
    else if m.showing = "options"
        hint = "Switching sources keeps your place."
        if m.sources.missing > 0 then hint += " " + plural(m.sources.missing, "source") + " didn't have it."
        m.panel.view = {title: optionsTitle(), hint: hint, columns: optionColumns()}
    else if m.showing = "episodes" and not m.panel.open
        here = {season: m.season, episode: m.episode}
        m.panel.view = {title: "Episodes", board: {key: m.item.key, seasons: m.seasons, season: m.season, episode: m.episode, playing: here}}
    end if
end sub

' The names stand for the tracks of the video as it is now; each has its place as its key.
function columnOf(id as string, title as string, width as integer, names as object, chosen as integer) as object
    items = []
    for i = 0 to names.count() - 1
        items.push({key: i.toStr(), title: names[i], chosen: i = chosen, note: "", detail: ""})
    end for
    return {id: id, title: title, width: width, items: items}
end function

sub picked()
    m.unattended = 0
    column = m.panel.picked.column
    index = m.panel.picked.key.toInt()
    if column = "audio"
        pickSound(index)
    else if column = "subtitles"
        pickCaptions(index - 1)
    else if column = "size"
        m.prefs.subtitleSize = captionSizes()[index]
        ask("setPref", {name: "subtitleSize", value: m.prefs.subtitleSize})
        styleCaptions()
    else if column = "speed"
        m.prefs.speed = speeds()[index]
        ask("setPref", {name: "speed", value: m.prefs.speed})
        setPace(m.prefs.speed)
    else if column = "quality"
        pickLevel(index - 1)
        return
    else if column = "source"
        if m.panel.picked.key = "again"
            lookAgain()
        else
            pickSource(index)
        end if
        return
    end if
    renderPanel()
end sub

sub episodePicked()
    episode = m.panel.episode
    m.unattended = 0
    if episode.state = "upcoming"
        tell({go: "toast", text: "This episode hasn't aired yet"})
    else if episode.season = m.season and episode.episode = m.episode and m.started
        closePanel()
    else
        savePlace()
        halt()
        openPart(episode.season, episode.episode, false)
    end if
end sub

' ---------- Sound and subtitles ----------

' Before another video: its tracks are its own.
sub forgetTracks()
    m.soundAsked = ""
    m.captionsSet = false
end sub

function soundTracks() as object
    tracks = []
    if m.video.availableAudioTracks <> invalid
        for each track in m.video.availableAudioTracks
            tracks.push({id: textOr(track.track), label: textOr(track.name), language: textOr(track.language)})
        end for
    end if
    return tracks
end function

function captionTracksNow() as object
    tracks = []
    if m.video.availableSubtitleTracks <> invalid
        for each track in m.video.availableSubtitleTracks
            tracks.push({id: textOr(track.trackName), label: textOr(track.description), language: textOr(track.language)})
        end for
    end if
    return tracks
end function

function placeOfTrack(tracks as object, id as dynamic) as integer
    for i = 0 to tracks.count() - 1
        if tracks[i].id = id then return i
    end for
    return -1
end function

' Whether there is something to choose.
function hasLanguages() as boolean
    return soundTracks().count() > 1 or captionTracksNow().count() > 0
end function

function languageColumns() as object
    columns = []
    sounds = soundTracks()
    if sounds.count() > 1 then columns.push(columnOf("audio", "Audio", 420, trackNames(sounds), placeOfTrack(sounds, m.video.currentAudioTrack)))
    captions = captionTracksNow()
    if captions.count() = 0 then return columns
    names = ["Off"]
    names.append(trackNames(captions))
    mode = captionMode()
    chosen = 0
    if mode = "On" then chosen = 1 + placeOfTrack(captions, m.video.currentSubtitleTrack)
    column = columnOf("subtitles", "Subtitles", 520, names, chosen)
    ' Set in the Roku's own menu.
    if mode = "Instant replay" then column.items[0].note = "On replay"
    if mode = "When mute" then column.items[0].note = "When muted"
    columns.push(column)
    size = -1
    for i = 0 to 2
        if captionSizes()[i] = m.prefs.subtitleSize then size = i
    end for
    columns.push(columnOf("size", "Subtitle size", 240, ["Small", "Medium", "Large"], size))
    return columns
end function

function captionSizes() as object
    return ["small", "medium", "large"]
end function

' The viewer's taste in all of it, once the video runs.
sub applyPrefs()
    if m.canPace and (m.prefs.speed <> 1 or m.pace <> 1) then setPace(m.prefs.speed)
    styleCaptions()
    tracksChanged()
end sub

' Tracks may turn up one after the other.
sub tracksChanged()
    if not m.started then return
    preferSound()
    preferCaptions()
    showButtons()
    renderPanel()
end sub

' The language picked before, or else the one of this Roku. A video without it decides itself.
sub preferSound()
    tracks = soundTracks()
    if tracks.count() < 2 then return
    wanted = m.prefs.audio
    if wanted = invalid or languageOfTrack(wanted) = "" then wanted = {label: "", language: CreateObject("roDeviceInfo").getCurrentLocale()}
    place = closestTrack(tracks, wanted)
    if place < 0 or tracks[place].id = m.soundAsked then return
    m.soundAsked = tracks[place].id
    if tracks[place].id <> m.video.currentAudioTrack then m.video.audioTrack = tracks[place].id
end sub

sub pickSound(index as integer)
    track = soundTracks()[index]
    if track = invalid then return
    m.prefs.audio = {label: track.label, language: track.language}
    ask("setPref", {name: "audio", value: m.prefs.audio})
    m.soundAsked = track.id
    m.video.audioTrack = track.id
end sub

' Only turns them on. Whether they are on otherwise is up to the settings of the Roku.
sub preferCaptions()
    if m.captionsSet or m.prefs.subtitlesOn <> true then return
    tracks = captionTracksNow()
    place = closestTrack(tracks, m.prefs.subtitles)
    if place < 0 then return
    m.captionsSet = true
    m.video.subtitleTrack = tracks[place].id
    if captionMode() = "On" then return
    if m.captionsBefore = "" then m.captionsBefore = captionMode()
    m.video.globalCaptionMode = "On"
end sub

sub pickCaptions(index as integer)
    m.captionsSet = true
    m.captionsBefore = ""
    m.replayEnd = 0
    m.prefs.subtitlesOn = index >= 0
    if index >= 0
        track = captionTracksNow()[index]
        if track = invalid then return
        m.prefs.subtitles = {label: track.label, language: track.language}
        ask("setPref", {name: "subtitles", value: m.prefs.subtitles})
        m.video.subtitleTrack = track.id
        m.video.globalCaptionMode = "On"
    else
        m.video.globalCaptionMode = "Off"
    end if
    ask("setPref", {name: "subtitlesOn", value: m.prefs.subtitlesOn})
end sub

function captionMode() as string
    return CreateObject("roDeviceInfo").getCaptionsMode()
end function

' Leaves the Roku the way it was, unless the viewer chose otherwise.
sub returnCaptions()
    endReplay(true)
    if m.captionsBefore = "" then return
    m.video.globalCaptionMode = m.captionsBefore
    m.captionsBefore = ""
end sub

' A Roku can show captions for just the part that is played again. Its own player does that.
sub startReplay()
    if captionMode() <> "Instant replay" then return
    m.replayEnd = m.place
    m.video.globalCaptionMode = "On"
end sub

sub endReplay(now = false as boolean)
    if m.replayEnd = 0 or not (now or m.place > m.replayEnd) then return
    m.replayEnd = 0
    m.video.globalCaptionMode = "Instant replay"
end sub

' "Medium" is also what it says for someone who never chose, so that stays as the Roku has it.
sub styleCaptions()
    sizes = {small: "Small", medium: "Default", large: "Large"}
    size = sizes[textOr(m.prefs.subtitleSize, "medium")]
    if size <> invalid and (size <> "Default" or m.styled = true)
        m.styled = true
        m.video.captionStyle = {"Text/Size": size}
    end if
end sub

' The Roku draws them, and moves them out of the way of the bar if it can.
sub placeCaptions()
    movable = m.video.hasField("captionRenderArea")
    m.video.suppressCaptions = m.panel.open or (m.awake and not movable)
    if not movable then return
    area = {mode: "fullscreen"}
    if m.awake then area = {mode: "override", x: 192, y: 60, width: 1536, height: 660, overridePlacement: true, scaleFonts: "off"}
    m.video.captionRenderArea = area
end sub

' ---------- Speed, picture size and source ----------

function optionsTitle() as string
    if m.canPace then return "Speed & source"
    if m.levels.count() > 1 then return "Quality & source"
    return "Sources"
end function

function speeds() as object
    return [0.5, 0.75, 1, 1.25, 1.5, 2]
end function

function optionColumns() as object
    columns = []
    if m.canPace
        chosen = 2
        for i = 0 to speeds().count() - 1
            if abs(speeds()[i] - m.prefs.speed) < 0.01 then chosen = i
        end for
        columns.push(columnOf("speed", "Speed", 230, ["0.5x", "0.75x", "Normal", "1.25x", "1.5x", "2x"], chosen))
    end if
    if m.levels.count() > 1
        names = ["Auto"]
        for each level in m.levels
            names.push(level.label)
        end for
        columns.push(columnOf("quality", "Quality", 230, names, m.level + 1))
    end if
    items = []
    for i = 0 to m.sources.sources.count() - 1
        source = m.sources.sources[i]
        items.push({key: i.toStr(), title: joined([source.quality, source.provider], "   "), detail: source.detail, note: source.format, chosen: i = m.index})
    end for
    title = "Look for sources again"
    note = ""
    if m.sources.looking then note = "Still looking"
    items.push({key: "again", title: title, detail: "", note: note, chosen: false})
    columns.push({id: "source", title: "Source", width: 780, tall: true, items: items})
    return columns
end function

' It counts from the next time the video resumes.
sub setPace(speed as float)
    if not m.canPace then return
    m.pace = speed
    m.video.playbackSpeed = speed
    if m.video.state <> "playing" then return
    m.holding = true
    m.video.control = "pause"
    m.video.control = "resume"
end sub

sub levelsFound(event as object)
    if not answers(event, m.sizing) then return
    m.sizing = invalid
    m.levels = event.getData().levels
    showButtons()
    renderPanel()
end sub

' A size of its own means starting the video anew, from the same place.
sub pickLevel(level as integer)
    if level = m.level
        closePanel()
        return
    end if
    savePlace()
    halt()
    m.level = level
    showCurtain("Changing the quality")
    startVideo()
end sub

sub listSources()
    drop(m.listing)
    m.listing = ask("sources", {}, "sourcesListed")
end sub

sub sourcesListed(event as object)
    if not answers(event, m.listing) then return
    m.listing = invalid
    m.sources = event.getData()
    if m.showing <> "options" then return
    renderPanel()
    if m.sources.looking then restart(m.lookout)
end sub

sub pickSource(index as integer)
    if index = m.index and m.started
        closePanel()
        return
    end if
    source = m.sources.sources[index]
    savePlace()
    halt()
    m.chosen = true
    m.index = index
    m.level = -1
    m.name = source.provider
    showCurtain("Loading " + joined([source.quality, source.provider], " from "))
    findSource()
end sub

sub lookAgain()
    savePlace()
    halt()
    openPart(m.season, m.episode, m.fresh and not m.played, true, m.place)
end sub
