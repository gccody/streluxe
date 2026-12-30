' Checks components/core/Png.brs. See the README for how to run it.

sub check(ok as boolean, name as string)
    if ok then return
    print "FAIL "; name
    stop
end sub

sub main()
    for each picture in pictures()
        light = lightOf(bytesOf(picture.data))
        check(abs(light - picture.light) < 0.004, picture.name + " is as light as " + light.toStr())
    end for
    checkOthers()
    print "Roku picture tests passed"
end sub

function bytesOf(data as string) as object
    bytes = CreateObject("roByteArray")
    bytes.fromBase64String(data)
    return bytes
end function

' Files it doesn't read, and damaged ones.
sub checkOthers()
    data = pictures()[0].data
    good = bytesOf(data)
    check(isPng(good) and bigNumber(good, 16) = 16 and bigNumber(good, 20) = 8, "width and height")
    deep = bytesOf(data)
    deep[24] = 16
    check(lightOf(deep) = -1, "16 bits a channel")
    interlaced = bytesOf(data)
    interlaced[28] = 1
    check(lightOf(interlaced) = -1, "interlaced")
    check(lightOf(bytesOf(left(data, 200))) = -1, "cut short")
    endless = bytesOf(data)
    endless[33] = 255
    check(lightOf(endless) = -1, "a part with a negative size")
    ' The first bit of the packed data says that this part is the last. Without it another one
    ' should follow, and the search for that has to end.
    unfinished = bytesOf(data)
    unfinished[43] = 0
    check(abs(lightOf(unfinished) - pictures()[0].light) < 0.004, "a last part that is missing")
    check(lightOf(CreateObject("roByteArray")) = -1, "empty")
    check(not isPng(bytesOf("PGh0bWw+Tm90IGZvdW5kLCBub3QgZm91bmQ8L2h0bWw+")), "a page instead of a picture")
end sub

' 16 by 8 pixels each, and how light the visible part is. Between them they have every kind of
' line filter and packing.
function pictures() as object
    return [
        {name: "colour", light: 0.492, data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAIAAAB/FOjAAAABk0lEQVR42gGIAXf+AH+hVb+0W+GtcdWRjaBso1tPpydJmRxcfj9/Y4CiVcC0W+GtcdSQjp5ro1pPpydKmAF/fSo1/wscAC32AjvUAizIAQrVAOL2/8gd/sk2/+Q1/wsbAC71AjvUAizHAQjWAOECANzy4snz0tD72O0F8RMNEDEOKDcJLiQAHgD3/9vy4cj00tD82O4F8RQMETEOKTcJA0AWI+bfDt/2GegTF/wnCxIo+iAX6x/75w/h7vjX/ebfD9/4GOkTF/0nDBMo+h8X6wQA/i/f/QTn/hAJ/+8nANYhAgQnAvUIAgHmAB/Q/hXe/gTo/hAJAO8oAdYjAwMlAvQAf1SaPz6XHUaIKWl1XZVmobdj1b9t4Kh/vX2RfVSbPT6XHUeIKmp0X5Zmo7hj1r9tAX93y8b89uEC1wsGyy8H2D4G9y8CHAr8MuD4Mcb5Gsf89uIC1gwGyzAI2D0F+S4BHAIAJhYaOhQoMggjE/kO7O3yzuvcxvLY2wDmAQ8BJhYaOhMoMgcjEvgN6u3xzerdyPKsSLKhmHwpmQAAAABJRU5ErkJggg=="}
        {name: "colour with alpha", light: 0.982, data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAYAAADwdn+XAAAALUlEQVR42mP8/+uDDQMCHEZi2xIjzsRAIWD8/+vDf1JtRRan2AUs5Ng6zMIAAO8CFUKaq6yrAAAAAElFTkSuQmCC"}
        {name: "grey", light: 0.245, data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAAAAADVHSBLAAAAeElEQVR4nCXGQQqDMBAF0D/JGMFQBakUsvQq3v8MunZhUqmIScZ04eo9ervRmW1ZQu1Gx35mViWTgCtWd4KA+/ra9EmvSpvLq5NoErlBWhOe8CesXuzQN9mvQezA7RH3RLBd/MU9ESkABKA8EvgbTSsWR8nJdNKUP7+qNHfvashjAAAAAElFTkSuQmCC"}
        {name: "grey with alpha", light: 0.078, data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAQAAABaf7ccAAAAFUlEQVR4nGMUYWAQxAeZGAiA4aEAABLtASN8smoBAAAAAElFTkSuQmCC"}
        {name: "a palette", light: 0.615, data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAMAAADHqI+lAAAAD1BMVEUAAAD////IKCgKFFrwyBRrw3oXAAAABHRSTlMA//+Ac5csJQAAACFJREFUeNpjYGBkYmZBItD5jAxofCYGND4zAwshQwgbCgBDdwD+SsSa9QAAAABJRU5ErkJggg=="}
    ]
end function
