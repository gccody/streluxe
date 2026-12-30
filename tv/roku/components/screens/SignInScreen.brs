sub init()
    for each id in ["status", "buttons", "site", "pass", "qr", "code", "bar", "clock", "spinner", "poll", "tick"]
        m[id] = m.top.findNode(id)
    end for
    m.top.findNode("wordmark").font = typeface("heading")
    m.top.findNode("title").font = typeface("display")
    for each number in ["1", "2", "3"]
        m.top.findNode("number" + number).font = typeface("strong")
        m.top.findNode("step" + number).font = typeface("strong")
    end for
    m.status.font = typeface("strong")
    m.site.font = typeface("body")
    m.code.font = typeface("title")
    m.clock.font = typeface("body")
    m.buttons.observeFieldScoped("selected", "chosen")
    m.poll.observeFieldScoped("fire", "askPhone")
    m.tick.observeFieldScoped("fire", "countDown")
    m.qr.observeFieldScoped("loadStatus", "fitCode")
    m.clockwork = CreateObject("roTimespan")
    m.address = ""
    m.renewals = 0
    m.failures = 0
    setScenery("glow", "")
end sub

sub enter()
    if m.address = ""
        showSite(m.top.args.site)
        m.status.text = m.top.args.notice
        newCode()
    end if
    m.buttons.setFocus(true)
end sub

sub leave()
    m.poll.control = "stop"
    m.tick.control = "stop"
    drop(m.request)
    m.request = invalid
end sub

sub showSite(site as string)
    m.address = site
    m.site.text = mid(site, 9)
end sub

sub showButtons(first = invalid as dynamic)
    buttons = [{id: "key", text: "Use a sign-in key", icon: "user"}, {id: "site", text: "Change site", icon: "globe"}]
    if first <> invalid then buttons.unshift(first)
    m.buttons.buttons = buttons
    if first <> invalid then m.buttons.current = first.id
end sub

' ---------- With a phone ----------

sub newCode()
    leave()
    glide(m.pass, "opacity", 0, 0.2)
    m.spinner.turning = true
    showButtons()
    m.request = ask("pairStart", {}, "codeReady")
end sub

sub codeReady(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    m.spinner.turning = false
    result = event.getData()
    if result.status <> 200
        if result.status = 429
            stopCodes("Too many sign-in requests. Try again in three minutes.")
        else
            stopCodes("Can't reach this site. Check the address and your connection.")
        end if
        return
    end if
    m.qr.uri = result.image
    m.code.text = left(result.code, 5) + "  " + mid(result.code, 6)
    m.life = result.seconds
    m.failures = 0
    m.clockwork.mark()
    countDown()
    glide(m.pass, "opacity", 1, 0.3)
    restart(m.tick)
    restart(m.poll)
end sub

' As large as its panel allows. The site draws every square of the code six pixels wide, and a
' whole number of pixels for each keeps them sharp.
sub fitCode()
    if m.qr.loadStatus <> "ready" or m.qr.bitmapWidth < 1 then return
    squares = m.qr.bitmapWidth / 6
    size = int(squares * int(580 / squares))
    if size < 200 then size = 540
    m.qr.width = size
    m.qr.height = size
    m.qr.translation = [int((580 - size) / 2), int((580 - size) / 2)]
end sub

sub countDown()
    rest = m.life - m.clockwork.totalSeconds()
    if rest <= 0
        renew()
        return
    end if
    seconds = (rest mod 60).toStr()
    if len(seconds) = 1 then seconds = "0" + seconds
    m.clock.text = "New code in " + (rest \ 60).toStr() + ":" + seconds
    m.bar.width = 580 * rest / m.life
end sub

' Nobody may be watching. A handful of codes is enough before the viewer has to ask.
sub renew()
    m.renewals++
    if m.renewals < 5
        newCode()
    else
        glide(m.pass, "opacity", 0, 0.2)
        stopCodes("The code has expired.")
    end if
end sub

sub stopCodes(reason as string)
    leave()
    m.status.text = reason
    showButtons({id: "again", text: "Get a new code", icon: "replay"})
end sub

sub askPhone()
    m.request = ask("pairPoll", {}, "phoneAnswered")
end sub

sub phoneAnswered(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    result = event.getData()
    if result.status = 200 and result.token <> ""
        enterAccount(result.token)
    else if result.status = 200 and not result.pending
        stopCodes("The site did not start a secure session. Try again.")
    else if result.status = 410
        renew()
    else
        ' One lost answer is nothing to worry about.
        if result.status = 200 then m.failures = 0 else m.failures++
        if m.failures = 4 then m.status.text = "Can't reach the site right now. Still trying."
        if m.failures = 0 and left(m.status.text, 11) = "Can't reach" then m.status.text = ""
        restart(m.poll)
    end if
end sub

sub enterAccount(token as string)
    leave()
    dialog = m.top.getScene().dialog
    if dialog <> invalid then dialog.close = true
    glide(m.pass, "opacity", 0, 0.2)
    m.status.text = "Signing you in"
    m.spinner.turning = true
    tell({go: "signedIn", site: m.address, token: token})
end sub

' ---------- With a key, or somewhere else ----------

sub chosen()
    pressed = m.buttons.selected
    if pressed = "again"
        m.renewals = 0
        m.status.text = ""
        newCode()
    else if pressed = "key"
        dialog = keyboardDialog("Sign-in key", "It has 43 characters. The Roku app on your phone can type it for you.", "", ["Sign in", "Cancel"], "keyEntered")
        dialog.textEditBox.secureMode = true
        dialog.keyboardDomain = "password"
    else if pressed = "site"
        keyboardDialog("Change site", "The address of the Streluxe site you have an account at.", mid(m.address, 9), ["OK", "Cancel"], "siteEntered")
    end if
end sub

function keyboardDialog(title as string, message as string, text as string, buttons as object, handler as string) as object
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.title = title
    dialog.message = [message]
    dialog.buttons = buttons
    dialog.text = text
    dialog.observeFieldScoped("buttonSelected", handler)
    m.top.getScene().dialog = dialog
    return dialog
end function

sub keyEntered(event as object)
    dialog = event.getRoSGNode()
    value = dialog.text.trim()
    if event.getData() = 0 and not validKey(value)
        ' The key itself shows only as dots, too many to count.
        wrong = "A sign-in key has 43 characters. This one has " + len(value).toStr() + "."
        if len(value) = 43 then wrong = "A sign-in key has only letters, digits, dashes and underscores."
        dialog.message = [wrong]
        return
    end if
    dialog.text = ""
    dialog.close = true
    if event.getData() <> 0 then return
    leave()
    glide(m.pass, "opacity", 0, 0.2)
    m.status.text = "Signing you in"
    m.spinner.turning = true
    m.request = ask("login", {secret: value}, "keyAnswered")
end sub

sub keyAnswered(event as object)
    if not answers(event, m.request) then return
    m.request = invalid
    result = event.getData()
    if result.status = 200 and result.token <> ""
        enterAccount(result.token)
        return
    end if
    m.renewals = 0
    newCode()
    m.status.text = "That key doesn't work at this site."
    if result.status = 0 then m.status.text = troubleText(0)
    if result.status = 429 then m.status.text = "Too many tries. Wait a few minutes, then try again."
end sub

sub siteEntered(event as object)
    dialog = event.getRoSGNode()
    value = dialog.text.trim()
    if left(lcase(value), 4) <> "http" then value = "https://" + value
    site = origin(value)
    if event.getData() = 0 and site = ""
        dialog.message = ["Enter an address such as watch.example.com."]
        return
    end if
    dialog.close = true
    if event.getData() <> 0 or site = m.address then return
    showSite(site)
    m.status.text = ""
    m.renewals = 0
    ask("connect", {site: site, token: ""})
    newCode()
end sub
