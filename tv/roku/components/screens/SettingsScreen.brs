sub init()
    for each id in ["menu", "hint", "face", "name", "facts"]
        m[id] = m.top.findNode(id)
    end for
    m.top.findNode("heading").font = typeface("title")
    m.hint.font = typeface("body")
    m.facts.font = typeface("body")
    m.prefs = {autoplayNext: true, bestQuality: false}
    m.menu.observeFieldScoped("focused", "explain")
    m.menu.observeFieldScoped("itemSelected", "chosen")
    setScenery("glow", "")
end sub

sub enter()
    args = m.top.args
    m.face.profile = args.profile
    face = "title"
    if len(args.profile.name) > 14 then face = "heading"
    letter(m.name, capitals(args.profile.name), face)
    facts = "Signed in as " + args.account.name + chr(10) + mid(args.site, 9) + chr(10) + "Version " + CreateObject("roAppInfo").getVersion()
    if args.account.child then facts += chr(10) + "Child access: only approved titles can play."
    letter(m.facts, facts, "body")
    listChoices()
    m.menu.setFocus(true)
    ask("prefs", {}, "prefsReady")
end sub

sub prefsReady(event as object)
    for each name in m.prefs
        m.prefs[name] = event.getData()[name]
    end for
    listChoices()
end sub

sub listChoices()
    items = [
        {key: "autoplayNext", icon: "next", title: "Play the next episode", note: onOrOff("autoplayNext")}
        {key: "bestQuality", icon: "star", title: "Prefer highest quality", note: onOrOff("bestQuality")}
        {key: "signOut", icon: "signOut", title: "Sign out of this Roku", note: ""}
    ]
    if m.top.args.account.profiles.count() > 1 then items.unshift({key: "profiles", icon: "user", title: "Switch profile", note: ""})
    m.hint.translation = [124, 250 + 96 * items.count() + 24]
    if m.menu.content = invalid
        m.menu.callFunc("load", items)
    else
        for i = 0 to items.count() - 1
            m.menu.content.getChild(i).setFields(items[i])
        end for
    end if
end sub

function onOrOff(name as string) as string
    if m.prefs[name] then return "On"
    return "Off"
end function

sub explain()
    line = m.menu.focused
    if line = invalid then return
    hints = {
        profiles: "Each profile has its own list, history and suggestions."
        autoplayNext: "Goes on by itself when an episode ends."
        bestQuality: "Waits for all sources and tries the highest resolution first. Leave this off for a faster start."
        signOut: "Your list and history stay in your account."
    }
    m.hint.text = hints[line.key]
end sub

sub chosen(event as object)
    line = m.menu.content.getChild(event.getData())
    if line.key = "profiles"
        tell({go: "profiles"})
    else if line.key = "signOut"
        confirmSignOut()
    else
        m.prefs[line.key] = not m.prefs[line.key]
        ask("setPref", {name: line.key, value: m.prefs[line.key]})
        listChoices()
    end if
end sub

sub confirmSignOut()
    dialog = CreateObject("roSGNode", "StandardMessageDialog")
    dialog.title = "Sign out?"
    dialog.message = ["You need your phone or your sign-in key to come back."]
    dialog.buttons = ["Sign out", "Stay signed in"]
    dialog.observeFieldScoped("buttonSelected", "signOutAnswered")
    m.top.getScene().dialog = dialog
end sub

sub signOutAnswered(event as object)
    leaving = event.getData() = 0
    event.getRoSGNode().close = true
    if not leaving then return
    m.hint.text = "Signing out"
    m.request = ask("logout", {}, "signedOut")
end sub

' Whatever the site says, this Roku forgets the session.
sub signedOut()
    tell({go: "signedOut"})
end sub
