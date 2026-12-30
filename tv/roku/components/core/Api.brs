' How a screen talks to the data thread (ApiTask). "handler" is a function of the calling
' component; it gets an event whose getRoSGNode() is the request and getData() the answer:
' {status, ...}, where status is the HTTP status, or 0 when nothing came back in time.

function ask(action as string, params as object, handler = "" as string) as object
    if m.serial = invalid then m.serial = rnd(1000000) * 1000
    m.serial++
    request = CreateObject("roSGNode", "ApiRequest")
    request.serial = m.serial
    if handler <> "" then request.observeFieldScoped("response", handler)
    m.global.api.request = {node: request, serial: m.serial, action: action, params: params}
    return request
end function

' Forgets a request: its answer is ignored and its transfer stopped.
sub drop(request as dynamic)
    if request = invalid then return
    request.unobserveFieldScoped("response")
    m.global.api.cancel = request.serial
end sub

' Whether an answer belongs to the latest request rather than one that was replaced.
function answers(event as object, request as dynamic) as boolean
    return request <> invalid and request.isSameNode(event.getRoSGNode())
end function

function imageUrl(path as string, size as string) as string
    if left(path, 1) <> "/" then return ""
    return "https://image.tmdb.org/t/p/" + size + path
end function
