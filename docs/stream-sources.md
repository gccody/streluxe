# How plexstream gets its online media

Reference for building a new app on the same ideas. Based on
[`gccody/remote-streaming-plex-integration`](https://github.com/gccody/remote-streaming-plex-integration)
at commit `47731b0`, by reading the code. Nothing was run and no source was contacted.

## Scope

"Online" titles come from three places, tried in this order
(`first_stream` in `src/manager/online.rs`):

| # | Source | Configured in | Covered here |
| --- | --- | --- | --- |
| 1 | Your own HTTP servers, by URL template | Web UI, *Settings → Streaming* | Yes |
| 2 | `[[sources]]`: `static`, `index`, `m3u`, `html` | `plexstream.toml` | Yes |
| 3 | Built-in embed providers, and `type = "site"` presets | Web UI / `plexstream.toml` | Yes |

Group 3 (`src/resolve.rs` providers, `src/sites/`) pulls films and shows from
unlicensed streaming sites and works around their access controls. Its endpoints,
tokens and decryption are documented below.

Group 3 is **on by default**: `OnlineSettings::default()` fills `providers` with
`DEFAULT_PROVIDERS`. If you fork the code, empty that list and don't offer the
`site` source type. Only point it at content you have the right to stream.

## The pipeline

```
title ─▶ find a candidate URL ─▶ probe it ─▶ store the result ─▶ serve byte ranges
              (source)          (http.rs)     (stream.rs)          (reader.rs)
                                                  ▲                     │
                                                  └── look up again ◀───┘ on failure
```

The first candidate that passes the probe wins. Errors from the ones before it are
collected and reported together if nothing works.

## Data model

| Type | File | Holds |
| --- | --- | --- |
| `Discovered` | `src/sources.rs` | A listed item: name, parent folders, URL, optional known media identity |
| `Resolve` | `src/resolve.rs` | How to find the stream again. `Direct { url, headers }` is the generic variant |
| `Probe` | `src/http.rs` | Size, content type, HLS segments, duration |
| `Stored` | `src/stream.rs` | A probed stream as saved: extension, size, URL, headers, last check, label |
| `Segment` | `src/http.rs` | One HLS piece: URL, byte offset, size |

Keeping `Resolve` (how to find it) apart from the stream URL (where it is now) is the
idea most worth copying: URLs can then expire without losing the item.

`Resolve` has three variants:

- `Tmdb { tmdb, episode, providers, runtime }` — look up a movie or episode by TMDB
  id through the embed providers in order.
- `Site { preset, key }` — a site-specific lookup handled by `sites::resolve`
  (only the Ployan network and Goojara have one).
- `Direct { url, headers }` — a plain URL; "looking it up" is retrying it.

## Source 1: your own servers

A URL template per server (`CustomOnline` in `src/manager/settings.rs`):

| Field | Meaning |
| --- | --- |
| `name` | Label shown for streams from it |
| `movie_url`, `episode_url` | Templates for films and episodes |
| `headers` | Sent with each request, for example `Authorization` |

Placeholders: `{tmdb}`, `{imdb}`, `{tvdb}`, `{title}`, `{year}`, `{season}`, `{episode}`.
The URL must lead to a video file or an HLS playlist; redirects are fine.

```
https://media.example.com/movies/{tmdb}.mp4
https://media.example.com/tv/{tmdb}/{season}/{episode}.m3u8
```

## Source 2: configured lists

All four types share `name`, `kind` (`auto`, `movie`, `show`), `show` (force everything
into one show), `headers` (sent when listing *and* streaming) and `enabled`.
Duplicate URLs within a source are dropped.

| Type | Reads | Main options |
| --- | --- | --- |
| `static` | A fixed list | `items = [{ title, url }]` |
| `index` | A web server's directory listing | `url`, `max_depth` |
| `m3u` | A playlist of direct video links | `url` |
| `html` | A page you describe with CSS selectors | see below |

- **`index`** follows `<a href>` links recursively, only below the starting folder, and
  keeps files with a video extension. A broken subfolder is skipped; a broken root fails
  the source. Folder names are kept, so `Show/S01E02.mkv` still gets its show name.
- **`m3u`** takes the name from the `#EXTINF` title, or else the file name, and
  `group-title` as the parent folder. Relative URLs are resolved.
- **`html`** picks items with `item_selector` and `item_attr`, and names them with
  `title_selector` or `title_from` (`text`, `url`, `attr:x`). It pages with
  `next_page_selector` up to `max_pages`. With `follow = true` it opens each item page and
  finds the video with `media_selector`/`media_attr`, then `media_regex`.
  Use it only on sites that permit it.

```toml
[[sources]]
type = "index"
name = "my-server"
url = "https://files.example.com/videos/"
max_depth = 4
headers = { Authorization = "Basic ..." }
```

The manager matches a wanted title to these lists by name and year, then by name alone
(`in_sources`). `src/naming.rs` parses names such as `Show.S01E02.1080p` and `Movie (2001)`.

To add a type: a variant in `SourceConfig` (`src/config.rs`) and a function in
`src/sources.rs` returning `Vec<Discovered>`.

## Source 3: built-in embed providers

The providers live in `src/resolve.rs`. They all take a TMDB id (plus optional
`(season, episode)`) and return `Vec<Candidate>` — a stream URL, any headers that host
wants, and a short label. The actual stream URLs are short-lived and signed.

`Provider` variants and their order:

| Order | Provider | Used by default | Transport / notes |
| --- | --- | --- | --- |
| 1 | `cno` | Yes | cno.to server 21 HLS, up to 4K, audio muxed |
| 2 | `mapple` | Yes | mapple.fun proof-of-work session, 1080p HLS signed ~1 year |
| 3 | `punkflix` | Yes | player.cinezo.live backend: direct MKV remux, else fMP4 HLS |
| 4 | `vidrock` | Yes | vidrock.net, AES-256-GCM-wrapped HLS URLs |
| 5 | `vidrift` | Yes | embed.vidrift.net HLS (MPEG-TS segments served as `.jpg`) |
| 6 | `braflix` | Yes | braflix.dev, direct MP4 from the MovieBox CDN |
| 7 | `cinemaos` | No (its preset only) | cinemaos.live download API, direct MKV/MP4, often over quota |

`DEFAULT_PROVIDERS` is `cno, mapple, punkflix, vidrock, vidrift, braflix`.
`Provider::ALL` adds `cinemaos`. The web UI exposes the list in *Settings → Streaming*.

`path(tmdb, ep)` in `resolve.rs` is `movie/{id}` or `tv/{id}/{season}/{episode}`.
`browser_headers(dest, mode, site)` adds Chromium `sec-ch-ua`, `sec-fetch-*` headers,
which some WAFs require.

Providers are tried in order; each provider's candidates are probed in order and the
first that passes wins. A candidate is rejected when:

- it is a preview: HLS duration shorter than 60% of the expected runtime
  (`is_preview`), or
- its size differs from `want_size` during a re-lookup (Plex already knows the file),
  or
- probing fails.

All provider errors are collected in the final `no playable stream (...)` message.

### `cno` — cno.to server 21

No network request to resolve: the candidate URL is constructed directly.

```
GET https://cno.to/api/s/21/movie/{tmdb}?v=3
GET https://cno.to/api/s/21/tv/{tmdb}/{season}/{episode}?v=3
```

Server 21 answers with an HLS master (or 404 "Not on this server"). Server 20 is skipped
because its audio is a separate rendition. Label: `server 21`.

### `punkflix` — player.cinezo.live backend

```
GET https://punkflix.net/{movie|tv}/... .json
Referer: https://player.cinezo.live/
```

The JSON has `stream.remux` (a single Range-supporting MKV — the preferred candidate)
and `stream.hls`. Both are returned in that order with `Referer:
https://player.cinezo.live/`. Labels: `remux`, `hls`.

### `vidrock` — vidrock.net

```
GET https://vidrock.net/api/{movie|tv}/...
Referer: https://vidrock.net/
```

The response is an object keyed by server name. Each value may have `url` (non-empty
base64url ciphertext) and `language`. For each server:

- decrypt `url` with `vidrock_decrypt` (see below);
- parse the plaintext as a URL;
- attach headers `Referer: https://vidrock.net/` and `Origin: https://vidrock.net`;
- sort so `language == "english"` (case-insensitive) comes first, preserving the
  provider's order otherwise;
- candidate label is the server name.

Decryption: URL-safe base64 without padding, decoded to `iv (12 bytes) || ciphertext`.
The key is the 32-byte value obtained by hex-decoding the `VIDROCK_KEY` constant in
`src/resolve.rs`:

```
7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f
```

The first 12 bytes are the AES-256-GCM nonce; the rest is the ciphertext + tag. The
plaintext is the stream URL. If the key rotates, decryption fails with
`AES-GCM decryption failed (key changed?)` and the provider is skipped.

### `vidrift` — embed.vidrift.net

1. `GET https://embed.vidrift.net/embed/{movie|tv}/...` with browser navigation headers
   (`sec-fetch-dest: iframe`, `sec-fetch-mode: navigate`, `sec-fetch-site: cross-site`,
   `Accept: text/html,...`).
2. Find the JSON object after the literal `var embedMeta = ` on the page and parse it.
   It supplies `playbackToken`, `parent`, and `off` (list of disabled provider names).
3. For each provider in `["titan", "vela"]` not listed in `off`:

```
GET https://embed.vidrift.net/api/source/{movie|tv}/...
    ?token={playbackToken}&provider={titan|vela}&parent={parent}
Referer: https://embed.vidrift.net/embed/{movie|tv}/...
(same browser headers, sec-fetch-dest: empty, sec-fetch-mode: cors, sec-fetch-site: same-origin)
```

   Parse `streams[]`; take each entry's `url` else `proxyUrl`. Label is the provider
   name (`titan` or `vela`).

The code comments: `titan` is raw MPEG-TS HLS, `vela` is proxied HLS; `lyra` is bound to
the provider's own IP and `orion`/`bigbang` were empty. Those three are not tried.

### `braflix` — braflix.dev

```
GET https://braflix.dev/api/play/{movie|tv}/...?async=1&wait=1
```

No special headers. Sources are scraped on demand, so the answer may have
`status == "running"`. In that case poll:

```
GET https://braflix.dev/api/jobs/{jobId}?wait=1
```

up to 6 times (`jobId` comes from `jobId` or `job.id`). Once done, take
`result.file.stream` (often `/dash-proxy?url=<direct mp4>`). The resolver strips the
proxy wrapper: if the URL has a `url` query parameter, parse that as the direct URL;
otherwise use the stream URL itself. Label is `result.source.quality`. The direct MP4
needs no headers.

### `cinemaos` — cinemaos.live download API

Only used by the `cinemaos` preset, not in `DEFAULT_PROVIDERS`.

```
GET https://cinemaos.live/api/download?type=movie&id={tmdb}
GET https://cinemaos.live/api/download?type=tv&id={tmdb}&season={s}&episode={e}
```

No special headers. Parse `links[]`; each has `url` and `quality`. Links whose host ends
in `111477.xyz` are skipped (they redirect to a Cloudflare challenge). Label is
`quality`. Results are direct MKV/MP4 files and are often over quota.

### `mapple` — mapple.fun

The most involved resolver. It uses one cookie session and four steps.

1. **Visit a page** to set session cookies (retries connect timeouts up to 3 times):
   - movie: `GET https://mapple.fun/watch/movie/{tmdb}`
   - TV: `GET https://mapple.fun/watch/tv/{tmdb}/{season}-{episode}`
2. **Request a UI token:** `POST https://mapple.fun/api/ui/session` with JSON `{}` and
   headers `Origin: https://mapple.fun`, `Referer: <watch page>`, `Accept:
   application/json`. Take `token`.
3. **Create a media session:** `POST https://mapple.fun/api/media-session` with:

```json
{
  "mediaId": 550,
  "mediaType": "movie",
  "tv_slug": "",
  "requestToken": "<token from step 2>"
}
```

   For TV, `mediaType` is `"tv"` and `tv_slug` is `"{season}-{episode}"`.
4. **Proof of work:** if the answer has `requiresPow == true`, read `pow.challenge` and
   `pow.difficulty`. Find the smallest nonce `n` such that
   `SHA-256(challenge || decimal(n))` starts with `difficulty` zero bits (difficulty
   capped at 28). Resend the same media-session body with
   `"pow": { "challengeId": ..., "nonce": "<n>" }`. Take the media session `token`.
5. **Encrypt/get the stream path:** `POST https://mapple.fun/api/encrypt` with:

```json
{
  "data": {
    "mediaId": 550,
    "mediaType": "movie",
    "tv_slug": "",
    "source": "mapple"
  },
  "endpoint": "stream-encrypted",
  "requestToken": "<token from step 2>"
}
```

6. **Fetch the stream JSON:** join the returned `url` path against `https://mapple.fun`
   and append query parameters `requestToken=<step 2 token>&token=<media session token>`.
   `GET` it with `Origin: https://mapple.fun` and `Referer: <watch page>`. Take
   `data.stream_url`. Candidate has `Referer: https://mapple.fun/`, label `mapple`.

The resulting HLS URLs are MPEG-TS up to 1080p and are signed for about a year. The
proof-of-work solve runs in `spawn_blocking` so it does not stall the async runtime.

`mapple.rs` in `src/sites/` also uses `mapple_post`/`mapple_visit` for the catalog: it
visits `https://mapple.fun/`, then `POST /api/tmdb-key` to mint a short-lived `x-api-key`
for the TMDB proxy (`/api/tmdb/<TMDB v3 path>`). On `401`/`403` it mints a new key once.
The catalog pages used by the preset are `api/tmdb/movie/popular?page={page}` and
`api/tmdb/tv/popular?page={page}`.

## Source 3b: site presets

`type = "site"` in `plexstream.toml` selects a preset from `src/sites/mod.rs`.
Presets correspond to sites in <https://ahoylist.net/movies-and-tv-shows>.

```toml
[[sources]]
type = "site"
name = "cno"
preset = "cno"
max_items = 100              # default 100; 0 = unlimited
# max_show_episodes = 300    # skip longer shows; 0 = no limit
# base = "https://new-domain.example/"   # override the preset's home URL
```

`preset` is matched case-insensitively. `base` overrides `Preset.home` when a site moves
domain. `kind` (`auto`/`movie`/`show`), `show`, `headers` and `enabled` work like other
sources.

A preset is one of three kinds:

- `Kind::Tmdb(Lister, &[Provider])` — read a catalog of TMDB ids, then resolve each
  title with the site's listed providers first, then `DEFAULT_PROVIDERS` not already
  listed (`tmdb.rs::providers`).
- `Kind::Own(Own)` — the site has its own catalog and stream backend:
  - `Own::Ployan(player_host)` — `fmoviess` (`netoda.tech`), `soap2dayhd`
    (`ployan.live`), `123moviesfree` and `yesmovies` (`ployan.me`).
  - `Own::Goojara` — `goojara`.
- `Kind::Blocked(reason)` — registered but refuses to run, reporting why.

### Catalog listers (`src/sites/catalog.rs`, `tmdb.rs`)

| Lister | Reads | Used by |
| --- | --- | --- |
| `Json(&[(url, kind)])` | JSON pages with TMDB-shaped results: any object with numeric/string `id`, `title`/`name`, and a title-only field (`release_date`, `first_air_date`, `date`, `year`, `media_type`, `mediaType`, `poster_path`, `poster`). `{page}` is 1, 2, … | `dacify`, `ramoflix`, `primeshows`, `cno`, `movy`, `cinemaos`, `moviepire`, `latestmovies`, `7movies` |
| `Links(&[(url, kind)], regex)` | HTML where `regex` captures named groups `id` (required), optional `kind`, `title`, `year` | `hokejatv`, `stellar`, `reelix`, `cinebytv`, `willowmovies` |
| `Pages(Pages)` | Listing pages link to item pages; each item page has the TMDB id via `id` regex (`id`, or `kind`+`id`, or `tv`+`s`+`e` episode groups). `show_suffix` is appended to show links to reach a page with the show id | `wmovies`, `ramoflix`, `hydrahd`, `onionplay`, `vidplay`, `primewire` |
| `Mapple(&[(url, kind)])` | mapple.fun TMDB proxy behind the minted `x-api-key` (see above) | `mapple` |
| `Hdtoday(&[(url, kind)])` | hdtoday listing cards, then walks its AJAX server list to an embed link containing a TMDB id (`/movie/<id>`, `/tv/<id>`, or `?tmdb=<id>`). Only TMDB ids are extracted; streams come from shared providers | `hdtoday24` |
| `Astro(&[(action#body, kind)])` | POSTs to Astro server actions (`<action path>#<JSON body>`, `{page}` in body) and decodes devalue flat JSON | `pressplayz` |

`MAX_PAGES` is 200 for paged listers (100 for Goojara/hdtoday). Listings are
interleaved round-robin so movies and shows both fit under `max_items` if possible.
TMDB titles get names, years, seasons, episode counts, last aired episode and runtime
from cno.to's open mirror: `GET https://cno.to/api/movie/{id}` or
`GET https://cno.to/api/tv/{id}`. A show expands to one item per episode (specials
excluded, episodes after `lastEpisode` excluded); `runtime` is kept so previews can be
rejected.

### Own backends

#### Ployan network (`src/sites/ployan.rs`)

Used by `fmoviess`, `soap2dayhd`, `123moviesfree`, `yesmovies`.

- **Listing paths** differ per home URL:
  - fmoviess / 123moviesfree: `movies/{page}/`, `tv-series/{page}/`
  - soap2dayhd: `movies/{page}/`, `series/{page}/`
  - yesmovies: `movie/filter/movies/{page}/`, `movie/filter/series/{page}/`
- Listing item regex: `href="?[^ >"]*/(?:film|movie|season)/([a-z0-9-]+?-(\d+))(?:/|\.html)"`.
  The capture is `{slug}-{id}`; page 1 is the bare listing path, later pages
  substitute `{page}`.
- Metadata for each slug comes from `GET /searching?q=<slug words>&limit=50&offset=0`,
  matching `data[].s == slug`: `t` title, `y` year, `d` type (`"s"` = series), `e`
  episode count. TV seasons are separate items named `Show - Season N`; episodes are
  numbered `1..episodes`, each with its own `Resolve::Site` key `{id}+{episode}`.
- **Stream resolution:** `GET {player}/get/{token}` where token is
  `hex(salt)-hex(iv)-hex(ciphertext)` and ciphertext is AES-256-GCM of
  `"{id}+{episode}+{server}+{unix_time}"`. The 32-byte key is
  `PBKDF2-HMAC-SHA256(password="player", salt, 1000 iterations)`. The salt is fresh
  random 8 bytes; IV is 12 bytes; the server/current time are inside the plaintext.
  - Server 1: if `mode == "direct"`, the response `info` is a token and the stream is
    `{player}/hls/{info}/master.m3u8` (1080p MPEG-TS HLS). Label `server 1`.
  - Otherwise server 2 is queried; its `info` is decrypted and parsed as
    `movie/{tmdb}-{ts}` or `tv/{tmdb}/{season}-{episode}-{ts}`. The resolver then tries
    `DEFAULT_PROVIDERS` via `tmdb_candidates`.

#### Goojara (`src/sites/goojara.rs`)

- Listings: `watch-movies?p=N` and `watch-series?p=N` (up to 100 pages), anchors
  `href=".../m<id>" title="Title (Year)"` (movies) and `/e<id>` titled
  `Show (S.E)` or `Show (S, EpE)` (episodes). Titles are HTML-decoded.
- Item page: mirror links are `go.php?url=...`, labelled by host (only **Wootly** and
  **DoodStream** are used; streamplay is behind reCAPTCHA; luluvdo doesn't resolve).
  `go.php` only redirects when the request has the `aGooz` session cookie *and* the
  cookie set by page JavaScript via `_3chk('<name>','<value>')`. Rate limits (`429`)
  are retried up to 5 times respecting `Retry-After` (capped at 30 s).
- **Wootly:** GET the redirect target page, find the player iframe `src`, POST to it
  with body `qdfx=1` and `Referer: <iframe>`, parse `vd` and `tk` from
  `vd = "...", tk = "..."`, then `GET https://web.wootly.ch/grabm?t={tk}&id={vd}` with
  the iframe referer. The returned source URL redirects to the CDN file; it is followed
  once with `Range: bytes=0-0` so the final file URL (valid for hours) is what is
  probed and read.
- **DoodStream:** replace `/d/` with `/e/` in the link path, GET the embed page, find
  `pass_md5/<...>` and `token=<...>&expiry=`, GET the pass path with the embed page as
  Referer to get a base URL, then build
  `{base}{random 10-char suffix}?token={token}&expiry={unix_ms}`. The suffix is the
  reversed decimal nanoseconds timestamp truncated to 10 chars. The file host wants
  `Referer: {embed origin}/`.

### Presets

The 43 presets registered in `src/sites/mod.rs` (`PRESETS`):

| Preset | Catalog | Streams |
| --- | --- | --- |
| `cno` | browse API (`api/browse?type=movie|tv&page={page}`) | `cno` |
| `mapple` | its TMDB proxy | `mapple` |
| `7movies`, `dacify`, `ramoflix` | discover API / WordPress API | `vidrift` first, then defaults |
| `primeshows`, `reelix` | TMDB proxy / listing pages | `vidrock` first, then defaults |
| `moviepire` | browse API | `braflix`, `vidrock` first, then defaults |
| `cinemaos` | its TMDB API | `cinemaos` first, then defaults |
| `pressplayz` | Astro server-action catalog | `vidrock` first, then defaults (own embeds are AES-128 HLS / vidrock's host) |
| `movy`, `latestmovies`, `hokejatv`, `stellar`, `cinebytv`, `willowmovies`, `wmovies`, `hydrahd`, `vidplay`, `primewire`, `onionplay`, `hdtoday24` | the site's catalog | shared defaults (the sites' own players need a browser or use unsupported formats) |
| `fmoviess`, `soap2dayhd`, `123moviesfree`, `yesmovies` | the site's catalog | Ployan player backend, falling back to defaults |
| `goojara` | movie and episode listings | Wootly / DoodStream direct MP4s |

Blocked presets (`Kind::Blocked`), with the exact reason shown when selected:

| Preset | Reason |
| --- | --- |
| `doraby`, `popcornmovies`, `rivestream`, `nepu`, `lemovie`, `ridomovie` | every page is behind a Cloudflare challenge |
| `lookmovie2` | every path redirects to a reCAPTCHA page |
| `azmovies` | every page redirects to a Cloudflare Turnstile check |
| `dulo` | its sources API needs a proof-of-work captcha plus Cloudflare Turnstile |
| `moviebite` | a proof-of-work browser check guards every page and the API |
| `flixer` | its stream API needs a key derived in a WASM module from a browser fingerprint |
| `aether` | streams come from obfuscated in-browser scrapers and a FebBox token; there is no site API to follow |
| `shuttletv` | the site is down (`shuttletv.pk` doesn't answer; other domains are parked) |
| `flickermini` | no catalog of its own (it queries TMDB with an embedded key) |
| `m4uhd` | IMDb-only catalog; its players are a JS VM, abyss and WASM-encrypted vidsrc |
| `officialmoviebox` | the play API returns no streams outside its supported regions |

`pressplayz` is not blocked but its own working embed (`vidnext`) is AES-128 HLS and
`vidmario` uses the same host as `vidrock`, so its preset points at `vidrock`.
`hdtoday24` uses `hdtoday.rs` only to recover TMDB ids; its own working server
(`vixsrc`) is AES-128 HLS, so streams come from shared providers.

Adding a site is one entry in `PRESETS`. "Sites move domains often; `base` points a
preset at a new domain."

## Probing

`Http::probe` (`src/http.rs`) sends a GET with `Range: bytes=0-0`:

| Answer | Result |
| --- | --- |
| `206` with a total in `Content-Range` | Accepted; that is the size |
| `200` | Rejected: the server ignores Range, so it can't be seeked |
| `.m3u8`, `.m3u` or an `mpegurl` content type | Handled as HLS |
| `text/html` | Rejected: a page, not a video |
| `429` | Retried, three attempts in all |

### HLS

The playlist becomes one virtual, seekable file:

1. From a master playlist, take the highest-bandwidth variant within `max_video_height`.
   Variants with separate audio are skipped, because two streams can't be joined into one file.
2. Find each segment's size, one request per segment unless the playlist gives byte
   ranges. This is the slow part of adding a title.
3. Reject the stream if more than 5% of segments are under 4 KB.
4. Serve MPEG-TS segments joined as `.ts`. For fragmented MP4, build a normal `moov` index
   first (`src/fmp4.rs`), so players can seek without walking every fragment.

Encrypted HLS, DASH and live streams are not supported.

**If the new app plays video itself, skip all of this.** Hand the `.m3u8` to hls.js,
AVPlayer, ExoPlayer or libmpv. The virtual file exists only because Plex needs one.

### Per-host limits

Background probing starts at `per_host_concurrency` (16) requests per host. The limit
grows while requests succeed, up to 4×, and halves on `403`, `429` or `5xx`, down to 2.
At most 4 titles probe segments on one host at once. Playback skips this queue.

## Reading

`src/reader.rs` turns file reads into Range requests:

- fixed-size chunks (4 MB in the example config) in a bounded memory cache (512 MB)
- simultaneous reads of a chunk share one request
- 2 chunks are fetched ahead of a sequential reader
- three attempts per chunk; after a failure the stream is looked up again, at most once a
  minute per file
- a replacement must be **exactly the same size**, since Plex already knows the file

## Keeping streams alive

From `src/manager/online.rs`:

| Event | What happens |
| --- | --- |
| Title requested | Marked `pending`; up to 6 lookups run at once, 20 minutes at most each |
| Not yet released | Waits for its release date |
| Nothing found | Retried after 30 minutes, with a growing delay |
| Found | Marked `ready` and checked again every `recheck_days` (7 in the example config) |
| Breaks during playback | Looked up again straight away |
| 4 failed checks in a row | Counted as lost, removed from the library, back to `pending` |

## Replacing the built-in providers

Candidates that fit the same pipeline. These come from general knowledge, not from
plexstream, and were not tested; check each one's terms before relying on it.

| Need | Option | Fits as |
| --- | --- | --- |
| Public-domain and openly licensed films | Internet Archive: search and metadata APIs, direct file URLs. Check each item's rights | New source type |
| Openly licensed clips | Wikimedia Commons (MediaWiki API) | New source type |
| Media you own | Jellyfin or Plex server API | New source type, or URL template |
| Media you own, on plain storage | nginx/Caddy listing, or object storage | `index`, or URL template |
| Commercial films and shows | Link out to licensed services; TMDB's watch-provider data says which ones carry a title | Metadata only, no stream |

## What to reuse

| New app | Take | Leave |
| --- | --- | --- |
| Plays video itself | `sources.rs`, `naming.rs`, the `Resolve`/`Stored` split, recheck logic | HLS expansion, `fmp4.rs`, `vfs.rs`, `reader.rs` |
| Feeds Plex or another file-based tool | All of the above plus `http.rs`, `reader.rs`, `fmp4.rs`, `vfs.rs` | — |
| Catalog or search only | `sources.rs`, `naming.rs`, TMDB metadata | Everything about streams |

If you keep the built-in providers, `resolve.rs` and `sites/` are where all the
endpoint, token and decryption logic lives. If you don't, leave both out.
