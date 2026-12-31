' Languages, and the sound and caption tracks named after them. The rules are those of
' shared/languages.ts and src/player/tracks.ts: a choice made here counts there, and the other
' way around. A track is {label, language}, and either can say nothing of use.

' The names, each with its codes. The first code is the one everything is compared by.
function languageLines() as object
    return [
        "Afrikaans=af,afr;Albanian=sq,sqi,alb;Amharic=am,amh;Arabic=ar,ara;Armenian=hy,hye,arm;Azerbaijani=az,aze;Basque=eu,eus,baq;Belarusian=be,bel"
        "Bengali=bn,ben;Bosnian=bs,bos;Bulgarian=bg,bul;Burmese=my,mya,bur;Catalan=ca,cat;Chinese=zh,zho,chi;Cantonese=yue;Croatian=hr,hrv"
        "Czech=cs,ces,cze;Danish=da,dan;Dutch=nl,nld,dut;English=en,eng;Estonian=et,est;Filipino=fil;Tagalog=tl,tgl;Finnish=fi,fin;French=fr,fra,fre"
        "Galician=gl,glg;Georgian=ka,kat,geo;German=de,deu,ger;Greek=el,ell,gre;Gujarati=gu,guj;Hebrew=he,heb,iw;Hindi=hi,hin;Hungarian=hu,hun"
        "Icelandic=is,isl,ice;Indonesian=id,ind;Irish=ga,gle;Italian=it,ita;Japanese=ja,jpn;Kannada=kn,kan;Kazakh=kk,kaz;Khmer=km,khm;Korean=ko,kor"
        "Lao=lo,lao;Latin=la,lat;Latvian=lv,lav;Lithuanian=lt,lit;Macedonian=mk,mkd,mac;Malay=ms,msa,may;Malayalam=ml,mal;Marathi=mr,mar"
        "Mongolian=mn,mon;Nepali=ne,nep;Norwegian=no,nor;Norwegian Bokmål=nb,nob;Norwegian Nynorsk=nn,nno;Persian=fa,fas,per;Polish=pl,pol"
        "Portuguese=pt,por;Punjabi=pa,pan;Romanian=ro,ron,rum;Russian=ru,rus;Serbian=sr,srp;Sinhala=si,sin;Slovak=sk,slk,slo;Slovenian=sl,slv"
        "Somali=so,som;Spanish=es,spa;Swahili=sw,swa;Swedish=sv,swe;Tamil=ta,tam;Telugu=te,tel;Thai=th,tha;Turkish=tr,tur;Ukrainian=uk,ukr"
        "Urdu=ur,urd;Uzbek=uz,uzb;Vietnamese=vi,vie;Welsh=cy,cym,wel;Zulu=zu,zul"
    ]
end function

' {codes: every way to write a language -> its code, names: code -> name}. Made once for each
' component or thread that asks.
function languageTable() as object
    if m.languages = invalid
        codes = {}
        names = {}
        for each line in languageLines()
            for each entry in line.split(";")
                parts = entry.split("=")
                known = parts[1].split(",")
                names[known[0]] = parts[0]
                codes[lcase(parts[0])] = known[0]
                for each code in known
                    codes[code] = known[0]
                end for
            end for
        end for
        codes.append({"español": "es", "espanol": "es", "castellano": "es", "latino": "es", "português": "pt", "deutsch": "de", "français": "fr", "italiano": "it"})
        codes.append({"türkçe": "tr", "日本語": "ja", "русский": "ru", "العربية": "ar", "中文": "zh", "pob": "pt", "spl": "es"})
        m.languages = {codes: codes, names: names}
    end if
    return m.languages
end function

' "en" for "eng", "en-US", "en_US", "English" and "English (US)"; nothing for what is no language.
function languageCode(value as dynamic) as string
    codes = languageTable().codes
    name = CreateObject("roRegex", "\s*\([^)]*\)$", "").replace(lcase(textOr(value).trim()), "")
    if codes[name] <> invalid then return codes[name]
    base = CreateObject("roRegex", "[-_].*$", "").replace(name, "")
    return textOr(codes[base])
end function

function languageName(value as dynamic) as string
    return textOr(languageTable().names[languageCode(value)])
end function

' A track's own name, unless that is no name at all, such as "audio_1", "Track 2" or "und".
function nameOfTrack(label as string, language as string) as string
    text = label.trim()
    empty = CreateObject("roRegex", "^(?:audio|sound|sub(?:title)?s?|captions?|text|track|stream|group|default|unknown|und|aac|[\d\W_])*$", "i")
    code = CreateObject("roRegex", "^[a-z]{2,3}(?:[-_]\w+)*$", "")
    if not empty.isMatch(text) and not code.isMatch(text) then return text
    if languageName(text) <> "" then return languageName(text)
    return languageName(language)
end function

' What to call each of the tracks. No two get the same name.
function trackNames(tracks as object) as object
    seen = {}
    names = []
    for each track in tracks
        name = nameOfTrack(track.label, track.language)
        if name = "" then name = "Track " + (names.count() + 1).toStr()
        if seen[name] = invalid then seen[name] = 0
        seen[name]++
        if seen[name] > 1 then name += " " + seen[name].toStr()
        names.push(name)
    end for
    return names
end function

' One word for every way to write a track's language, for comparing.
function languageOfTrack(track as object) as string
    for each code in [languageCode(track.language), languageCode(track.label)]
        if code <> "" then return code
    end for
    name = nameOfTrack(track.label, "")
    if name <> "" then return name
    return track.label
end function

' The place of the track in the language that was picked before, and if possible of the very
' same one; -1 without any.
function closestTrack(tracks as object, wanted as dynamic) as integer
    if type(wanted) <> "roAssociativeArray" then return -1
    taste = {label: textOr(wanted.label), language: textOr(wanted.language)}
    language = languageOfTrack(taste)
    if language = "" then return -1
    result = -1
    best = 0
    for i = 0 to tracks.count() - 1
        if languageOfTrack(tracks[i]) = language
            fit = 1
            if tracks[i].language = taste.language then fit = 2
            if tracks[i].label = taste.label then fit = 3
            if fit > best
                best = fit
                result = i
            end if
        end if
    end for
    return result
end function

' What there is to say about a source: its label, and the languages that leaves out.
function sourceDetail(stream as object) as string
    label = textOr(stream.label)
    parts = label.split(" · ")
    suffix = parts[parts.count() - 1]
    named = {}
    if suffix <> label or not CreateObject("roRegex", "^[a-z]{2,3}$", "i").isMatch(suffix)
        suffix = CreateObject("roRegex", " audio(?: available)?$", "i").replace(suffix, "")
        separator = CreateObject("roRegex", "\s*[/,+]\s*", "")
        for each word in separator.split(suffix)
            named[languageCode(word)] = true
        end for
    end if
    others = []
    if type(stream.audioLanguages) = "roArray"
        for each value in stream.audioLanguages
            code = languageCode(value)
            if code <> "" and named[code] = invalid
                named[code] = true
                others.push(languageName(code))
            end if
        end for
    end if
    return joined([label, joined(others, " / ")], " · ")
end function
