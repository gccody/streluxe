sub init()
    m.top.backgroundUri = ""
    m.top.backgroundColor = "0x000000FF"
    for each id in ["tabs", "homeTab", "searchTab", "accountTab", "underline", "hero", "meta", "headline", "summary", "catalog", "menu", "status", "watchdog"]
        m[id] = m.top.findNode(id)
    end for
    m.headline.font.size = 56
    m.menu.observeField("itemSelected", "chooseOption")
    m.catalog.observeField("rowItemFocused", "preview")
    m.catalog.observeField("rowItemSelected", "chooseTitle")
    m.watchdog.observeField("fire", "sourceFailed")
    m.checkpoint = m.top.findNode("checkpoint")
    m.checkpoint.observeField("fire", "saveCheckpoint")
    m.pairTimer = m.top.findNode("pairTimer")
    m.pairTimer.observeField("fire", "pollPair")
    m.qr = m.top.findNode("qr")
    m.nav = [m.homeTab, m.searchTab, m.accountTab]
    m.inTabs = false
    m.tab = 0
    m.query = ""
    m.rows = []
    m.registry = CreateObject("roRegistrySection", "streluxe.tv.v1")
    m.site = origin(m.registry.read("site"))
    m.token = ""
    if m.site = ""
        m.site = "https://streluxe.gccody2010.workers.dev"
    else
        saved = m.registry.read("session")
        if validKey(saved) then m.token = saved
    end if
    welcome()
    if m.token <> "" then request("me", "/api/account/me", "Checking your session...")
end sub

sub menuPage(page as string, eyebrow as string, heading as string, info as string, options as object)
    m.inTabs = false
    m.page = page
    m.catalog.visible = false
    m.menu.visible = true
    m.tabs.visible = (m.account <> invalid)
    m.meta.text = eyebrow
    m.headline.text = heading
    m.summary.text = info
    m.status.text = ""
    content = CreateObject("roSGNode", "ContentNode")
    for each optionText in options
        content.createChild("ContentNode").title = optionText
    end for
    m.menu.content = content
    m.menu.jumpToItem = 0
    m.menu.setFocus(true)
    paintTabs()
end sub

sub pollPair()
    if m.page <> "pair" then return
    request("pair-poll", "/api/account/pair-poll", "Waiting for approval on your phone...", {proof: m.proof})
end sub

sub welcome()
    m.pairTimer.control = "stop"
    m.proof = ""
    m.qr.visible = false
    m.qr.uri = ""
    m.hero.uri = "pkg:/images/splash_fhd.png"
    if m.token <> ""
        menuPage("retry", "ACCOUNT", "Reconnect", m.site, ["Try again", "Forget session on this Roku"])
    else
        menuPage("signIn", "WATCH ON ROKU", "Sign in", "Use the Streluxe app on your phone or enter your 43-character sign-in key.", ["Sign in with your phone", "Enter sign-in key", "Change site"])
        m.status.text = m.site
    end if
end sub

sub forget()
    m.registry.delete("session")
    m.registry.flush()
    m.token = ""
    m.profile = invalid
    m.profiles = invalid
    m.queuedEdit = invalid
    m.saving = invalid
    m.historyRows = []
    m.account = invalid
    m.query = ""
    m.rows = []
    m.item = invalid
    m.pendingQuery = ""
    m.sources = []
    m.source = invalid
    m.catalog.content = invalid
    m.tab = 0
    welcome()
end sub

sub showAccount()
    m.tab = 2
    m.hero.uri = "pkg:/images/splash_fhd.png"
    info = m.site
    if m.account.kids <> invalid then info += chr(10) + "Child access is on. Only approved titles can play."
    options = ["Sign out", "Forget session on this Roku", "Return to browsing"]
    if m.profiles <> invalid and m.profiles.count() > 1 then options.push("Switch profile")
    menuPage("account", "SIGNED IN AS", m.account.name, info, options)
end sub

sub keyboard(mode as string, prompt as string, initial as string)
    m.inputMode = mode
    dialog = CreateObject("roSGNode", "KeyboardDialog")
    dialog.title = prompt
    dialog.buttons = ["OK", "Cancel"]
    dialog.text = initial
    dialog.keyboard.textEditBox.secureMode = (mode = "key")
    dialog.observeField("buttonSelected", "submitted")
    m.top.dialog = dialog
end sub

sub submitted()
    dialog = m.top.dialog
    value = dialog.text.trim()
    chosen = dialog.buttonSelected
    dialog.text = ""
    dialog.close = true
    if chosen <> 0 then return
    if m.inputMode = "site"
        site = origin(value)
        if site = ""
            m.status.text = "Enter an HTTPS address without a path, such as https://watch.example.com"
            return
        end if
        m.site = site
        m.registry.write("site", site)
        m.registry.flush()
        welcome()
    else if m.inputMode = "key"
        if not validKey(value)
            m.status.text = "Enter all 43 characters of your sign-in key."
            return
        end if
        request("login", "/api/account/login", "Signing in...", {secret: value})
    else if value <> ""
        m.pendingQuery = left(value, 100)
        request("search", "/api/search?q=", "Searching...")
    end if
end sub

sub request(action as string, path as string, message as string, body = invalid as dynamic)
    m.status.text = message
    m.top.setFocus(true)
    m.task = CreateObject("roSGNode", "ApiTask")
    m.task.request = {action: action, site: m.site, token: m.token, path: path, body: body, query: m.pendingQuery, item: m.item, season: m.season, episode: m.episode}
    m.action = action
    m.task.observeField("response", "onResponse")
    m.task.control = "RUN"
end sub

sub onResponse(event as object)
    if m.task = invalid or not m.task.isSameNode(event.getRoSGNode()) then return
    result = event.getData()
    m.task = invalid
    action = m.action
    m.status.text = ""
    data = result.data
    if action = "pair-start" or action = "pair-poll"
        if result.status <> 200 or type(data) <> "roAssociativeArray"
            welcome()
            m.status.text = "Code expired or unavailable. Try again."
            return
        end if
        if action = "pair-start"
            m.proof = data.proof
            m.hero.uri = ""
            m.qr.uri = textOr(result.imageUri)
            m.qr.visible = true
            code = left(data.code, 5) + " " + mid(data.code, 6)
            menuPage("pair", "SIGN IN WITH YOUR PHONE", code, "In Streluxe, open Settings and choose Sign in a TV or browser. Scan or enter the code within three minutes.", ["Cancel"])
        end if
        if action = "pair-start" or data.pending = true
            m.status.text = "Waiting for approval on your phone..."
            m.menu.setFocus(true)
            m.pairTimer.control = "start"
            return
        end if
        action = "login"
    end if
    if result.status = 401
        forget()
        m.status.text = "Session expired. Sign in again."
        if action = "login" then m.status.text = "Check your site and sign-in key."
        return
    end if
    if result.status <> 200 or type(data) <> "roAssociativeArray"
        restoreFocus()
        m.status.text = "Could not reach Streluxe. Check your connection and try again."
        if result.status = 403 then m.status.text = "Playback unavailable. Check approved titles on the website."
        if action = "grant" and result.status <> 403 then nextSource()
        return
    end if
    if action = "login"
        if result.token = ""
            welcome()
            m.status.text = "The site did not return a secure session."
            return
        end if
        m.token = result.token
        welcome()
        request("me", "/api/account/me", "Loading your account...")
    else if action = "me"
        if textOr(data.id) = "" or textOr(data.name) = ""
            welcome()
            m.status.text = "Could not read this account."
            return
        end if
        m.account = data
        m.registry.write("site", m.site)
        m.registry.write("session", m.token)
        m.registry.flush()
        showAccount()
        loadHome()
    else if action = "history"
        historyLoaded(data)
    else if action = "resume"
        m.resumeAt = numberOrZero(data.position)
        m.manual = data.markers
        request("watch", "", "Finding a playable source...")
    else if action = "logout"
        forget()
    else if action = "home" or action = "search"
        query = ""
        if action = "search" then query = m.pendingQuery
        rows = shelves(data, query)
        if rows.count() = 0 and (action = "search" or m.historyRows.count() = 0)
            restoreFocus()
            m.status.text = "No titles found. Try another search."
            return
        end if
        m.query = query
        if action = "home"
            m.rows = []
            m.rows.append(m.historyRows)
            m.rows.append(rows)
        else
            m.rows = rows
        end if
        fillCatalog()
    else if action = "detail"
        today = CreateObject("roDateTime")
        today.toLocalTime()
        m.seasons = availableSeasons(data, left(today.toISOString(), 10))
        for each part in m.seasons
            if part.season = m.item.resumeSeason and numberOrZero(m.item.resumeEpisode) > 0 and numberOrZero(m.item.resumeEpisode) <= part.episodes
                m.season = part.season
                m.episode = m.item.resumeEpisode
                startWatch()
                return
            end if
        end for
        if m.seasons.count() = 0
            restoreFocus()
            m.status.text = "No episodes have aired yet."
        else
            showSeasons()
        end if
    else if action = "watch"
        m.sources = playable(data)
        m.sourceIndex = -1
        nextSource()
    else if action = "grant"
        if validGrant(data, m.site, m.source.format, CreateObject("roDateTime").asSeconds())
            playVideo(data.url)
        else
            nextSource()
        end if
    else
        restoreFocus()
    end if
end sub

function artwork(item as object, size as string) as string
    path = textOr(item.backdropPath, textOr(item.posterPath))
    if left(path, 1) <> "/" then return "pkg:/images/splash_hd.png"
    return "https://image.tmdb.org/t/p/" + size + path
end function

sub fillCatalog()
    content = CreateObject("roSGNode", "ContentNode")
    for each row in m.rows
        shelf = content.createChild("ContentNode")
        shelf.title = row.title
        for each item in row.items
            tile = shelf.createChild("ContentNode")
            tile.title = item.title
            tile.hdPosterUrl = artwork(item, "w500")
        end for
    end for
    m.catalog.content = content
    m.catalog.jumpToRowItem = [0, 0]
    browse()
end sub

sub browse()
    if m.rows.count() = 0
        loadHome()
        return
    end if
    m.page = "catalog"
    m.tabs.visible = true
    m.menu.visible = false
    m.catalog.visible = true
    restoreFocus()
end sub

sub preview()
    if m.page <> "catalog" or m.rows.count() = 0 then return
    positionIndex = m.catalog.rowItemFocused
    if positionIndex.count() < 2 or positionIndex[0] < 0 or positionIndex[1] < 0 then positionIndex = [0, 0]
    if positionIndex[0] >= m.rows.count() or positionIndex[1] >= m.rows[positionIndex[0]].items.count() then return
    m.item = m.rows[positionIndex[0]].items[positionIndex[1]]
    m.hero.uri = artwork(m.item, "w780")
    m.headline.text = m.item.title
    m.summary.text = textOr(m.item.overview)
    m.meta.text = "MOVIE"
    if m.item.mediaType = "tv" then m.meta.text = "SERIES"
    if textOr(m.item.year) <> "" then m.meta.text += "    /    " + m.item.year
    if m.item.resumeEpisode <> invalid then m.meta.text += "    /    S" + m.item.resumeSeason.toStr() + " E" + m.item.resumeEpisode.toStr()
    if numberOrZero(m.item.resumePosition) > 0 then m.meta.text += "    /    Resume at " + int(m.item.resumePosition / 60).toStr() + " min"
    if m.task = invalid then m.status.text = "OK   Select          Options   Search          Back   Menu"
end sub

sub chooseTitle()
    m.seasonIndex = 0
    m.season = 0
    m.episode = 0
    if m.item.mediaType = "tv"
        request("detail", "/api/title/tv/" + m.item.id.toStr(), "Loading episodes...")
    else
        startWatch()
    end if
end sub

sub showSeasons()
    options = []
    for each part in m.seasons
        countText = part.episodes.toStr() + " episodes"
        if part.episodes = 1 then countText = "1 episode"
        options.push("Season " + part.season.toStr() + "     /     " + countText)
    end for
    menuPage("seasons", "CHOOSE A SEASON", m.item.title, textOr(m.item.overview), options)
    m.menu.jumpToItem = m.seasonIndex
end sub

sub chooseOption()
    index = m.menu.itemSelected
    if m.page = "pair"
        welcome()
    else if m.page = "signIn"
        if index = 0
            request("pair-start", "/api/account/pair-start", "Getting a code...", {device: "Roku"})
        else if index = 1
            keyboard("key", "Sign in to " + m.site, "")
        else
            keyboard("site", "Streluxe site", m.site)
        end if
    else if m.page = "retry"
        if index = 0 then request("me", "/api/account/me", "Checking your session...") else forget()
    else if m.page = "profiles"
        m.profile = m.profiles[index].id
        m.rows = []
        m.catalog.content = invalid
        loadHome()
    else if m.page = "account"
        if index = 0
            request("logout", "/api/account/logout", "Signing out...", {account: m.account.id})
        else if index = 1
            forget()
        else if index = 3
            chooseProfile()
        else
            browse()
        end if
    else if m.page = "seasons"
        m.seasonIndex = index
        part = m.seasons[index]
        m.season = part.season
        options = []
        for n = 1 to part.episodes
            options.push("Episode " + n.toStr())
        end for
        menuPage("episodes", "SEASON " + m.season.toStr(), m.item.title, textOr(m.item.overview), options)
    else if m.page = "episodes"
        m.episode = index + 1
        startWatch()
    end if
end sub

sub restoreFocus()
    m.inTabs = false
    if m.page = "catalog"
        m.tab = 0
        if m.query <> "" then m.tab = 1
        m.catalog.setFocus(true)
        preview()
    else
        m.menu.setFocus(true)
    end if
    paintTabs()
end sub

sub paintTabs()
    for i = 0 to 2
        m.nav[i].color = "0xA7AAB3FF"
    end for
    m.nav[m.tab].color = "0xFFFFFFFF"
    m.underline.visible = m.inTabs
    m.underline.translation = [184 * m.tab, 48]
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if m.video <> invalid
        if key = "down" and m.skipButton.visible
            m.skipButton.visible = false
            m.video.setFocus(true)
            return true
        end if
        if key <> "back" then return false
        leaveVideo()
        return true
    end if
    if m.page = "pair" and (key = "back" or key = "OK")
        if m.task <> invalid
            m.task.unobserveField("response")
            m.task.control = "STOP"
            m.task = invalid
        end if
        welcome()
        return true
    end if
    if m.task <> invalid
        if key = "back" and m.action <> "logout"
            m.task.unobserveField("response")
            m.task.control = "STOP"
            m.task = invalid
            m.status.text = ""
            restoreFocus()
        end if
        return true
    end if
    if m.account = invalid then return false
    if m.profile = invalid and m.page = "account" then return false
    if m.page = "profiles"
        if key = "back" then showAccount()
        return key = "back"
    end if
    if key = "options"
        keyboard("search", "Find a movie or series", m.query)
    else if m.inTabs
        if key = "back" then return false
        if key = "left" then m.tab = (m.tab + 2) mod 3
        if key = "right" then m.tab = (m.tab + 1) mod 3
        paintTabs()
        if key = "down"
            restoreFocus()
        else if key = "OK"
            if m.tab = 0
                loadHome()
            else if m.tab = 1
                keyboard("search", "Find a movie or series", m.query)
            else
                m.inTabs = false
                showAccount()
            end if
        end if
    else if key = "back" and m.page = "episodes"
        showSeasons()
    else if key = "back" and (m.page = "seasons" or m.page = "account")
        browse()
    else if key = "back" or key = "up"
        m.top.setFocus(true)
        m.inTabs = true
        paintTabs()
    else if key = "play" and m.page = "catalog"
        chooseTitle()
    else
        return false
    end if
    return true
end function
