' Signing in, and what the viewer has saved: their list, history, searches and preferences.
' Runs on the data thread.

sub connectSite(call as object)
    connect(call.params.site, call.params.token)
    answer(call, {status: 200})
end sub

' Starts over with nothing in memory, for another site or another account.
sub connect(site as string, token as string)
    for each id in m.jobs
        hangUp(m.jobs[id])
    end for
    m.jobs = {}
    ' The idle ones go too: they still carry the session cookie, which is for one site only.
    m.lines = []
    m.site = site
    m.token = token
    m.proof = ""
    m.account = invalid
    m.refreshed = 0
    m.fields = {}
    m.profile = ""
    m.viewer = invalid
    m.outbox = []
    m.edits = 0
    m.sending = false
    m.saves = []
    m.newest = {}
    m.serial = 0
    m.saving = false
    m.later = []
    m.lookups = []
    m.playing = invalid
    m.catalog = invalid
    m.featured = []
    m.catalogAge = 0
    m.loadingCatalog = false
    m.waiting = []
    m.shared = {}
    m.titles = {}
    m.details = {}
    m.kept = []
    m.pages = {}
end sub

' ---------- Signing in ----------

sub startPairing(call as object)
    fetch({call: call, path: "/api/account/pair-start", body: {device: "Roku"}, done: pairingStarted})
end sub

sub pairingStarted(job as object)
    if job.status <> 200 or textOr(job.data.proof) = "" or textOr(job.data.code) = ""
        answer(job.call, {status: job.status, code: ""})
        return
    end if
    ' The proof stays on this thread: whoever has it can collect the session.
    m.proof = job.data.proof
    image = ""
    bytes = CreateObject("roByteArray")
    bytes.fromBase64String(textOr(job.data.image))
    ' Each code needs its own URI, or the Poster shows the last one from its cache.
    path = "tmp:/pair-" + rnd(100000000).toStr() + ".png"
    if bytes.count() > 0 and bytes.writeFile(path) then image = path
    seconds = amount(job.data.expires) - CreateObject("roDateTime").asSeconds()
    if seconds < 30 or seconds > 180 then seconds = 180
    answer(job.call, {status: 200, code: job.data.code, image: image, seconds: seconds})
end sub

sub pollPairing(call as object)
    fetch({call: call, path: "/api/account/pair-poll", body: {proof: m.proof}, done: pairingPolled})
end sub

sub pairingPolled(job as object)
    token = ""
    waiting = false
    if job.status = 200
        waiting = job.data.pending = true
        if not waiting then token = readSession(job.headers)
    end if
    answer(job.call, {status: job.status, pending: waiting, token: token})
end sub

sub signIn(call as object)
    fetch({call: call, path: "/api/account/login", body: {secret: call.params.secret}, done: signedIn})
end sub

sub signedIn(job as object)
    token = ""
    if job.status = 200 then token = readSession(job.headers)
    answer(job.call, {status: job.status, token: token})
end sub

sub signOut(call as object)
    if m.account = invalid
        answer(call, {status: 200})
        return
    end if
    fetch({call: call, path: "/api/account/logout", body: {account: m.account.id}, done: passStatus, seconds: 10})
end sub

sub passStatus(job as object)
    answer(job.call, {status: job.status})
end sub

' ---------- The account ----------

' Everything the first page needs, all at once.
sub openAccount(call as object)
    call.left = 2
    call.status = 200
    m.refreshed = m.clock.totalMilliseconds()
    fetch({call: call, path: "/api/account/me", done: accountRead})
    fetch({call: call, path: "/api/account/data", done: savedRead})
    loadCatalog()
end sub

sub accountRead(job as object)
    if job.status = 200 and (textOr(job.data.id) = "" or textOr(job.data.name) = "") then job.status = 0
    if job.status = 200 then m.account = job.data
    accountOpened(job)
end sub

sub savedRead(job as object)
    if job.status = 200 then acceptRows(job.data)
    accountOpened(job)
end sub

sub accountOpened(job as object)
    call = job.call
    call.left--
    if job.status <> 200 and call.status <> 401 then call.status = job.status
    if call.left > 0 then return
    if call.status <> 200
        answer(call, {status: call.status})
    else
        answer(call, {status: 200, name: m.account.name, child: childProfile() <> "", profiles: profileList()})
    end if
end sub

' With parental controls on, the only profile this account may use until a parent unlocks it.
function childProfile() as string
    if m.account = invalid or amount(m.account.adult) <> 0 then return ""
    return textOr(m.account.kids)
end function

function profileList() as object
    result = []
    child = childProfile()
    if m.fields["profiles"] <> invalid and type(m.fields["profiles"].value) = "roArray"
        for each profile in m.fields["profiles"].value
            if type(profile) = "roAssociativeArray" and textOr(profile.id) <> "" and textOr(profile.name) <> ""
                gel = textOr(profile.gel)
                if not contains(["amber", "fire", "pink", "violet", "blue", "steel", "moss"], gel) then gel = "amber"
                if child = "" or child = profile.id then result.push({id: profile.id, name: profile.name, gel: gel})
            end if
        end for
    end if
    if result.count() = 0
        if child = "" then child = "main"
        result.push({id: child, name: "Me", gel: "amber"})
    end if
    return result
end function

sub chooseProfile(call as object)
    m.profile = call.params.profile
    changed()
    answer(call, {status: 200})
end sub

' Catches up with changes made on a phone or the website, and with a new catalog. This is asked
' for whenever one of the main pages comes into view, which can be often.
sub refreshAccount(call as object)
    now = m.clock.totalMilliseconds()
    if m.account = invalid or now - m.refreshed < 15000 then return
    ' What is still on its way out would come back the way it was before.
    if m.outbox.count() > 0 or m.saves.count() > 0 or m.saving
        postpone(3, refreshAccount, call)
        return
    end if
    m.refreshed = now
    fetch({path: "/api/account/data", edits: m.edits, done: accountRefreshed})
    if m.catalog <> invalid and now - m.catalogAge > 1800000 then loadCatalog()
end sub

sub accountRefreshed(job as object)
    ' The viewer changed something in the meantime, which this answer doesn't know about.
    if job.status <> 200 or job.edits <> m.edits then return
    if not acceptRows(job.data) then return
    changed()
    announce()
end sub

' The page on show should ask again.
sub announce()
    m.top.news = {profiles: profileList()}
end sub

' Takes over the saved rows. Says whether any of them is new.
function acceptRows(data as object) as boolean
    fresh = false
    if type(data.rows) <> "roArray" then return false
    for each row in data.rows
        field = textOr(row.field)
        known = m.fields[field]
        if field <> "" and (known = invalid or known.revision <> row.revision)
            m.fields[field] = {value: parseJson(textOr(row.value, "null")), revision: row.revision}
            fresh = true
        end if
    end for
    return fresh
end function

' What pages show has changed: they ask again when they next appear.
sub changed()
    m.viewer = invalid
    m.revision++
end sub

' ---------- What the profile has saved ----------

function fieldName(name as string) as string
    if m.profile = "main" or m.profile = "" then return name
    return m.profile + ":" + name
end function

function saved(name as string) as dynamic
    row = m.fields[fieldName(name)]
    if row = invalid then return invalid
    return row.value
end function

function dictionary(value as dynamic) as object
    if type(value) = "roAssociativeArray" then return value
    return {}
end function

' The saved rows in the shape Catalog.brs works with.
function savedView() as object
    if m.viewer = invalid
        view = {list: titlesIn(saved("my-list")), history: dictionary(saved("progress")), ratings: dictionary(saved("ratings")), prefs: dictionary(saved("prefs")), collections: {}, saved: {}}
        library = dictionary(saved("library"))
        for each id in library
            if type(library[id]) = "roAssociativeArray" then view.collections[id] = library[id]
        end for
        for each item in view.list
            view.saved[titleKey(item)] = true
        end for
        remember(view.list)
        for each key in view.history
            record = view.history[key]
            if type(record) = "roAssociativeArray" and isTitle(record.item) then remember([record.item])
        end for
        m.viewer = view
    end if
    m.viewer.now = milliseconds()
    return m.viewer
end function

sub toggleList(call as object)
    key = call.params.key
    item = m.titles[key]
    if item = invalid
        answer(call, {status: 404})
        return
    end if
    adding = not savedView().saved.doesExist(key)
    makeChange({name: "my-list", kind: "list", key: key, item: summaryOf(item), adding: adding})
    answer(call, {status: 200, saved: adding})
end sub

sub readPrefs(call as object)
    prefs = savedView().prefs
    answer(call, {status: 200, autoplayNext: prefs.autoplayNext <> false, bestQuality: prefs.bestQuality = true})
end sub

sub setPref(call as object)
    makeChange({name: "prefs", kind: "pref", key: call.params.name, value: call.params.value})
    answer(call, {status: 200})
end sub

sub addSearch(call as object)
    query = call.params.query.trim()
    if len(query) >= 2 then makeChange({name: "searches", kind: "search", key: query})
    answer(call, {status: 200})
end sub

' Takes a title out of Continue Watching.
sub forgetTitle(call as object)
    makeChange({name: "progress", kind: "forget", key: call.params.key})
    answer(call, {status: 200})
end sub

' Makes a change here at once and sends it after the ones before it.
sub makeChange(change as object)
    change.field = fieldName(change.name)
    change.tries = 0
    redo(change)
    changed()
    m.edits++
    m.outbox.push(change)
    sendChange()
end sub

' Makes one change to the saved value as it is now.
sub redo(change as object)
    row = m.fields[change.field]
    if row = invalid
        row = {value: invalid, revision: 0}
        m.fields[change.field] = row
    end if
    if change.kind = "list"
        list = []
        if change.adding then list.push(change.item)
        for each item in titlesIn(row.value)
            if titleKey(item) <> change.key then list.push(item)
        end for
        row.value = list
    else if change.kind = "search"
        list = [change.key]
        if type(row.value) = "roArray"
            for each query in row.value
                if textOr(query) <> "" and lcase(query) <> lcase(change.key) and list.count() < 8 then list.push(query)
            end for
        end if
        row.value = list
    else
        row.value = dictionary(row.value)
        if change.kind = "forget" then row.value.delete(change.key) else row.value[change.key] = change.value
    end if
end sub

sub sendChange()
    if m.sending or m.outbox.count() = 0 or m.account = invalid then return
    m.sending = true
    change = m.outbox[0]
    row = m.fields[change.field]
    fetch({path: "/api/account/data", body: {account: m.account.id, field: change.field, value: row.value, revision: row.revision}, done: changeSent})
end sub

sub changeSent(job as object)
    m.sending = false
    if m.outbox.count() = 0 then return
    change = m.outbox[0]
    if job.status = 200
        m.fields[change.field].revision = numberOrZero(job.data.revision)
        m.outbox.shift()
        sendChange()
    else if (job.status = 409 or job.status = 0) and change.tries < 3
        ' It changed elsewhere, or the answer got lost. Read what's there now and redo the change on top.
        change.tries++
        m.sending = true
        fetch({path: "/api/account/data", done: rereadForChanges})
    else
        dropChanges()
    end if
end sub

sub rereadForChanges(job as object)
    m.sending = false
    if job.status <> 200
        dropChanges()
        return
    end if
    m.fields = {}
    acceptRows(job.data)
    for each change in m.outbox
        redo(change)
    end for
    changed()
    sendChange()
end sub

sub dropChanges()
    m.outbox = []
    m.top.notice = "Couldn't save that. Check your connection."
    ' Show what is really saved again.
    m.sending = true
    fetch({path: "/api/account/data", done: changesDropped})
end sub

sub changesDropped(job as object)
    m.sending = false
    if job.status = 200
        m.fields = {}
        acceptRows(job.data)
        for each change in m.outbox
            redo(change)
        end for
        changed()
    end if
    sendChange()
end sub

' Only what a card needs. Keys are quoted because the server reads their capitals.
function summaryOf(item as object) as object
    return {
        "id": item.id, "mediaType": item.mediaType, "title": item.title, "overview": textOr(item.overview)
        "posterPath": orNull(item.posterPath), "backdropPath": orNull(item.backdropPath), "year": orNull(item.year)
        "voteAverage": amount(item.voteAverage), "genres": wholeGenres(item)
    }
end function

function orNull(value as dynamic) as dynamic
    if textOr(value) = "" then return invalid
    return value
end function
