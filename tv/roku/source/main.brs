sub Main()
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    ' What the viewer just did: the name of the sound that goes with it, or nothing when a list
    ' has made its own.
    shared = screen.getGlobalNode()
    shared.addField("stir", "string", true)
    shared.observeField("stir", port)
    sounds = {}
    for each name in ["navsingle", "select"]
        sounds[name] = CreateObject("roAudioResource", name)
    end for
    scene = screen.createScene("StreluxeScene")
    if scene = invalid then return
    screen.show()
    scene.observeField("exit", port)
    ' Voice commands. Roku does the usual ones itself; the scene gets to hear them first.
    voice = CreateObject("roInput")
    voice.setMessagePort(port)
    voice.enableTransportEvents()
    device = CreateObject("roDeviceInfo")
    device.setMessagePort(port)
    device.enableScreensaverExitedEvent(true)
    while true
        msg = wait(0, port)
        if type(msg) = "roSGScreenEvent" and msg.isScreenClosed() then return
        if type(msg) = "roSGNodeEvent"
            if msg.getField() = "exit" then return
            sound = sounds[msg.getData()]
            if sound <> invalid then sound.trigger(50)
        end if
        if type(msg) = "roDeviceInfoEvent" and msg.isStatusMessage() and msg.getInfo().exitedScreensaver = true then scene.callFunc("returned")
        if type(msg) = "roInputEvent"
            command = msg.getInfo()
            if command.type = "transport" then voice.eventResponse({id: command.id, status: scene.callFunc("obey", command.command)})
        end if
    end while
end sub
