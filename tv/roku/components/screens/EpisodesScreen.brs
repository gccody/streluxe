sub init()
    m.heading = m.top.findNode("heading")
    m.board = m.top.findNode("board")
    m.played = false
    m.board.observeFieldScoped("chosen", "playEpisode")
end sub

sub enter()
    args = m.top.args
    if m.board.view = invalid
        letter(m.heading, capitals(args.title.title), "title")
        setScenery("glow", artOf(args.title))
        m.board.view = {key: args.title.key, seasons: args.seasons, season: args.season, episode: args.episode}
    else
        m.board.callFunc("reload", m.played)
    end if
    m.played = false
    m.board.callFunc("takeFocus")
end sub

sub playEpisode()
    episode = m.board.chosen
    if episode.state = "upcoming"
        tell({go: "toast", text: "This episode hasn't aired yet"})
    else
        m.played = true
        play(m.top.args.title, episode.season, episode.episode)
    end if
end sub
