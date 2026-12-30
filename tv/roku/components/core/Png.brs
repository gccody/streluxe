' Reads small PNG files. Roku itself hands out pixels only by way of the graphics chip, and the
' whole screen stands still for a tenth of a second each time. This takes about as long, but
' only on the thread that asks.

' How light the visible parts of a picture are, from 0 for black to 1 for white, or -1 for a
' file it can't read: only the kinds with 8 bits a channel and no interlacing are supported.
function lightOf(file as object) as float
    if not isPng(file) or file.count() < 45 then return -1
    width = bigNumber(file, 16)
    height = bigNumber(file, 20)
    kind = file[25]
    channels = {"0": 1, "2": 3, "3": 1, "4": 2, "6": 4}[kind.toStr()]
    if channels = invalid or file[24] <> 8 or file[28] <> 0 then return -1
    packed = CreateObject("roByteArray")
    colors = 0
    alphas = 0
    shades = 0
    at = 8
    while at + 12 <= file.count()
        size = bigNumber(file, at)
        if size < 0 or size > file.count() - at - 12 then return -1
        name = bigNumber(file, at + 4)
        if name = &h504C5445        ' "PLTE"
            colors = at + 8
        else if name = &h74524E53   ' "tRNS"
            alphas = at + 8
            shades = size
        else if name = &h49444154   ' "IDAT"
            for i = at + 8 to at + 7 + size
                packed.push(file[i])
            end for
        end if
        at += size + 12
    end while
    pixels = inflate(packed)
    if pixels.count() < (width * channels + 1) * height then return -1
    unfilter(pixels, width * channels, height, channels)
    ink = 0
    light = 0
    for y = 0 to height - 1
        start = y * (width * channels + 1) + 1
        for i = start to start + (width - 1) * channels step channels
            alpha = 255
            if kind = 3
                color = colors + pixels[i] * 3
                if pixels[i] < shades then alpha = file[alphas + pixels[i]]
                luma = file[color] * 0.3 + file[color + 1] * 0.59 + file[color + 2] * 0.11
            else if channels < 3
                luma = pixels[i]
                if channels = 2 then alpha = pixels[i + 1]
            else
                luma = pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11
                if channels = 4 then alpha = pixels[i + 3]
            end if
            ink += alpha
            light += alpha * luma
        end for
    end for
    if ink = 0 then return -1
    return light / ink / 255
end function

' Such a file starts with its width and height, at 16 and 20.
function isPng(file as object) as boolean
    return file.count() > 23 and bigNumber(file, 0) = &h89504E47 and bigNumber(file, 12) = &h49484452
end function

function bigNumber(bytes as object, at as integer) as integer
    return (bytes[at] << 24) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3]
end function

' Each line is stored as its differences from the pixels to the left and above.
sub unfilter(pixels as object, length as integer, height as integer, channels as integer)
    for y = 0 to height - 1
        start = y * (length + 1) + 1
        filter = pixels[start - 1]
        if filter > 0
            for x = 0 to length - 1
                before = 0
                above = 0
                corner = 0
                if x >= channels then before = pixels[start + x - channels]
                if y > 0 then above = pixels[start + x - length - 1]
                if x >= channels and y > 0 then corner = pixels[start + x - length - 1 - channels]
                guess = before
                if filter = 2
                    guess = above
                else if filter = 3
                    guess = (before + above) \ 2
                else if filter = 4
                    toBefore = abs(above - corner)
                    toAbove = abs(before - corner)
                    toCorner = abs(before + above - 2 * corner)
                    if toBefore > toAbove or toBefore > toCorner then guess = above
                    if toCorner < toAbove and toCorner < toBefore then guess = corner
                end if
                pixels[start + x] = (pixels[start + x] + guess) and 255
            end for
        end if
    end for
end sub

' ---------- Unpacking, as in RFC 1951 ----------

' Returns less than there should be when something is wrong with the data.
function inflate(packed as object) as object
    out = CreateObject("roByteArray")
    ' Two bytes about the format come first.
    flow = {data: packed, at: 2, bit: 0, limit: packed.count()}
    lengths = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
    distances = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
    last = 0
    while last = 0 and flow.at <= flow.limit
        last = take(flow, 1)
        kind = take(flow, 2)
        if kind = 0
            if flow.bit > 0 then flow.at++
            flow.bit = 0
            size = take(flow, 16)
            take(flow, 16)
            for i = 1 to size
                out.push(take(flow, 8))
            end for
        else if kind < 3
            books = readBooks(flow, kind)
            while true
                symbol = decode(flow, books[0])
                if symbol < 0 or flow.at > flow.limit then return out
                if symbol = 256 then exit while
                if symbol < 256
                    out.push(symbol)
                else
                    ' Something that has been there before: how much of it, and how far back.
                    symbol -= 257
                    size = lengths[symbol]
                    if symbol > 7 and symbol < 28 then size += take(flow, (symbol - 4) \ 4)
                    symbol = decode(flow, books[1])
                    if symbol < 0 or symbol > 29 then return out
                    from = distances[symbol]
                    if symbol > 3 then from += take(flow, (symbol - 2) \ 2)
                    from = out.count() - from
                    if from < 0 then return out
                    for i = from to from + size - 1
                        out.push(out[i])
                    end for
                end if
            end while
        else
            return out
        end if
    end while
    return out
end function

function take(flow as object, count as integer) as integer
    value = 0
    data = flow.data
    for i = 0 to count - 1
        if flow.at >= flow.limit
            flow.at++
            return 0
        end if
        value += ((data[flow.at] >> flow.bit) and 1) << i
        flow.bit++
        if flow.bit = 8
            flow.bit = 0
            flow.at++
        end if
    end for
    return value
end function

' The codes for literals with lengths, and for distances: fixed ones, or those the block brings.
function readBooks(flow as object, kind as integer) as object
    sizes = []
    if kind = 1
        for i = 0 to 287
            size = 8
            if i > 143 then size = 9
            if i > 255 then size = 7
            if i > 279 then size = 8
            sizes.push(size)
        end for
        far = []
        for i = 0 to 29
            far.push(5)
        end for
        return [codeBook(sizes), codeBook(far)]
    end if
    literals = take(flow, 5) + 257
    total = literals + take(flow, 5) + 1
    count = take(flow, 4) + 4
    order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
    for i = 0 to 18
        sizes.push(0)
    end for
    for i = 0 to count - 1
        sizes[order[i]] = take(flow, 3)
    end for
    book = codeBook(sizes)
    sizes = []
    far = []
    before = 0
    while sizes.count() + far.count() < total
        symbol = decode(flow, book)
        if symbol < 0 then exit while
        size = symbol
        repeats = 1
        if symbol = 16
            size = before
            repeats = 3 + take(flow, 2)
        else if symbol = 17
            size = 0
            repeats = 3 + take(flow, 3)
        else if symbol = 18
            size = 0
            repeats = 11 + take(flow, 7)
        end if
        for i = 1 to repeats
            if sizes.count() < literals then sizes.push(size) else far.push(size)
        end for
        before = size
    end while
    return [codeBook(sizes), codeBook(far)]
end function

' Codes of one size follow each other, so it is enough to know how many there are of each.
function codeBook(sizes as object) as object
    counts = []
    for i = 0 to 15
        counts.push(0)
    end for
    for each size in sizes
        counts[size]++
    end for
    starts = [0, 0]
    for i = 1 to 15
        starts.push(starts[i] + counts[i])
    end for
    symbols = []
    for i = 0 to sizes.count() - 1
        size = sizes[i]
        if size > 0
            symbols[starts[size]] = i
            starts[size]++
        end if
    end for
    return {counts: counts, symbols: symbols}
end function

function decode(flow as object, book as object) as integer
    data = flow.data
    at = flow.at
    bit = flow.bit
    counts = book.counts
    code = 0
    first = 0
    index = 0
    for size = 1 to 15
        if at >= flow.limit then return -1
        code += (data[at] >> bit) and 1
        bit++
        if bit = 8
            bit = 0
            at++
        end if
        count = counts[size]
        if code - count < first
            flow.at = at
            flow.bit = bit
            return book.symbols[index + code - first]
        end if
        index += count
        first = (first + count) * 2
        code = code * 2
    end for
    return -1
end function
