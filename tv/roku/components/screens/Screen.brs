' Screens replace the ones of these they need.

sub enter()
    m.top.setFocus(true)
end sub

sub leave()
end sub

sub refresh()
end sub

function goBack() as boolean
    return false
end function

sub tell(message as object)
    m.top.say = message
end sub

' Plays a title: a certain episode, or whatever comes next for the viewer when that's 0.
sub play(item as object, season = 0 as integer, episode = 0 as integer, fresh = false as boolean)
    if season = 0 and episode = 0
        season = item.season
        episode = item.episode
    end if
    tell({go: "play", title: item, season: season, episode: episode, fresh: fresh})
end sub

' Someone moved on to a card. If they stay there, the page behind it is fetched ahead.
sub glance(card as object)
    if m.glanceTimer = invalid
        m.glanceTimer = m.top.createChild("Timer")
        m.glanceTimer.duration = 0.8
        m.glanceTimer.observeFieldScoped("fire", "lookAhead")
    end if
    m.glanced = card.key
    restart(m.glanceTimer)
end sub

sub lookAhead()
    ask("glance", {key: m.glanced})
end sub

sub setScenery(mode as string, path as string, following = "" as string)
    m.top.scenery = {mode: mode, path: path, next: following}
end sub

' The widest picture a title has. A poster fills the screen badly, but its colours still glow.
function artOf(item as object) as string
    if item.backdropPath <> "" then return item.backdropPath
    return item.posterPath
end function

' What to say when an answer isn't what it should be.
function troubleText(status as integer) as string
    if status = 0 then return "Can't reach Streluxe. Check your connection and try again."
    if status = 403 then return "This profile can't open that. A parent can approve it on the website."
    if status = 404 then return "This isn't available any more."
    return "Something went wrong at Streluxe. Try again in a moment."
end function
