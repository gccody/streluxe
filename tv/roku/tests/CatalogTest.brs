' Checks components/core/Catalog.brs. See the README for how to run it.

sub check(ok as boolean, name as string)
    if ok then return
    print "FAIL "; name
    stop
end sub

sub main()
    checkTitles()
    checkHistory()
    checkResume()
    checkProgress()
    checkSimilar()
    checkRows()
    checkGenres()
    print "Roku catalog tests passed"
end sub

function film(id as integer, title as string, genres as object, vote = 7.5 as float) as object
    return {"id": id, "title": title, "mediaType": "movie", "genres": genres, "voteAverage": vote, "backdropPath": "/b.jpg", "posterPath": "/p.jpg", "overview": "Text"}
end function

function series(id as integer, title as string, genres as object) as object
    item = film(id, title, genres)
    item["mediaType"] = "tv"
    return item
end function

function nobody() as object
    return {list: [], history: {}, ratings: {}, collections: {}, prefs: {}, now: 1800000000000&}
end function

function idsOf(items as object) as string
    ids = []
    for each item in items
        ids.push(item.id.toStr())
    end for
    return ids.join(" ")
end function

function rowNames(rows as object) as string
    names = []
    for each row in rows
        names.push(row.id)
    end for
    return names.join(" ")
end function

sub checkTitles()
    check(not isTitle({id: 0, title: "None", mediaType: "tv"}) and not isTitle({id: 1, title: "Person", mediaType: "person"}) and not isTitle("text"), "broken titles")
    rows = catalogRows({rows: [{id: "empty", items: []}, {id: "one", title: "One", items: [film(1, "A", []), {id: 0}]}, invalid]})
    check(rows.count() = 1 and rows[0].items.count() = 1, "broken rows")
    check(catalogRows({error: "No"}).count() = 0, "no rows")
end sub

sub checkHistory()
    ' Milliseconds since 1970 don't fit in an ordinary integer.
    history = {}
    order = [3, 1, 4, 2, 5]
    for each id in order
        history["movie:" + id.toStr()] = {item: film(id, "Film", []), updatedAt: 1799990000000& + id * 1000, season: invalid, episode: invalid, parts: {film: {position: 100, duration: 6000, done: false}}, seasons: []}
    end for
    ids = []
    for each entry in recentRecords(history)
        ids.push(entry.record.item)
    end for
    check(idsOf(ids) = "5 4 3 2 1", "the latest comes first")
    tied = byScore([{score: 70, item: film(1, "A", [])}, {score: 82.5, item: film(2, "B", [])}, {score: 70, item: film(3, "C", [])}])
    check(idsOf(tied) = "2 1 3", "equal scores keep their order")
end sub

sub checkResume()
    check(isFinished(5700, 6000) and not isFinished(5600, 6000), "finished film")
    record = {item: series(1, "Show", []), season: 1, episode: 2, seasons: [{number: 2, episodes: 4}, {number: 1, episodes: 3}], parts: {}}
    record.parts["1x2"] = {position: 700, duration: 1500, done: false}
    point = resumePoint(record)
    check(point.episode = 2 and point.position = 700, "in the middle of an episode")
    record.parts["1x2"].done = true
    check(resumePoint(record).episode = 3 and resumePoint(record).position = 0, "next episode")
    record.parts["1x3"] = {position: 90, duration: 1500, done: false}
    check(resumePoint(record).position = 90, "next episode has begun")
    record.episode = 3
    record.parts["1x3"].done = true
    check(resumePoint(record).season = 2 and resumePoint(record).episode = 1, "next season")
    record.season = 2
    record.episode = 4
    record.parts["2x4"] = {position: 1500, duration: 1500, done: true}
    check(resumePoint(record) = invalid, "nothing left")
end sub

sub checkProgress()
    history = {}
    edit = {item: series(1, "Show", []), season: 1, episode: 1, position: 12, duration: 1500, seasons: [{number: 1, episodes: 3}], updatedAt: 5}
    applyProgress(history, edit)
    check(history.count() = 0, "a glance doesn't count")
    edit.position = 400
    applyProgress(history, edit)
    check(resumePoint(history["tv:1"]).position = 400, "place saved")
    edit.position = 10
    applyProgress(history, edit)
    check(resumePoint(history["tv:1"]).position = 10, "started over")
    edit.position = 1490
    applyProgress(history, edit)
    check(resumePoint(history["tv:1"]).episode = 2, "on to the next one")
end sub

sub checkSimilar()
    items = [film(1, "Dune", ["Sci-Fi"]), film(2, "Dune: Part Two", ["Sci-Fi"]), film(3, "Arrival", ["Sci-Fi"]), film(4, "Notting Hill", ["Romance"]), series(5, "Dune: Prophecy", ["Sci-Fi & Fantasy"])]
    close = similarTo(items[0], items, nobody(), 10)
    check(close[0].id = 2 and not contains([idsOf(close)], "4"), "the same series first")
    check(idsOf(similarTo(items[0], items, nobody(), 1)) = "2", "no more than asked for")
    viewer = nobody()
    viewer.ratings = {"movie:2": {item: items[1], rating: "down"}}
    check(similarTo(items[0], items, viewer, 10)[0].id <> 2, "without what the viewer dislikes")
end sub

sub checkRows()
    popular = []
    comedies = []
    for i = 1 to 12
        popular.push(film(i, "Film " + i.toStr(), ["Action"], 8))
        comedies.push(series(i, "Series " + i.toStr(), ["Comedy"]))
    end for
    catalog = catalogRows({rows: [{id: "trending", title: "Trending", ranked: true, items: popular}, {id: "new", title: "New", items: comedies}, {id: "my-list", title: "Theirs", items: comedies}]})
    check(rankOf(catalog, "movie:10") = 10 and rankOf(catalog, "movie:11") = 0, "rank")
    check(featuredTitles(catalog, "tv").count() = 5 and featuredTitles(catalog, "tv")[0].mediaType = "tv", "featured")
    rows = homeRows(catalog, nobody())
    check(rowNames(rows) = "trending new genre-action genre-comedy", "rows for someone new: " + rowNames(rows))
    check(rows[0].style = "ranked" and rows[0].items.count() = 10, "top ten")
    viewer = nobody()
    viewer.list = [popular[3]]
    viewer.history = {"movie:1": {item: popular[0], updatedAt: 1799990000000&, season: invalid, episode: invalid, parts: {film: {position: 100, duration: 6000, done: false}}, seasons: []}}
    viewer.prefs = {hiddenRows: ["new"], rowOrder: ["genre-comedy"]}
    names = rowNames(homeRows(catalog, viewer))
    check(names = "genre-comedy continue trending my-list because genre-action", "the viewer's own order: " + names)
    check(rowNames(browseRows(catalog, "tv")) = "new genre-comedy", "TV Shows")
end sub

sub checkGenres()
    items = [film(1, "A", ["Comedy", "Horror"]), series(2, "B", ["Sci-Fi & Fantasy"]), film(3, "C", ["Comedy"]), film(4, "D", ["Mystery"])]
    for each query in ["comedy", "Comedies", " comedy movies", "COMEDY films"]
        genre = genreMatch(query, items)
        check(genre <> invalid and genre.title = "Comedies" and idsOf(genre.items) = "1 3", "genre " + query)
    end for
    check(idsOf(genreMatch("sci fi", items).items) = "2" and idsOf(genreMatch("fantasy", items).items) = "2", "a pair of genres")
    check(genreMatch("mysteries", items).title = "Mysteries", "genre in the plural")
    for each query in ["", "a", "tv", "movies", "series", "com", "comedy club", "western"]
        check(genreMatch(query, items) = invalid, "not a genre: " + query)
    end for
end sub
