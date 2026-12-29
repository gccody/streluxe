sub init()
    m.top.functionName = "fetch"
end sub

sub fetch()
    req = m.top.request
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.setMessagePort(port)
    transfer.setCertificatesFile("common:/certs/ca-bundle.crt")
    path = req.path
    if req.action = "search" then path += transfer.escape(req.query)
    if req.action = "watch" then path = watchPath(req.item, req.season, req.episode, transfer)
    transfer.setUrl(req.site + path)
    transfer.enableEncodings(true)
    if req.token <> "" then transfer.addHeader("Cookie", "__Host-session=" + req.token)
    if req.body <> invalid
        transfer.addHeader("Origin", req.site)
        transfer.addHeader("Content-Type", "application/json")
        started = transfer.asyncPostFromString(formatJson(req.body))
    else
        started = transfer.asyncGetToString()
    end if
    result = { status: 0, data: invalid, token: "" }
    if started
        deadline = 45000
        if req.action = "segments" then deadline = 7000
        msg = wait(deadline, port)
        if type(msg) = "roUrlEvent"
            result.status = msg.getResponseCode()
            if result.status = 200
                result.data = parseJson(msg.getString())
                if req.action = "pair-start" and type(result.data) = "roAssociativeArray"
                    bytes = CreateObject("roByteArray")
                    bytes.fromBase64String(textOr(result.data.image))
                    ' Each code needs its own URI so Poster cannot show a cached QR.
                    path = "tmp:/pair-" + rnd(10000000).toStr() + ".png"
                    if bytes.count() > 0 and bytes.writeFile(path) then result.imageUri = path
                end if
                if req.action = "login" or req.action = "pair-poll" then result.token = readSession(msg.getResponseHeadersArray())
            end if
        else
            transfer.asyncCancel()
        end if
    end if
    m.top.response = result
end sub
