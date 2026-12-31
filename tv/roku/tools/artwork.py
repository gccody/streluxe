#!/usr/bin/env python3
"""Draw the channel's fonts and images from the web app's own sources.

The results are committed, so packaging never needs this. Run it again after
changing the web font, an icon or a colour:

    python3 -m venv /tmp/art && /tmp/art/bin/pip install fonttools brotli pillow numpy
    /tmp/art/bin/python tv/roku/tools/artwork.py
"""
import os
import re
import shutil
from pathlib import Path

import numpy as np
from fontTools import merge
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageChops, ImageDraw, ImageFont

# Otherwise the fonts would carry the time of the run and never come out the same twice.
os.environ.setdefault("SOURCE_DATE_EPOCH", "0")

ROKU = Path(__file__).resolve().parent.parent
REPO = ROKU.parent.parent
FONTS = ROKU / "fonts"
IMAGES = ROKU / "images"

# ---------- Fonts ----------

# Roku cannot vary a font, so each weight in use is its own file.
CUTS = {"poster": (850, 64), "bold": (700, 100), "text": (500, 100)}

# Their codes start at 0xE001. components/core/Style.brs has the same names in the same order.
ICONS = ["play", "info", "plus", "check", "close", "back", "search", "star", "recent", "next", "episodes", "replay",
         "user", "signOut", "globe", "options", "pause", "back10", "forward10", "subtitles", "tune", "first"]
EXTRA = {
    "user": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z",
    "signOut": "M17 7l-1.4 1.4L18.2 11H8v2h10.2l-2.6 2.6L17 17l5-5zM4 5h8V3H4a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h8v-2H4z",
    "globe": "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM11 19.9A8 8 0 0 1 4.2 10.2L9 15v1c0 1.1.9 2 2 2zM17.9 17.4c-.3-.8-1-1.4-1.9-1.4h-1v-3a1 1 0 0 0-1-1H8v-2h2a1 1 0 0 0 1-1V7h2a2 2 0 0 0 2-2v-.4a8 8 0 0 1 2.9 12.8z",
    "first": "M6 6h2v12H6zm3.5 6l8.5 6V6z",
    "options": "M10.55 4.4A1.45 1.45 0 0 1 13.45 4.4L13.45 9.49L17.86 6.94A1.45 1.45 0 0 1 19.31 9.46L14.9 12L19.31 14.54A1.45 1.45 0 0 1 17.86 17.06L13.45 14.51L13.45 19.6A1.45 1.45 0 0 1 10.55 19.6L10.55 14.51L6.14 17.06A1.45 1.45 0 0 1 4.69 14.54L9.1 12L4.69 9.46A1.45 1.45 0 0 1 6.14 6.94L10.55 9.49z",
}


def text_fonts():
    for name, (weight, width) in CUTS.items():
        parts = []
        for subset in ("latin", "latin-ext"):
            font = TTFont(REPO / f"assets/fonts/archivo-{subset}.woff2")
            font.flavor = None
            instantiateVariableFont(font, {"wght": weight, "wdth": width}, inplace=True)
            for table in ("GSUB", "GPOS", "GDEF", "STAT", "MVAR", "HVAR"):
                if table in font:
                    del font[table]
            path = FONTS / f"{subset}.tmp.ttf"
            font.save(path)
            parts.append(path)
        # Both files draw a few of the same letters. The first one wins.
        seen = set(TTFont(parts[0]).getBestCmap())
        second = TTFont(parts[1])
        for table in second["cmap"].tables:
            table.cmap = {code: glyph for code, glyph in table.cmap.items() if code not in seen}
        second.save(parts[1])
        font = merge.Merger().merge([str(p) for p in parts])
        label = f"Archivo Roku {name.title()}"
        for record in font["name"].names:
            if record.nameID in (1, 4, 16):
                record.string = label
            elif record.nameID == 6:
                record.string = label.replace(" ", "")
        if name == "poster":
            # Seen from a sofa, words with the font's own narrow gaps run into each other.
            for code in (0x20, 0xA0):
                font["hmtx"][font.getBestCmap()[code]] = (190, 0)
        font.save(FONTS / f"{name}.ttf")
        for path in parts:
            path.unlink()
    shutil.copy(REPO / "assets/fonts/OFL.txt", FONTS / "OFL.txt")


def contours(path):
    """The closed outlines of an icon, wound so that nested ones cut holes."""
    pen = RecordingPen()
    parse_path(path, pen)
    groups, current = [], []
    for step in pen.value:
        current.append(step)
        if step[0] in ("closePath", "endPath"):
            groups.append(current)
            current = []
    if current:
        groups.append(current + [("closePath", ())])

    def points(group):
        out, last = [], None
        for op, args in group:
            if op in ("moveTo", "lineTo"):
                last = args[0]
                out.append(last)
            elif op == "curveTo":
                a, b, c, d = last, *args
                for t in np.linspace(0.1, 1, 10):
                    out.append(tuple((1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * b[i] + 3 * (1 - t) * t * t * c[i] + t**3 * d[i] for i in (0, 1)))
                last = d
        return out

    def area(p):
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2

    def inside(point, p):
        x, y = point
        hit = False
        for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                hit = not hit
        return hit

    outlines = [points(g) for g in groups]
    for i, group in enumerate(groups):
        depth = sum(inside(outlines[i][0], other) for j, other in enumerate(outlines) if j != i)
        yield group, (area(outlines[i]) > 0) == (depth % 2 == 1)


def icon_font():
    source = (REPO / "src/components/icons.ts").read_text()
    shapes = dict(re.findall(r'(\w+): shape\(\s*"([^"]+)"', source)) | EXTRA
    size = 1024
    glyphs, widths, codes = {}, {".notdef": (size, 0)}, {}
    empty = TTGlyphPen(None)
    glyphs[".notdef"] = empty.glyph()
    for index, name in enumerate(ICONS):
        out = TTGlyphPen(None)
        for group, backwards in contours(shapes[name]):
            pen = Cu2QuPen(out, max_err=1, reverse_direction=backwards)
            # A 24-unit square, y down, becomes the em square.
            placed = TransformPen(pen, (size / 24, 0, 0, -size / 24, 0, size * 0.82))
            for op, args in group:
                getattr(placed, op)(*args)
        glyphs[name] = out.glyph()
        widths[name] = (size, 0)
        codes[0xE001 + index] = name
    build = FontBuilder(size, isTTF=True)
    build.setupGlyphOrder(list(glyphs))
    build.setupCharacterMap(codes)
    build.setupGlyf(glyphs)
    build.setupHorizontalMetrics({n: (size, build.font["glyf"][n].xMin if hasattr(build.font["glyf"][n], "xMin") else 0) for n in glyphs})
    build.setupHorizontalHeader(ascent=int(size * 0.82), descent=-int(size * 0.18))
    names = {"familyName": "Streluxe Icons", "styleName": "Regular", "fullName": "Streluxe Icons", "psName": "StreluxeIcons"}
    build.setupNameTable(names)
    build.setupOS2(sTypoAscender=int(size * 0.82), sTypoDescender=-int(size * 0.18), usWinAscent=int(size * 0.82), usWinDescent=int(size * 0.18))
    build.setupPost()
    build.save(FONTS / "icons.ttf")


# ---------- Images ----------


def supersampled(size, draw, scale=8):
    image = Image.new("L", (size[0] * scale, size[1] * scale), 0)
    draw(ImageDraw.Draw(image), scale)
    return image.resize(size, Image.LANCZOS)


def white(alpha):
    image = Image.new("RGBA", alpha.size, (255, 255, 255, 0))
    image.putalpha(alpha)
    return image


def nine_patch(name, art, corner):
    """Add the one-pixel guides that tell Roku which part may stretch."""
    w, h = art.size
    out = Image.new("RGBA", (w + 2, h + 2), (0, 0, 0, 0))
    out.paste(art, (1, 1))
    guide = ImageDraw.Draw(out)
    black = (0, 0, 0, 255)
    guide.line([(1 + corner, 0), (w - corner, 0)], fill=black)
    guide.line([(0, 1 + corner), (0, h - corner)], fill=black)
    guide.line([(1, h + 1), (w, h + 1)], fill=black)
    guide.line([(w + 1, 1), (w + 1, h)], fill=black)
    out.save(IMAGES / f"{name}.9.png", optimize=True)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def shade(name, alpha):
    pixels = np.zeros((*alpha.shape, 4), np.uint8)
    pixels[..., 3] = np.round(np.clip(alpha, 0, 1) * 255)
    Image.fromarray(pixels, "RGBA").save(IMAGES / f"{name}.png", optimize=True)


def oklch(l, c, h):
    h = np.deg2rad(h)
    a, b = c * np.cos(h), c * np.sin(h)
    return np.array([l, a, b])


def srgb(lab):
    l, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    z = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = np.stack([4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
                    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
                    -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z], -1)
    rgb = np.clip(rgb, 0, 1)
    return np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * rgb ** (1 / 2.4) - 0.055)


GELS = {"amber": (0.81, 0.155, 74), "fire": (0.68, 0.205, 34), "pink": (0.74, 0.185, 352), "violet": (0.68, 0.18, 300),
        "blue": (0.69, 0.155, 255), "steel": (0.84, 0.07, 212), "moss": (0.77, 0.15, 140)}


def gels():
    """The lit colour gels behind each profile's initial, as in base.css."""
    size = 240
    y, x = np.mgrid[0:size, 0:size] / size
    # A CSS circle reaches the farthest corner.
    distance = np.hypot(x - 0.5, y - 0.28) / np.hypot(0.5, 0.72)
    for name, colour in GELS.items():
        base = oklch(*colour)
        light = base * 0.66 + np.array([1, 0, 0]) * 0.34
        dark = base * 0.74
        t = (distance / 0.58)[..., None]
        u = ((distance - 0.58) / 0.42)[..., None]
        lab = np.where(t < 1, light + (base - light) * np.clip(t, 0, 1), base + (dark - base) * np.clip(u, 0, 1))
        tile = Image.fromarray(np.round(srgb(lab) * 255).astype(np.uint8), "RGB").convert("RGBA")
        tile.putalpha(supersampled((size, size), lambda d, s: d.rounded_rectangle((0, 0, size * s - 1, size * s - 1), 12 * s, fill=255), 4))
        tile.save(IMAGES / f"gel-{name}.png", optimize=True)


def numerals():
    """Top 10 numbers: outlined, black inside, tucked behind the posters. TitleCard shows them
    at exactly this size, so that the TV has no line to scale."""
    font = TTFont(REPO / "assets/fonts/archivo-latin.woff2")
    font.flavor = None
    instantiateVariableFont(font, {"wght": 900, "wdth": 62}, inplace=True)
    path = FONTS / "numerals.tmp.ttf"
    font.save(path)
    scale, line, height = 4, 4, 293
    face = ImageFont.truetype(str(path), 400 * scale)
    # Round digits reach a little beyond the others. Leave them all where the font has them.
    _, top, _, bottom = face.getbbox("0123456789")
    reach = line * scale
    inside = height * scale - 2 * reach
    for rank in range(1, 11):
        width = 146 if rank == 1 else 162
        digits = []
        for digit in str(rank):
            shape = Image.new("L", (500 * scale, bottom - top))
            ImageDraw.Draw(shape).text((50 * scale, -top), digit, font=face, fill=255)
            left, _, right, _ = shape.getbbox()
            digits.append(shape.crop((left, 0, right, shape.height)))
        # The 0 of the 10 stands on the foot of its 1.
        lap = 26 * scale * (len(digits) - 1)
        squeeze = (width * scale - 2 * reach) / (sum(shape.width for shape in digits) - lap)
        alpha = np.zeros((height * scale, width * scale))
        light = np.zeros_like(alpha)
        x = reach
        for shape in digits:
            wide = round(shape.width * squeeze)
            ink = Image.new("L", (width * scale, height * scale))
            ink.paste(shape.resize((wide, inside), Image.LANCZOS), (x, reach))
            x += wide - round(lap * squeeze)
            outline = ink
            for turn in np.linspace(0, 2 * np.pi, 96, endpoint=False):
                outline = ImageChops.lighter(outline, ImageChops.offset(ink, round(reach * np.cos(turn)), round(reach * np.sin(turn))))
            ink, outline = np.asarray(ink) / 255, np.asarray(outline) / 255
            light = light * (1 - outline) + (outline - ink) * 140
            alpha = alpha * (1 - outline) + outline
        light, alpha = (part.reshape(height, scale, width, scale).mean((1, 3)) for part in (light, alpha))
        grey = np.round(light / np.maximum(alpha, 1e-6))
        pixels = np.stack([grey, grey, grey, np.round(alpha * 255)], -1).astype(np.uint8)
        Image.fromarray(pixels, "RGBA").save(IMAGES / f"rank-{rank}.png", optimize=True)
    path.unlink()


def brand():
    """The tile on the Roku home screen and the pictures shown while the channel starts."""
    name, scale = "STRELUXE", 4
    for label, width, height in (("hd", 290, 218), ("fhd", 540, 405)):
        # The name as the navigation bar spells it, in a faint red light from below.
        w, h = width * scale, height * scale
        y, x = np.mgrid[0:h, 0:w]
        light = np.exp(-(((x / w - 0.5) / 0.55) ** 2 + ((y / h - 1.05) / 0.5) ** 2)) * 0.34
        noise = np.random.default_rng(1).uniform(-0.5, 0.5, (h, w, 1))
        glow = light[..., None] * np.array([229, 9, 20]) + noise * np.minimum(light * 60, 1)[..., None]
        tile = Image.fromarray(np.clip(np.round(glow), 0, 255).astype(np.uint8), "RGB")
        face = ImageFont.truetype(str(FONTS / "poster.ttf"), 1000)
        face = ImageFont.truetype(str(FONTS / "poster.ttf"), round(1000 * 0.76 * w / face.getlength(name)))
        ImageDraw.Draw(tile).text((w / 2, h / 2), name, font=face, fill=(229, 9, 20), anchor="mm")
        tile.resize((width, height), Image.LANCZOS).save(IMAGES / f"icon_{label}.png", optimize=True)
    mark = Image.open(REPO / "assets/icon-512.png").convert("RGBA")
    for label, width, height, side in (("hd", 1280, 720, 236), ("fhd", 1920, 1080, 354)):
        splash = Image.new("RGB", (width, height))
        small = mark.resize((side, side), Image.LANCZOS)
        splash.paste(small, ((width - side) // 2, (height - side) // 2), small)
        splash.save(IMAGES / f"splash_{label}.png", optimize=True)
    # The channel's own copy of that screen: a picture as large as the screen would take a
    # twelfth of the graphics memory.
    small.save(IMAGES / "mark.png", optimize=True)


def images():
    # The focus ring: a line, then room, then the artwork it goes around.
    ring = 48
    nine_patch("ring", white(supersampled((ring, ring), lambda d, s: d.rounded_rectangle(
        (0, 0, ring * s - 1, ring * s - 1), 12 * s, outline=255, width=5 * s))), 16)
    for name, radius in (("panel", 8), ("pill", 28)):
        side = radius * 2 + 8
        nine_patch(name, white(supersampled((side, side), lambda d, s: d.rounded_rectangle(
            (0, 0, side * s - 1, side * s - 1), radius * s, fill=255))), radius + 1)

    # Shows where a video is.
    white(supersampled((40, 40), lambda d, s: d.ellipse((0, 0, 40 * s - 1, 40 * s - 1), fill=255))).save(IMAGES / "knob.png", optimize=True)

    # One full-screen shade per backdrop mode, drawn at half size.
    h, w = 540, 960
    y, x = np.mgrid[0:h, 0:w].astype(float)
    x /= w
    y /= h
    # Full picture: the words stand on the left, the page links above, the first row reaches in
    # below. Dark enough for all of them to be read in front of a snowfield.
    left = 0.92 * (1 - smooth((x + (y - 0.5) * 0.13) / 0.86))
    words = 0.45 * smooth(1.35 - np.hypot((x - 0.27) / 0.33, (y - 0.545) / 0.22))
    below = smooth((y - 0.6) / 0.36)
    above = 0.78 * smooth((0.26 - y) / 0.26)
    shade("shade-full", 1 - (1 - left) * (1 - words) * (1 - below) * (1 - above))
    # Small picture: no edge of it may show against the black around it.
    left = 1 - smooth((x - 0.06) / 0.5)
    below = smooth((y - 0.4) / 0.58)
    above = 0.45 * smooth((0.2 - y) / 0.2)
    shade("shade-corner", 1 - (1 - left) * (1 - below) * (1 - above))
    fade = np.repeat((0.86 * smooth(np.linspace(-0.45, 1, 200)))[:, None], 8, 1)
    shade("fade", fade)

    # Loading: an arc that thins out behind itself.
    size = 96
    big = size * 4
    yy, xx = np.mgrid[0:big, 0:big] - (big - 1) / 2
    r = np.hypot(xx, yy)
    band = np.clip(1.5 - np.abs(r - big * 0.43) / (big * 0.028), 0, 1)
    turn = (np.arctan2(yy, xx) / (2 * np.pi)) % 1
    alpha = Image.fromarray(np.round(band * turn**1.4 * 255).astype(np.uint8), "L").resize((size, size), Image.LANCZOS)
    white(alpha).save(IMAGES / "spinner.png", optimize=True)
    gels()
    numerals()
    brand()


if __name__ == "__main__":
    FONTS.mkdir(exist_ok=True)
    IMAGES.mkdir(exist_ok=True)
    text_fonts()
    icon_font()
    images()
