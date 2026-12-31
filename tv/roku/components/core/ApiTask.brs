' The channel's only background thread. It talks to Streluxe and keeps the account and the
' catalog in memory, so that a screen never walks through JSON and rarely waits for something
' it has shown before. Screens send it an ApiRequest (see Api.brs).
'
' Account.brs handles signing in and what the viewer has saved, Browse.brs pages, titles and
' search, and Watch.brs playback. This file starts, finishes and gives up on transfers.

sub init()
    m.top.functionName = "serve"
end sub

sub serve()
    m.port = CreateObject("roMessagePort")
    m.top.observeField("request", m.port)
    m.top.observeField("cancel", m.port)
    m.clock = CreateObject("roTimespan")
    m.clock.mark()
    m.revision = 0
    m.jobs = {}
    m.lines = []
    m.later = []
    m.logos = {}
    m.actions = {
        connect: connectSite, account: openAccount, refresh: refreshAccount, profile: chooseProfile
        pairStart: startPairing, pairPoll: pollPairing, login: signIn, logout: signOut
        toggleList: toggleList, prefs: readPrefs, setPref: setPref, addSearch: addSearch, forget: forgetTitle
        page: openPage, title: openTitle, season: openSeason, list: openList, glance: glanceAt
        search: searchTitles, suggestions: suggestTitles, logo: fetchLogo
        prepare: preparePlayback, grant: openSource, revoke: closeSource, warm: warmUp
        save: savePosition, segments: findSegments
        sources: listSources, levels: findLevels, ideas: findIdeas
    }
    connect("", "")
    m.top.ready = true
    while true
        ' Wake up now and then while something is under way, to give up on it in time, and
        ' exactly when a postponed task is due.
        pause = 0
        if m.jobs.count() > 0 then pause = 500
        for each entry in m.later
            rest = cint(entry.at - m.clock.totalMilliseconds())
            if rest < 1 then rest = 1
            if pause = 0 or rest < pause then pause = rest
        end for
        message = wait(pause, m.port)
        if type(message) = "roUrlEvent"
            transferDone(message)
        else if type(message) = "roSGNodeEvent"
            if message.getField() = "cancel" then abandon(message.getData()) else begin(message.getData())
        end if
        giveUp()
        catchUp()
    end while
end sub

sub begin(request as object)
    action = m.actions[request.action]
    if action <> invalid then action({node: request.node, serial: request.serial, params: request.params})
end sub

sub answer(call as dynamic, response as object)
    if call <> invalid and call.gone <> true then call.node.response = response
end sub

' Starts a request to the site: {path, done, call?, body?, seconds?, text?}. "done" runs on this
' thread with the same job once it has a status (0 when nothing came back) and data,
' which is {text} for something that isn't JSON.
sub fetch(job as object)
    headers = {}
    if m.token <> "" then headers["Cookie"] = "__Host-session=" + m.token
    job.pool = "get"
    if job.body <> invalid
        job.pool = "post"
        headers["Origin"] = m.site
        headers["Content-Type"] = "application/json"
    end if
    launch(job, m.site + job.path, headers)
end sub

' The same for another host. These never carry the session cookie.
sub fetchElsewhere(job as object, url as string)
    job.pool = "elsewhere"
    launch(job, url, {})
end sub

sub launch(job as object, url as string, headers as object)
    line = freeLine(job.pool)
    job.line = line
    transfer = line.transfer
    transfer.setUrl(url)
    transfer.setHeaders(headers)
    limit = 20
    if job.seconds <> invalid then limit = job.seconds
    job.deadline = m.clock.totalMilliseconds() + limit * 1000
    if job.file <> invalid
        started = transfer.asyncGetToFile(job.file)
    else if job.body <> invalid
        started = transfer.asyncPostFromString(formatJson(job.body))
    else
        started = transfer.asyncGetToString()
    end if
    if started
        m.jobs[line.id] = job
    else
        hangUp(job)
        settle(job, 0, invalid)
    end if
end sub

' A transfer that isn't busy, or a new one. Reusing them keeps their connections open, which
' saves a handshake each time.
function freeLine(pool as string) as object
    for each line in m.lines
        if line.pool = pool and not line.busy
            line.busy = true
            return line
        end if
    end for
    transfer = CreateObject("roUrlTransfer")
    transfer.setMessagePort(m.port)
    transfer.setCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.enableEncodings(true)
    line = {id: transfer.getIdentity().toStr(), transfer: transfer, pool: pool, busy: true}
    m.lines.push(line)
    return line
end function

' Stops a transfer for good. Its answer may already be waiting at the port, and would be
' taken for the answer to whatever used it next.
sub hangUp(job as object)
    job.line.transfer.asyncCancel()
    for i = 0 to m.lines.count() - 1
        if m.lines[i].id = job.line.id
            m.lines.delete(i)
            return
        end if
    end for
end sub

sub transferDone(message as object)
    id = message.getSourceIdentity().toStr()
    job = m.jobs[id]
    if job = invalid then return
    m.jobs.delete(id)
    job.line.busy = false
    status = message.getResponseCode()
    if status < 0 then status = 0
    data = invalid
    if status = 200 and job.file = invalid
        if job.text = true then data = {text: message.getString()} else data = parseJson(message.getString())
        if type(data) <> "roAssociativeArray" then status = 0
    end if
    job.headers = message.getResponseHeadersArray()
    settle(job, status, data)
end sub

sub settle(job as object, status as integer, data as dynamic)
    job.status = status
    job.data = data
    if job.call <> invalid and job.call.gone = true then return
    ' A sign-in that no longer counts. The scene takes it from here.
    if status = 401 and job.pool <> "elsewhere" and m.token <> "" then m.top.signedOut = true
    done = job.done
    done(job)
end sub

sub giveUp()
    now = m.clock.totalMilliseconds()
    late = []
    for each id in m.jobs
        if now > m.jobs[id].deadline then late.push(id)
    end for
    for each id in late
        job = m.jobs[id]
        m.jobs.delete(id)
        hangUp(job)
        settle(job, 0, invalid)
    end for
end sub

' Runs a function of this thread after a while.
sub postpone(seconds as float, task as function, value = invalid as dynamic)
    m.later.push({at: m.clock.totalMilliseconds() + seconds * 1000, task: task, value: value})
end sub

sub catchUp()
    now = m.clock.totalMilliseconds()
    due = []
    for i = m.later.count() - 1 to 0 step -1
        if now >= m.later[i].at
            due.unshift(m.later[i])
            m.later.delete(i)
        end if
    end for
    for each entry in due
        task = entry.task
        if entry.value = invalid then task() else task(entry.value)
    end for
end sub

' The screen lost interest.
sub abandon(serial as integer)
    for each id in m.jobs.keys()
        job = m.jobs[id]
        if job.call <> invalid and job.call.serial = serial
            job.call.gone = true
            m.jobs.delete(id)
            hangUp(job)
        end if
    end for
    for each call in m.waiting
        if call.serial = serial then call.gone = true
    end for
    for each name in m.shared
        for each call in m.shared[name]
            if call.serial = serial then call.gone = true
        end for
    end for
    for each entry in m.later
        if type(entry.value) = "roAssociativeArray" and entry.value.serial = serial then entry.value.gone = true
    end for
end sub

' Several calls can wait for one transfer, by a name for what it brings. Adds a call to them
' and tells whether the transfer still has to be started. "sharers" returns them all, once.
function share(name as string, call as dynamic) as boolean
    first = m.shared[name] = invalid
    if first then m.shared[name] = []
    if call <> invalid then m.shared[name].push(call)
    return first
end function

function sharers(name as string) as object
    calls = m.shared[name]
    m.shared.delete(name)
    if calls = invalid then return []
    return calls
end function

function milliseconds() as longinteger
    now = CreateObject("roDateTime")
    whole& = now.asSeconds()
    return whole& * 1000 + now.getMilliseconds()
end function
