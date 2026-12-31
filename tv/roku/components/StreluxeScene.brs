sub init()
    m.top.backgroundUri = ""
    m.top.backgroundColor = "0x000000FF"
    for each id in ["glyphs", "backdrop", "screens", "nav", "boot", "spinner", "pulse", "faded", "toast"]
        m[id] = m.top.findNode(id)
    end for
    m.top.palette = dialogColors()
    m.registry = CreateObject("roRegistrySection", "streluxe.tv.v1")
    m.site = origin(m.registry.read("site"))
    m.token = ""
    if m.site = ""
        m.site = "https://streluxe.gccody2010.workers.dev"
    else if validKey(m.registry.read("session"))
        m.token = m.registry.read("session")
    end if
    m.stack = []
    m.roots = {}
    m.count = 0
    m.page = ""
    m.account = invalid
    m.profile = invalid
    m.booting = true
    m.spinner.turning = true
    m.faded.observeField("fire", "clearBoot")
    m.nav.observeField("selected", "tabChosen")
    m.api = CreateObject("roSGNode", "ApiTask")
    m.global.addField("api", "node", false)
    m.global.api = m.api
    m.api.observeField("ready", "start")
    m.api.observeField("signedOut", "sessionEnded")
    m.api.observeField("notice", "showNotice")
    m.api.observeField("news", "newsCame")
    m.api.control = "RUN"
    m.top.setFocus(true)
end sub

function dialogColors() as object
    colors = CreateObject("roSGNode", "RSGPalette")
    colors.colors = {
        DialogBackgroundColor: "0x1F1F1FFF", DialogItemColor: "0xE50914FF", DialogTextColor: "0xF2F2F2FF"
        DialogFocusColor: "0xFFFFFFFF", DialogFocusItemColor: "0x000000FF", DialogSecondaryTextColor: "0xA3A3A3FF"
        DialogSecondaryItemColor: "0xFFFFFF22", DialogInputFieldColor: "0x3A3A3AFF", DialogKeyboardColor: "0x2B2B2BFF"
        DialogFootprintColor: "0xFFFFFF22", PrimaryTextColor: "0xF2F2F2FF", SecondaryTextColor: "0xA3A3A3FF"
        InputFieldColor: "0x3A3A3AFF", KeyboardColor: "0x2B2B2BFF", FocusColor: "0xFFFFFFFF", FocusItemColor: "0x000000FF"
        PrimaryItemColor: "0xF2F2F2FF", SecondaryItemColor: "0xFFFFFF22"
    }
    return colors
end function

' ---------- Starting and signing in ----------

sub start()
    ask("connect", {site: m.site, token: m.token})
    if m.token = "" then openSignIn("") else openAccount()
end sub

sub openAccount()
    m.account = invalid
    ask("account", {}, "accountReady")
end sub

sub accountReady(event as object)
    result = event.getData()
    if result.status = 401 then return
    if result.status <> 200
        clearScreens()
        push("MessageScreen", {title: "Can't connect", text: troubleText(result.status), site: mid(m.site, 9), buttons: [{id: "retry", text: "Try again", icon: "replay"}, {id: "forget", text: "Sign in again", icon: "user"}]})
        endBoot()
        return
    end if
    m.account = result
    m.registry.write("site", m.site)
    m.registry.write("session", m.token)
    m.registry.flush()
    chooseProfile()
end sub

sub chooseProfile()
    if m.account.profiles.count() > 1 then openProfiles() else openProfile(m.account.profiles[0])
end sub

sub openProfiles()
    clearScreens()
    push("ProfilesScreen", {profiles: m.account.profiles, last: textOr(m.registry.read("profile"))})
    endBoot()
end sub

sub openProfile(profile as object)
    m.profile = profile
    m.nav.profile = profile
    m.registry.write("profile", profile.id)
    m.registry.flush()
    ask("profile", {profile: profile.id})
    clearScreens()
    openRoot("home")
end sub

sub openSignIn(notice as string)
    clearScreens()
    push("SignInScreen", {site: m.site, notice: notice})
    endBoot()
end sub

' The session no longer counts, or the viewer signed out.
sub sessionEnded()
    if m.token = "" then return
    forgetSession()
    openSignIn("Your session has ended. Sign in again to keep watching.")
end sub

sub forgetSession()
    m.registry.delete("session")
    m.registry.delete("profile")
    m.registry.flush()
    m.token = ""
    m.account = invalid
    m.profile = invalid
    ask("connect", {site: m.site, token: ""})
end sub

sub signedOut()
    forgetSession()
    openSignIn("")
end sub

sub endBoot()
    if not m.booting then return
    m.booting = false
    m.glyphs.pace = "pause"
    m.spinner.turning = false
    m.beats = 0
    m.beat = CreateObject("roTimespan")
    m.wait = CreateObject("roTimespan")
    m.boot.observeField("opacity", "checkPulse")
    m.pulse.control = "start"
    m.top.signalBeacon("AppLaunchComplete")
end sub

' A page takes a moment to put itself together, and nothing moves smoothly until that is done. It
' only starts once the splash screen isn't quite opaque any more: what can't be seen isn't drawn.
' So the splash screen stays until a few frames in a row were on time.
sub checkPulse()
    m.beats++
    if m.beat.totalMilliseconds() > 40 then m.beats = 0
    m.beat.mark()
    if m.beats < 5 and m.wait.totalMilliseconds() < 1500 then return
    m.boot.unobserveField("opacity")
    m.pulse.control = "stop"
    m.glyphs.pace = "wait"
    glide(m.boot, "opacity", 0, 0.35)
    m.faded.control = "start"
end sub

' It was only for the start.
sub clearBoot()
    m.top.removeChild(m.boot)
    letGo("boot.opacity")
    m.boot = invalid
    m.spinner = invalid
    m.top.removeChild(m.pulse)
end sub

' ---------- Screens ----------

function topScreen() as dynamic
    return m.stack.peek()
end function

' One of the pages in the navigation bar. They stay in memory, so switching is instant.
sub openRoot(page as string)
    current = topScreen()
    if current <> invalid then hide(current)
    while m.stack.count() > 1
        remove(m.stack.pop())
    end while
    m.stack = []
    m.page = page
    m.nav.active = page
    screen = m.roots[page]
    if screen = invalid
        name = "HomeScreen"
        args = {page: page}
        if page = "list"
            name = "GridScreen"
            args = {page: "list"}
        end if
        screen = create(name, args)
        m.roots[page] = screen
    end if
    m.stack.push(screen)
    reveal(screen)
end sub

' With "instead" the screen on show doesn't stay below the new one.
sub push(name as string, args as object, instead = false as boolean)
    current = topScreen()
    if current <> invalid then hide(current)
    if instead then remove(m.stack.pop())
    ' Going from title to title to title piles up screens. Drop the oldest ones in between.
    if m.stack.count() > 7
        remove(m.stack[1])
        m.stack.delete(1)
    end if
    screen = create(name, args)
    m.stack.push(screen)
    reveal(screen)
end sub

sub pop()
    if m.stack.count() < 2 then return
    gone = m.stack.pop()
    hide(gone)
    remove(gone)
    reveal(topScreen())
end sub

function create(name as string, args as object) as object
    screen = m.screens.createChild(name)
    m.count++
    screen.id = "screen" + m.count.toStr()
    screen.opacity = 0
    ' Otherwise it couldn't take the focus back from something inside it.
    screen.focusable = true
    screen.observeFieldScoped("say", "heard")
    screen.observeFieldScoped("scenery", "sceneryChanged")
    screen.observeFieldScoped("navigation", "navigationChanged")
    screen.args = args
    return screen
end function

sub reveal(screen as object)
    screen.visible = true
    glide(screen, "opacity", 1, 0.22)
    showNavigation(screen.navigation)
    if screen.scenery <> invalid then m.backdrop.view = screen.scenery
    screen.callFunc("enter")
    if m.page <> "" and m.stack.count() = 1 then ask("refresh", {})
end sub

sub hide(screen as object)
    screen.callFunc("leave")
    screen.visible = false
    screen.opacity = 0
end sub

sub remove(screen as object)
    letGo(screen.id + ".opacity")
    m.screens.removeChild(screen)
end sub

' Forgets how something moved that is about to go.
sub letGo(key as string)
    if m.motions[key] = invalid then return
    m.top.removeChild(m.motions[key])
    m.motions.delete(key)
end sub

sub clearScreens()
    current = topScreen()
    if current <> invalid then hide(current)
    for each screen in m.stack
        if m.roots[m.page] = invalid or not m.roots[m.page].isSameNode(screen) then remove(screen)
    end for
    for each page in m.roots
        remove(m.roots[page])
    end for
    m.stack = []
    m.roots = {}
    m.page = ""
end sub

sub sceneryChanged(event as object)
    if event.getRoSGNode().isSameNode(topScreen()) then m.backdrop.view = event.getData()
end sub

sub navigationChanged(event as object)
    if event.getRoSGNode().isSameNode(topScreen()) then showNavigation(event.getData())
end sub

sub showNavigation(shown as boolean)
    if shown
        glide(m.nav, "opacity", 1, 0.3)
        glide(m.nav, "translation", [0, 0], 0.35)
    else
        glide(m.nav, "opacity", 0, 0.2)
        glide(m.nav, "translation", [0, -60], 0.35)
    end if
end sub

' ---------- What screens ask for ----------

sub heard(event as object)
    message = event.getData()
    go = message.go
    if go = "ready"
        endBoot()
    else if go = "open"
        push(message.screen, message.args, message.instead = true)
    else if go = "play"
        push("PlayerScreen", message)
    else if go = "back"
        pop()
    else if go = "home"
        openRoot("home")
    else if go = "toast"
        m.toast.message = message.text
    else if go = "profile"
        openProfile(message.profile)
    else if go = "profiles"
        ' On top of the settings, so that Back returns there.
        push("ProfilesScreen", {profiles: m.account.profiles, last: m.profile.id})
    else if go = "signedIn"
        m.site = message.site
        m.token = message.token
        ask("connect", {site: m.site, token: m.token})
        openAccount()
    else if go = "signedOut"
        signedOut()
    else if go = "retry"
        openAccount()
    end if
end sub

sub showNotice()
    m.toast.message = m.api.notice
end sub

' The screensaver has gone, so someone is back. Meanwhile they may have used their phone.
sub returned()
    ask("refresh", {})
end sub

sub newsCame(event as object)
    if m.profile = invalid then return
    m.account.profiles = event.getData().profiles
    for each profile in m.account.profiles
        if profile.id = m.profile.id
            m.profile = profile
            m.nav.profile = profile
            topScreen().callFunc("refresh")
            return
        end if
    end for
    ' This one has been removed.
    chooseProfile()
end sub

sub tabChosen()
    chosen = m.nav.selected
    if chosen = "search"
        push("SearchScreen", {})
    else if chosen = "profile"
        push("SettingsScreen", {account: m.account, profile: m.profile, site: m.site})
    else if chosen = m.page
        topScreen().callFunc("enter")
    else
        openRoot(chosen)
    end if
end sub

' ---------- Keys the screens left ----------

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "back" then return goBack()
    screen = topScreen()
    if m.booting or screen = invalid then return true
    if key = "options" and m.profile <> invalid
        if screen.subtype() <> "SearchScreen" then push("SearchScreen", {})
        return true
    end if
    if m.nav.hasFocus()
        if key = "down"
            click("navsingle")
            chosen = m.nav.current
            if chosen = m.page or chosen = "search" or chosen = "profile" then screen.callFunc("enter") else openRoot(chosen)
        end if
        return true
    end if
    if key = "up" and screen.navigation
        click("navsingle")
        screen.callFunc("leave")
        m.nav.setFocus(true)
        return true
    end if
    return false
end function

' Spoken commands for the player. Roku handles what this doesn't.
function obey(command as object) as string
    screen = topScreen()
    if screen = invalid or screen.subtype() <> "PlayerScreen" then return "unhandled"
    return screen.callFunc("obey", command)
end function

function goBack() as boolean
    screen = topScreen()
    if screen = invalid or m.booting then return false
    if not m.nav.hasFocus() and screen.callFunc("goBack") then return true
    if m.stack.count() > 1
        pop()
    else if m.page <> "" and m.page <> "home"
        openRoot("home")
    else
        confirmExit()
    end if
    return true
end function

sub confirmExit()
    dialog = CreateObject("roSGNode", "StandardMessageDialog")
    dialog.title = "Leave Streluxe?"
    dialog.message = ["Your place is saved."]
    dialog.buttons = ["Leave", "Stay"]
    dialog.observeField("buttonSelected", "exitAnswered")
    m.top.dialog = dialog
end sub

sub exitAnswered(event as object)
    leaving = event.getData() = 0
    m.top.dialog.close = true
    if leaving then m.top.exit = true
end sub

' Same words as the screens use; see Screen.brs.
function troubleText(status as integer) as string
    if status = 0 then return "Can't reach Streluxe. Check your connection and try again."
    return "Something went wrong at Streluxe. Try again in a moment."
end function
