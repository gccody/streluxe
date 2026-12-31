sub main()
    m.failures = 0
    check(languageCode("eng") = "en" and languageCode("en-US") = "en" and languageCode("Spanish") = "es", "one code for a language")
    check(languageCode("") = "" and languageCode("Commentary") = "", "no language")
    check(languageName("spa") = "Spanish" and languageName("xx") = "", "names")
    names = trackNames([{label: "eng", language: "eng"}, {label: "", language: "spa"}, {label: "English", language: "en"}, {label: "audio_3", language: ""}, {label: "Director's commentary", language: "eng"}])
    check(names[0] = "English" and names[1] = "Spanish" and names[2] = "English 2" and names[3] = "Track 4" and names[4] = "Director's commentary", "what tracks are called: " + names.join(", "))
    tracks = [{label: "French", language: "fre"}, {label: "English", language: "eng"}, {label: "English SDH", language: "eng"}]
    check(closestTrack(tracks, {label: "English SDH", language: "en"}) = 2, "the very same track")
    check(closestTrack(tracks, {label: "", language: "en_US"}) = 1, "the same language")
    check(closestTrack(tracks, {label: "German", language: "de"}) = -1 and closestTrack(tracks, invalid) = -1 and closestTrack([], tracks[0]) = -1, "nothing that fits")
    if m.failures > 0 then end
    print "Languages: all checks passed"
end sub

sub check(passed as boolean, name as string)
    if passed then return
    m.failures++
    print "FAILED: "; name
end sub
