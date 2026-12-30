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
third-party streaming sites. Its endpoints, tokens and decryption are documented below.

Group 3 is **on by default**: `OnlineSettings::default()` fills `providers` with
`DEFAULT_PROVIDERS`. You can customize that list, and optionally leave out the
`site` source type, in your configuration.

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
  Configure it for the sites you want to index.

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

No special headers. Sources are assembled on demand, so the answer may have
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
| `aether` | streams come from obfuscated in-browser extractors and a FebBox token; there is no site API to follow |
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
plexstream, and were not tested; verify each option before relying on it.

| Need | Option | Fits as |
| --- | --- | --- |
| Public-domain and open films | Internet Archive: search and metadata APIs, direct file URLs | New source type |
| Open video clips | Wikimedia Commons (MediaWiki API) | New source type |
| Your own media | Jellyfin or Plex server API | New source type, or URL template |
| Your own media, on plain storage | nginx/Caddy listing, or object storage | `index`, or URL template |
| Commercial films and shows | Link out to streaming services; TMDB's watch-provider data says which ones carry a title | Metadata only, no stream |

## What to reuse

| New app | Take | Leave |
| --- | --- | --- |
| Plays video itself | `sources.rs`, `naming.rs`, the `Resolve`/`Stored` split, recheck logic | HLS expansion, `fmp4.rs`, `vfs.rs`, `reader.rs` |
| Feeds Plex or another file-based tool | All of the above plus `http.rs`, `reader.rs`, `fmp4.rs`, `vfs.rs` | — |
| Catalog or search only | `sources.rs`, `naming.rs`, TMDB metadata | Everything about streams |

If you keep the built-in providers, `resolve.rs` and `sites/` are where all the
endpoint, token and decryption logic lives. If you don't, leave both out.

## Streluxe addition — VidSrc.buzz

Streluxe registers the player used by 2Embed once as `vidsrcbuzz`.
The worker reads the inline JSON in `var Q` from
`https://vidsrc.buzz/embed/{movie/id or tv/id/season/episode}?b=2embed`.
It prefers an English server and sends its reference and the page token to
`/pl/api.php?a=play`. Only same-origin HLS responses at `/_stream?id=…`
are accepted. Keep the browser user agent, player origin and root referer
consistent across requests. Segment URLs can end in .jpg.

The worker probe and an FFmpeg first-segment frame decode passed for Fight Club
(TMDB 550). Breaking Bad S01E01 returned an MKV labeled MP4 and was skipped.

## Optional browser providers

VidCore, VidNest and Viduki publish their HLS URLs during browser playback. The
default Worker stays serverless. These providers appear in the provider list and
participate in resolution only when both settings below are present.

1. Run a copy of `scripts/browser-provider.mjs` in an isolated Node environment
   with `playwright-core` (tested with 1.66.1) and Chromium available. Set
   `CHROMIUM_PATH` to the executable if using a separate Chromium installation.
   Restrict browser network access to public destinations and keep the environment
   free of other credentials. The players load third-party scripts. Use full
   Chromium rather than headless-shell where Cloudflare checks the browser.
2. Set `BROWSER_TOKEN` to a long random secret and run
   `node browser-provider.mjs`. The helper listens on loopback port 8789
   (override with `PORT`) and accepts four concurrent lookups.
3. For local Wrangler development put the matching `BROWSER_TOKEN` and
   `BROWSER_RESOLVER_URL=http://127.0.0.1:8789` in `.dev.vars`. For a deployed
   Worker use a reachable HTTPS reverse proxy to the helper and store the token
   as a Worker secret. Rate limit the proxy and avoid logging signed URLs.

The helper visits the movie or episode in a fresh Chromium context. VidCore and
VidNest need a centre click and expose `/master.m3u8` on their own CDN hosts.
Viduki is the current player behind `vidsrc.wtf`; its URL is
`https://www.viduki.net/1/{movie/id | tv/id/season/episode}`. It autoplays without
a click and exposes `/movie/<id>/bigtits.m3u8` or `/tv/<id>/bigtits.m3u8` on
`cdn2.ngcloud.app`. The CDN returns HTTP 403 without
`Referer: https://www.viduki.net/`, so the Worker sends that header (and the
matching `Origin`) through the proxy. The Worker accepts playlists only from the
observed CDN host and path for each provider. CDN rotation may require updating
those checks. Media requests go through the existing Worker proxy, so IP-bound
URLs may fail across hosts.

Two other failed embed candidates worked in Chromium but duplicated existing
providers: `vidfast.vc` (and `vidfast.net`, which redirects there) returned the
same `moon.goldenkite.top/vd/...` path as VidCore, and `cinesrc.st` returned the
same `nebula.bright67.online` stream as CineJoy · Nebula. They were not added a
second time. BingeAPI, MultiEmbed/StreamingNow and EmbedMaster redirected their
pages to Google during the browser check; `vidsrc.sh` uses a devtools detector
and a nested player gate that did not expose media in headless Chromium; Icefy
stayed on a Cloudflare challenge.

Local Worker probes and FFmpeg frame decodes passed for Fight Club (550) and
Breaking Bad (1396, S1E1) at 1080p on VidCore and 480p on VidNest. VidNest's
2160p movie variant returned HTTP 502 during testing. Master playlist resolution
reports the highest advertised quality even when a rendition fails. Viduki
resolved Fight Club, Inception, The Matrix, Interstellar, Breaking Bad S02E02,
Game of Thrones S01E01 and Stranger Things S01E01 in about 2–3 seconds each;
the Worker probe and FFmpeg decode passed for its movie and episode playlists
(Fight Club 720p, decoded 1920×800; Breaking Bad S01E01 480p, decoded
854×480). Local Chromium **Speed and source** playback also passed for both
titles. The helper retries once on a transient browser/site failure and returns
the page's measured video height so the quality sort can rank Viduki normally.

## Rejected or unverified sources

Checked while adding VidSrc.buzz, VidCore and VidNest (December 2026, from this
machine). Results can vary by region, DNS and time; re-test before revisiting.

| Candidate | Result |
| --- | --- |
| VidSrc.sh / VidSrc.to / VidSrc v2 | Stream API reached and two HLS cast URLs extracted, but both returned HTTP 403; no reliable independent extraction. |
| VidLink (`vidlink.pro`) | Movie/TV embed pages loaded, but the stream API returned `null` or unsuitable file links. |
| VidFast (`vidfast.pro` / `vidfast.vc`) | Redirected to an HTTP 403 Forbidden response. |
| MultiEmbed / StreamingNow (`multiembed.mov`) | Player pages loaded, but no playable media URL was verified. |
| EmbedMaster (`embedmaster.link`) | Correct movie/TV titles returned, but no playable media URL was verified. |
| VidSrc.cc | HTTP 522. |
| VidSrc.vip | Could not resolve host. |
| VidSrc.icu | Could not resolve host. |
| VidSrc.rip | TLS certificate verification failed (`curl` error 60). |
| VidSrc.wtf | API returned an HTML player page at the time. It now redirects to `viduki.net`, which resolves both movies and episodes through the optional `viduki` browser provider. |
| VidSrc.me | Player page loaded; no playable stream verified. |
| VidSrc.xyz / Embed.su / AutoEmbed / MoviesAPI / 111movies / VidBinge | Connection or DNS failures during testing. |
| MoviesAPI.club | Could not resolve host. |
| StreamProvider (`streamprovider.byteful.me`) | Could not resolve host. |
| Vidzee / Videasy / Vidora / SuperEmbed | No playable stream verified (`vidora.su` API returned a 302 redirect). |
| 2Embed (`2embed.cc`) | Duplicate of the implemented `vidsrcbuzz` backend; not registered twice. |

For dynamically extracted candidates, the test criterion was a real playable
HLS or MP4 verified through the Worker probe and, where possible, an FFmpeg
frame decode. Pages that merely loaded or returned a title were not enough to
register a provider.

## AhoyList Movies & TV sites — verification

Checked 2026-12-26 from this machine by fetching each Movies & TV Shows entry on
<https://ahoylist.net/movies-and-tv-shows>. The page listed 43 sites, matching the
43 reference presets above. This checks **homepage reachability only**, not stream
resolution or playback; repeated checks showed some DNS and Cloudflare results can
fluctuate. “CF markers” means the response contained Cloudflare challenge strings
even when the HTTP status was 200.

Summary: 35 homepages returned HTTP 200, 7 returned HTTP 403 behind Cloudflare,
and 1 timed out. Eight AhoyList sites are covered in Streluxe by built-in or
Ployan backends (`cno`, `mapple`, `cinemaos`, `goojara`, and the four Ployan
sites `fmoviess`, `soap2dayhd`, `123moviesfree`, `yesmovies`); the rest are only
documented as reference presets unless noted below.

| AhoyList site | Preset | Homepage check | In Streluxe | Notes |
| --- | --- | --- | --- | --- |
| `soap2night.cc` | `hokejatv` | 200 (CF markers) | not implemented | AhoyList label differs from destination (`hokejatv.com`, title “Discover · Reel”); CF markers in page. |
| `wmovies.cc` | `wmovies` | 403 (CF challenge) | not implemented | CF challenge page. |
| `dacify.net` | `dacify` | 200 | not implemented |  |
| `ramoflix.org` | `ramoflix` | 200 | not implemented |  |
| `doraby.com` | `doraby` | 200 | blocked in reference | Homepage loads; reference preset reports Cloudflare challenge on pages. |
| `hydrahd.app` | `hydrahd` | 200 (CF markers) | not implemented | CF markers in page. |
| `goojara.to` | `goojara` | 200 | implemented (`worker/sites.ts`) |  |
| `7movies.la` | `7movies` | 200 | not implemented |  |
| `aether.ist` | `aether` | 200 | blocked in reference | Homepage loads; reference preset blocked (in-browser extractors + FebBox token). |
| `movy.sc` | `movy` | 200 | not implemented |  |
| `flixer.gd` | `flixer` | 200 | blocked in reference | Homepage loads; reference preset blocked (WASM fingerprint-derived API key). |
| `moviebite.org` | `moviebite` | 200 (CF markers) | blocked in reference | CF markers in page. |
| `primeshows.org` | `primeshows` | 200 (CF markers) | not implemented | CF markers in page. |
| `cno.to` | `cno` | 200 (CF markers) | provider `cno` implemented | CF/Turnstile markers in page; site catalog preset not implemented in Streluxe. |
| `shuttletv.pk` | `shuttletv` | timeout (20s) | blocked in reference | Connection timed out after 20s (earlier check: DNS failure). |
| `popcornmovies.st` | `popcornmovies` | 403 (CF challenge) | blocked in reference | HTTP 403 CF challenge (earlier check: DNS failure). |
| `rivestream.app` | `rivestream` | 403 (CF challenge) | blocked in reference | HTTP 403 CF challenge (earlier check: DNS failure). |
| `stellar.rip` | `stellar` | 200 | not implemented | Redirects to `/en`. |
| `onionplay.ae` | `onionplay` | 200 (CF markers) | not implemented | Redirects to `onionplay.media`; CF markers in page. |
| `lookmovie2.to` | `lookmovie2` | 200 | blocked in reference | Homepage loads; reference preset blocked (reCAPTCHA page). |
| `pressplayz.top` | `pressplayz` | 200 | not implemented |  |
| `nepu.io` | `nepu` | 403 (CF challenge) | blocked in reference | HTTP 403 CF challenge. |
| `fmovies.co` | `fmoviess` | 200 | Ployan `fmoviess` implemented | AhoyList URL is `fmovies.co`; Streluxe Ployan home is `ww1.fmoviess.org`. |
| `soap2dayhd.net` | `soap2dayhd` | 200 | Ployan `soap2dayhd` implemented |  |
| `azmovies.to` | `azmovies` | 200 (CF markers) | blocked in reference | Redirects to `/verify`; CF + Turnstile markers. |
| `mapple.fun` | `mapple` | 200 | provider `mapple` implemented | Site catalog preset not implemented in Streluxe. |
| `lemovie.site` | `lemovie` | 403 (CF challenge) | blocked in reference | HTTP 403 CF challenge. |
| `reelix.ac` | `reelix` | 200 (CF markers) | not implemented | CF markers in page. |
| `latestmovies.net` | `latestmovies` | 200 | not implemented |  |
| `officialmoviebox.com` | `officialmoviebox` | 200 | blocked in reference | Homepage loads; reference preset blocked (play API returns no streams in unsupported regions). |
| `hdtoday.zip` | `hdtoday24` | 200 | not implemented | Homepage loads; reference catalog lister uses the hdtoday catalog. |
| `cinebytv.com` | `cinebytv` | 200 (CF markers) | not implemented | CF markers in page. |
| `ridomovie.to` | `ridomovie` | 403 (CF challenge) | blocked in reference | HTTP 403 CF challenge. |
| `123moviesfree.net` | `123moviesfree` | 200 (CF markers) | Ployan `123moviesfree` implemented | Redirects to `ww9.123moviesfree.net`; CF markers in page. |
| `willowmovies.com` | `willowmovies` | 200 | not implemented |  |
| `vidplay.top` | `vidplay` | 200 (CF markers) | not implemented | CF markers in page. |
| `cinemaos.live` | `cinemaos` | 403 (CF challenge) | provider `cinemaos` implemented | HTTP 403 CF challenge; site catalog preset not implemented in Streluxe. |
| `yesmovies.ag` | `yesmovies` | 200 | Ployan `yesmovies` implemented | Redirects to `ww2.yesmovies.ag`. |
| `dulo.foo` | `dulo` | 200 | blocked in reference | Homepage loads; reference preset blocked (proof-of-work captcha + Turnstile). |
| `primewire.mov` | `primewire` | 200 (CF markers) | not implemented | CF markers in page. |
| `moviepire.ru` | `moviepire` | 200 | not implemented |  |
| `flicker-mini.pages.dev` | `flickermini` | 200 | blocked in reference | Homepage loads; reference preset blocked (queries TMDB with embedded key, no site catalog). |
| `m4uhd.page` | `m4uhd` | 200 (CF markers) | blocked in reference | Redirects to `ww2.m4uhd.page`; CF markers in page. |

## Additional third-party sources

These providers run in the Worker by default, with
no separate browser service or API key. The provider count includes Masoko once
because a single lookup returns multiple hosts.

### 4K with English audio

Local playback checks on December 29, 2026 used the Worker proxy, FFmpeg
and Chromium. In **Speed and source**, choose **Punkflix → HLS · English**
and select **4K** if the player starts at a lower resolution. English can
be selected in the audio menu when the stream has multiple languages.

- **Punkflix** provides both an HLS master and, on some titles, a direct
  remux. The Worker probes HLS first and uses the provider's resolution
  and audio metadata to prioritize English UHD offers. The HLS English
  label requires a matching audio group on the highest rendition. English
  subtitles alone do not qualify. A remux can have a different default
  language, even if it includes an English track.
- **PlavioHD → FrameXTV** carries audio in the video segments. Its master
  lists subtitle languages, so Streluxe leaves the audio language unlabeled.
  The add-on returned 4K links intermittently. Playback checks used saved
  lookup responses and fetched the actual playlists and media live.
- **Mapple** already provided English 4K for Stranger Things (66732) and
  Wednesday (119051), both S01E01. For TV in a browser, try Mapple first
  and choose **4K** in **Speed and source**. Language varies by episode.
  The master does not identify the audio in the video segments.

| Source | Playback checks |
| --- | --- |
| Punkflix | Chromium played Interstellar, Dune Part Two, Inception, Avengers Endgame and The Batman at 3840 pixels wide with English selected. FFmpeg also decoded the UHD video and English audio on Fight Club and Avengers Infinity War. |
| FrameXTV | Chromium played Avengers Endgame, Avengers Infinity War, Avatar The Way of Water, Dune Part Two and The Batman at 3840 pixels wide. Short audio samples matched the English Punkflix tracks closely for the first four films. The Batman's audio comparison was inconclusive. |
| Mapple | Chromium played Loki, Severance and The Queen's Gambit (all S01E01), Wednesday S01E02 and Stranger Things S02E01, S03E01 and S04E02 at 3840×2160. FFmpeg decoded AAC tagged `eng` in samples around two minutes into each episode. Arcane S01E01 and S01E02 had Italian audio tags. |
| PlavioHD → 4KHDHub | A fresh Stranger Things S05E01 lookup supported seeking. FFmpeg decoded 3840×2160 HEVC and English E-AC-3 through the Worker. A later lookup hit a host quota. |
| CinemaOS | FFmpeg decoded The Last of Us S01E01 at 3840×2160 with English TrueHD and AC-3 through the Worker using a previously returned link. A fresh lookup timed out. |

For MKV-capable players, PlavioHD offers 4KHDHub episodes and CinemaOS
prioritizes UHD remuxes whose filenames mention English. For these offers
the Worker checks the episode number in the response filename, byte-range
support and the first 16 KiB of Matroska metadata. The **HEVC · English
audio available** label requires UHD video and an explicitly tagged English
audio track. Select English in **Audio and subtitles** if another language
plays first. Host quotas can interrupt playback after a successful probe.

These checks cover startup and short samples. They do not establish
full-length playback, mastering quality or ongoing availability.

### Sootio HTTP

Select **Speed and source → Sootio HTTP** for additional Internet Archive
movies. Sootio searches by IMDb ID and can find editions outside the local
film index. It shares CineJoy's Cno metadata request. A slow, empty search
gets one short retry because results can appear in Sootio's cache shortly
after the first response.

The Worker checks up to three distinct Archive items, skipping the item
already indexed for that movie. It builds URLs from Archive metadata,
ignores headers and redirects supplied by the add-on, and requires a
public movie with a matching title, year and duration within 10% of the
expected runtime. It probes the highest-resolution matching MP4 for a
byte-range response and an MP4 file header before listing it.

On December 30, 2026, local Worker range requests and FFmpeg sample decodes
passed for eight streams across The Gold Rush (962), Metropolis (19),
Charade (4808), Sherlock Jr. (992) and Night of the Living Dead (10331).
Chromium played and sought through the first three in Streluxe. The
1080p Metropolis edition with English intertitles has no audio track.

No episode passed the playback checks. Sootio's 4KHDHub and CineDoze
links returned 404, the 111477 relay timed out, and VixSrc returned 403.
Pixeldrain allowed direct reads but rejected Worker requests with 403
because hotlinking requires a premium account. WebStreamrMBG returned
504 or empty stream lists for the tested movies and episodes. None of
these routes were enabled.

### WebStreamr Masoko

The [add-on manifest](https://mc.masoko.net/manifest.json) accepts TMDB IDs.
The Worker enables the `multi`, `en`, `de` and `tr` language groups and makes
one request to `mc.masoko.net/{config}/stream/...` per uncached lookup.

- Movies use `/stream/movie/tmdb:{id}.json`.
- Episodes use `/stream/series/tmdb:{id}:{season}:{episode}.json`.
- Match `behaviorHints.bingeGroup` and take at most one HLS playlist from
  FilmiZip via AbStream and one per AllMovieLand language (English, Hindi,
  Tamil and Telugu). RapidVid uses a short list of observed CDN domains in
  `worker/addons.ts`, including `cdnimg5891.shop` for Avatar. The Worker also
  accepts the Vidara German path on
  `s\d+-s\d+.97bf1.com` and the Vidsonic German path on
  `fr-cdn-0-vs.zfs-bucket.online`.
  The language labels come from the add-on. They were not independently
  checked by listening. Availability varies per title.
- Accept only the observed paths and hosts; use locally defined `Referer` or
  `Origin` headers and ignore add-on-supplied headers, external links, files
  and duplicate providers.
- Vidsonic master playlists carry no duration, so the probe reads the first
  rendition and rejects it when its duration differs from the title runtime
  by more than 5%. This caught a German stream of The Matrix that ran about
  12 minutes longer than the film.
- Keep signed links out of fixtures and logs. If a cached link expires,
  use **Look for sources again** to request fresh links.

| Local Worker test | Results |
| --- | --- |
| Inception (27205) | All four AllMovieLand languages plus FilmiZip/AbStream. All five playlists ran 8,888 seconds. The highest variants decoded at 1280×532 for AllMovieLand and 1920×800 for AbStream. The Tamil and Telugu links returned byte-identical first segments, so distinct dubs remain unconfirmed. Later, RapidVid Turkish (8,888 seconds, decoded 1920×800) and Vidsonic German (8,888 seconds, decoded 1280×532) also passed. |
| Breaking Bad (1396) S01E01 | AllMovieLand English and Hindi plus AbStream, each 3,487 seconds. All three decoded. The top AllMovieLand variant advertised 1920×1080 but decoded at 1280×720. AbStream decoded at 1920×1080. |
| Fight Club (550) | AllMovieLand Hindi only among accepted hosts. 8,348 seconds. Top variant advertised 1920×801 and decoded at 1280×534. RapidVid Turkish also passed (8,348 seconds, decoded 1920×800). |
| Game of Thrones (1399) S01E01 | Vidara German passed at 3,697 seconds, decoded 1920×1080. Also offered English and Hindi AllMovieLand and AbStream. |
| The Matrix (603) | RapidVid Turkish passed at 8,181 seconds, decoded 3840×1600 despite the add-on's 1600 label. Vidsonic German returned 8,878 seconds for a 136-minute film, so the runtime check rejects it. |
| Big Buck Bunny, Sintel, The General, Night of the Living Dead | No eligible Masoko streams in the Worker run. |

On December 29, 2026, RapidVid delivered Avatar (19995) at 3840×2160
and The Matrix (603) at 3840×1600 through the local Worker. FFmpeg decoded
the top rendition of each. Both played in Chromium after selecting **4K**
and switching to **English**. Turkish is the default on these playlists.
The source menu shows English when the master lists that audio track.
The Worker prioritizes RapidVid offers marked 1440p or higher for probing,
then uses the rendition dimensions for ranking. A width of at least 3840
with a height of at least 1440 counts as 4K even when black bars are cropped.

### FenixFlix

The [FenixFlix add-on](https://fenixflix.fenixhub.online/manifest.json) serves
Portuguese-dubbed and subtitled movies and episodes from TMDB IDs. Its relay
links on `stream.fenixhub.online/ff/r/...` redirect to a mirror. The resolver
checks the redirect against the expected host for each mirror.

- **FenixHub** (`fenixflix-fenixhub-dub-*`) and **Zeus/Badger** direct MP4s on
  `shy-rain-0798.i3c2953iaijq.workers.dev` and
  `passing-melinda-onomed1-d0cbec40.koyeb.app`.
- **Hollymovies** HLS on `embedplayer2.xyz`.
- **Zeus/Badger** subtitled MP4 copies are kept separately with the
  `Subtitled` label.
- **Atlas** offers Portuguese-dubbed HEVC movies. Only the 2160p offer
  is considered. The Worker upgrades the relay's HTTP location to HTTPS
  on `cdn.giripocapia.lat` and checks the movie path before probing.

Duplicate mirrors, non-media redirects and untrusted hosts are skipped. MP4
offers must return `206` with an `ftyp` box. Atlas uses the first 1,024 bytes
to read the HEVC dimensions from the first MP4 sample description. Other
mirrors use 12 bytes. The player ranks English/original audio ahead of Portuguese
offerings unless a saved track asks for Portuguese, while leaving every
dubbed stream available.

December 29, 2026 checks through local Wrangler and FFmpeg confirmed seeking
and frame decoding for ten 3840-wide Atlas movies, including Interstellar,
Dune, Dune Part Two, Oppenheimer and Avatar. The Batman measured 3592×1608
and was excluded from the 4K count. The relay later returned HTTP 403 for
some of the same films, so Atlas availability can change between lookups.
None of the sampled TV episodes had a 4K Atlas offer.

Verified with the local Worker, FFmpeg and the Chromium player: Inception
(27205) Zeus Portuguese and Subtitled MP4s decoded at 1920×1080; Breaking Bad
S01E01 Hollymovies HLS ran 2,887 seconds and decoded at 1280×720; The Matrix
Hollymovies HLS decoded at 1920×796. FenixFlix intermittently returned no
offer for Breaking Bad S01E01, and one episode source disappeared on refresh.

### Kydra Web

[Kydra Web](https://kydra-addon.vercel.app/manifest.json) returns Portuguese
options for movies and series by TMDB ID. The resolver accepts only three known
routes:

- **Kratos** direct MP4s from R2, bound to the requested TMDB title:
  `pub-85b144efe7c44f82b73f697fc8af4937.r2.dev/filmes/{tmdb}.mp4` for movies and
  `pub-1a58381da26d4f2c8f093296c23c8d8e.r2.dev/series/{tmdb}/t{season}/e{episode}.mp4`
  for episodes.
- **Poseidon** HLS at `res.good-videos.net/.../hls/index.m3u8`.
- **Atena** HLS at `kydra-addon.vercel.app/hls/atena/...m3u8`; lower-quality
  renditions of the same file are collapsed to one offer.

Unknown hosts and unbound direct files are ignored. Kratos MP4s are probe-checked
for `206` and an `ftyp` box. Verified with FFmpeg and the Chromium player:
Inception Kratos 1080p MP4, Game of Thrones S01E01 Kratos MP4 and Atena HLS
(decoded 1920×1080), Breaking Bad S02E02 Poseidon HLS (advertised 720p, decoded
848×480), and Stranger Things S01E01 Atena HLS (decoded 1920×1080).

### PlavioHD

[PlavioHD](https://hd.plavio.site/manifest.json) aggregates several sources.
The default unconfigured lookup often exceeded the Worker budget. The Worker
requests `source_MoviesBazar`, `source_MultiMovies` and `source_Cinejoy`.
The same call enables `source_FrameXTV` for movies or `source_4KHDHub`
for episodes. Both have a ten-second timeout.

- **MultiMovies** HLS on `img1.hscow.com` / `img1.fcxmb.com`, forwarding only
  the `Origin` and `Referer` expected by its CDN.
- **CineJoy · Nebula** HLS on `nebula.bright67.online`. Its master playlist can
  be served as `image/jpeg` or with nested `playlist.jpg` names. The proxy
  treats it as HLS and leaves fMP4 boxes intact even when the response has an
  image media type.
- **MoviesBazar** HLS on `vz-3e1cd9de-c9b.b-cdn.net`; the English and Hindi
  entries share one open playlist with separate audio tracks.
- **FrameXTV** HLS through `api.framextv.app/api/proxy`. The Worker checks
  the nested `api.rousav.tech` 4K master path against the requested TMDB
  movie ID and reconstructs the proxy parameters locally.
- **4KHDHub** direct TV MKVs from a short list of verified relay hosts.
  The resolver requires a matching season and episode in the link and
  rejects redirects. PixelDrain rejected Worker playback with HTTP 403,
  so those links are excluded.

Add-on-supplied headers are ignored. Verified with the local Worker, FFmpeg
and the Chromium player: Inception CineJoy · Nebula HLS (8,888 seconds, decoded
2592×1080) and MultiMovies · English (8,348 seconds on Fight Club, decoded
1280×720); Breaking Bad S01E01 CineJoy · Nebula HLS decoded 640×360. Some
titles still time out on the PlavioHD lookup itself; the player reports the
error per-provider and continues with other sources.

### CineJoy Solara direct

`cinejoy` calls `cno.to/api/{movie|tv}/{tmdb}` to obtain the IMDb ID, then builds
the Solara HLS URL `vedge.cursed.st/{movie|tv}/{imdb}[/{season}/{episode}]/master.m3u8`
with the `Origin` and `Referer` expected by `cinejoy.pk`. Non-matching IDs or
malformed IMDb IDs are skipped. Verified with FFmpeg: Fight Club, Inception,
The Matrix and Interstellar movies; Breaking Bad S02E02, Game of Thrones S01E01
and Stranger Things S01E01 episodes. Advertised quality (720–1080p) exceeded
the decoded output (640×266–640×360) on these samples.

### Indexed films

The Worker looks up TMDB movie IDs locally before sending requests to any of
these services. Episodes and unrelated movies incur no requests to them.
The index lists possible matches. The Worker probes each offer before use.

- **Wikimedia Commons** — [Wikidata Query Service](https://query.wikidata.org/)
  linked 3,050 TMDB movie IDs to videos marked as full works. The generated
  index keeps one WebM per movie, covering 2,858 IDs. The resolver uses
  [MediaWiki videoinfo](https://commons.wikimedia.org/w/api.php?action=help&modules=query%2Bvideoinfo)
  for the original upload on `upload.wikimedia.org` and its actual height.
  The player now identifies WebM separately from MP4. Browser codec support varies.
- **Internet Archive** — 823 of those IDs also had an Archive identifier
  and runtime in minutes. Read [item metadata](https://archive.org/metadata/The_General_Buster_Keaton)
  and select the highest public MP4 within 20% of that runtime. This excludes
  short extras and split copies such as the five reels of `Nosferatu_DVD_quality`.
  Filename quality can be misleading. For example, one 1080p-named Night of
  the Living Dead derivative was 640×480. A separate 1920×1080 MP4 was available.
  The Archive title search returned 19 matches for The General, including unrelated
  films. The resolver uses identifiers instead of fuzzy title searches.
- **Blender Open Movies** — match eight TMDB IDs to individual videos in
  [Blender's PeerTube channel](https://video.blender.org/video-channels/blender_open_movies/videos).
  Choose the highest direct MP4 on `video.blender.org` by file height.
  All eight passed the Worker probe. Elephants Dream was 720 pixels high,
  Big Buck Bunny 1080, Sintel 818, Tears of Steel 800, both Caminandes
  sequels 1080, Spring and Sprite Fright 804. For Big Buck Bunny the resolver
  also offers the [Sunflower release](https://bbb3d.renderfarming.net/download.html)
  from the render project. The 2D 30 fps MP4 passed range reads, FFmpeg
  decoding and Chromium playback at 3840×2160 through local Wrangler.

Run `bun scripts/index-films.ts` to regenerate `worker/films.json` from Wikidata
and review the diff. Builds do not fetch this data. The query joins TMDB movie
ID (P4947) to video (P10) with object role (P3831) Q89347362, excluding
trailers such as the second video on Night of the Living Dead. P724 and P2047
supply the optional Archive ID and duration. Blender video IDs are maintained
in `worker/films.ts`. These mappings add playback options to existing TMDB
titles. They do not add titles to the demo catalog.

| Local Worker test | Direct streams with successful range reads and FFmpeg frame decodes |
| --- | --- |
| Big Buck Bunny (10378) | Commons WebM 4000×2250, Sunflower MP4 3840×2160 and Blender MP4 1920×1080 |
| Sintel (45745) | Commons WebM 2160 pixels high and Blender MP4 818 pixels high |
| The General (961) | Commons WebM 960×720 and Archive MP4 640×480 |
| Night of the Living Dead (10331) | Commons WebM and Archive MP4, both 1920×1080 |

### Reproducing the playback checks

1. Apply the local migrations and run `bun run dev`. Check `/api/providers`
   for `masoko`, `fenixflix`, `kydra`, `plavio`, `cinejoy`, `sootio`, `commons`,
   `archive` and `blender` (18 default providers in all).
2. Use `/api/watch/movie/27205?refresh=1` or
   `/api/watch/tv/1396?season=1&episode=1&refresh=1`. Substitute the other
   IDs above (for example 550, 603, 1399, 66732, 157336). Read the returned
   `playUrl` on the same Worker origin.
3. For HLS follow the signed variant link, check the total EXTINF duration,
   and fetch the first signed media segment. Decode the segment with
   `ffmpeg -v error -i segment.ts -an -frames:v 1 -f framecrc -`.
   For direct files check HTTP 206 on `Range: bytes=1000000-1000009` and
   run the same decode with the absolute Worker play URL as input. For
   image-named fMP4 fragments, prepend the playlist's `#EXT-X-MAP` init file.
4. In the local Chromium player open **Speed and source**, select a source,
   and confirm playback time advances with a decoded video size. This passed
   for AllMovieLand English on Inception, FilmiZip/AbStream on Breaking Bad
   S01E01, Commons and Blender on Big Buck Bunny, Archive on The General,
   Kydra Kratos on Fight Club, FenixFlix Zeus on Stranger Things S01E01 and
   Hollymovies on The Matrix, PlavioHD CineJoy · Nebula on Inception,
   MultiMovies · English on Fight Club, CineJoy Solara on Fight Club, and
   Masoko Vidara · German on Game of Thrones S01E01.

These tests used local Wrangler and an isolated D1 database. They covered
startup and seeking via byte ranges. Full viewings, link lifetimes and
production Cloudflare egress were not tested.

### DNS ad-blocker check

This network's router (GL.iNet at `192.168.1.1`) filters DNS on port 53 and
intercepts queries sent to external resolvers (for example `doubleclick.net`
returns `0.0.0.0` even when querying `1.1.1.1` or `8.8.8.8`). Comparing the
system resolver and the router directly with Cloudflare DoH showed that none
of the Streluxe provider API or media hosts are blocked: Masoko, FenixFlix,
Kydra, PlavioHD, CineJoy Solara, TMDB, Commons, Archive, Blender, the embed
providers, Viduki (`www.viduki.net`, `cdn2.ngcloud.app`, `doomsday.mom`),
and their observed CDN/relay hosts all resolved normally. No bypass
was required; production Workers use Cloudflare's own DNS and are unaffected
by this home router.

The failed and unverified candidates in the tables below were also rechecked
on 2026-12-26 against both the router and DoH. **None was blocked by the DNS
ad blocker.** Only `static.cloudflareinsights.com` (an unrelated Cloudflare
analytics script, not a provider endpoint) returned the blocked `0.0.0.0`
answer, and `lander.parity.domains` (a parking host on an add-on directory
page) did likewise.

| DNS result for failed candidates | Domains |
| --- | --- |
| Resolved normally through the router; failure was at the HTTP/API/content layer, not DNS | `webstreamr.hayd.uk`, `webstreamr-is-deprecated.elfhosted.com`, `prx-fr-t-2.vmptp.online`, `prx-1546-ant.vmptp.online`, `prx-1560-ant-t.vmpx.online`, `prx-1350-ant-d.vmpx.online`, `vidmoly.biz`, `hubcloud.mov`, `hubdrive.blog`, `api.aniflow.cc`, `cine.su`, `koddo.to`, `streams.icefy.top`, `api.tulnex.com`, `streamdata.vaplayer.ru`, `player.vidzee.wtf`, `api.anyembed.xyz`, `fsharetv.cc`, `player.nhdapi.com`, `popr.ink`, `vidsrc.sh`, `vidsrc.to`, `vidsrc.cc`, `www.vidsrc.cc`, `vidsrc.net`, `vidsrc-embed.ru`, `vidsrc.me`, `vidsrc.wtf`, `vidsrc.rip`, `embedflix.top`, `bingeapi.st`, `vidfast.net`, `vidfast.pro`, `vidfast.vc`, `cinesrc.st`, `player.videasy.net`, `vidora.su`, `multiembed.mov`, `embedmaster.link`, `embed.su`, `autoembed.co`, `111movies.com`, `vidbinge.com`, `fastcine.cc`, `addon.fastcine.cc`, `bcdnxw.hakunaymatata.com`, `sbcdnw.hakunaymatata.com`, `stravo.site`, `hyper.stravo.site`, `v2.stravo.site`, `cdn.stravo.site`, `iracemaflix-addon.eu.cc`, `apixtream-production.up.railway.app`, `muvibox.znzcloud.my.id`, `proxy.znzcloud.my.id`, `macdn.aoneroom.com`, `nightknight-cinema.nightknight24.workers.dev`, `hdhub.thevolecitor.qzz.io`, `pipe.boringways.workers.dev`, `supreme.aqvenr.workers.dev`, `965d83ef8484-stremio-latino.baby-beamup.club`, `79-182-27-188.sslip.io`, `watch.brstream.cc`, `vid7102402.hclod.qzz.io`, `s3.us-east-2.wasabisys.com`, `showbox.codiv.dpdns.org`, `froststream.cc`, `streamx.electron.al`, `pleiadesstream.duckdns.org`, `cotonetnet-cotonet.hf.space`, `boss.cotonet-net.workers.dev`, `stremio.yukistreams.xyz`, `bestcine.dpdns.org`, `lat-add.lzid.me`, `panal.lat-add.com`, `veyra.shardweb.app`, `bxstream.fun`, `stremy.eu`, `www.aistreams.org`, `cncverse.dpdns.org`, `stremverse1.alwaysdata.net`, `stream.pencarimovie.com`, `addon.notorrent2.workers.dev`, `flixnest.app`, `pengu.uk` |
| Genuinely dead on both router and public DoH (not blocked locally) | `api.imdbapi.dev`, `hdtoday.rs`, `moviesapi.club`, `streamprovider.byteful.me`, `vidly.to`, `vidsrc.hair`, `vidsrc.icu`, `vidsrc.vip`, `vidsrc.xyz`, `vidsrcapi.com`, `autoembed.cc` (NXDOMAIN); `www.vidking.net` (SERVFAIL) |
| The router's relay apexes have no address record; `prx-*` subdomains above resolve normally | `vmptp.online`, `vmpx.online` |

### Other candidates checked

Some leads came from the [CinePro provider survey](https://github.com/ChrisColeTech/giga-stream/blob/main/docs/15-CINEPRO-CORE-API.md)
and [AniFlow documentation](https://github.com/realmichaelstetson/AniFlow-API).
Results below describe this machine and test window. A failed request does
not establish that a service is permanently unavailable.

| Candidate | Observation and decision |
| --- | --- |
| Original WebStreamr (`webstreamr.hayd.uk`) | Manifest and movie/series requests redirected to the HTML retirement notice. Masoko is a separate working instance. |
| Masoko Vidmoly | Breaking Bad S01E01 delivered a 1600×900 H.264 segment. Fight Club and Game of Thrones returned 403 on the first segment after successful playlists. Inception returned 403 on the master. Too unreliable to register. |
| Masoko Vidrock, Vidlink, HubCloud | Vidrock duplicated an existing provider. Three of four Fight Club relays returned 502. Vidlink returned external/download links and HubCloud offered a large MKV. No verified independent HLS path. |
| AniFlow (`api.aniflow.cc`) | Homepage worked. Movie and TV JSON and playlist attempts for 550, 27205, 10378 and 1396 returned 404 or timed out. The 550 response reported no sources. |
| Cine.su / Koddo | The tested TMDB watch path returned 404. The homepage redirected to Koddo, where watch pages used site-specific IDs. No direct playlist verified. |
| Icefy | Movie and episode requests returned 403 with a Cloudflare challenge. |
| Tulnex | Icefy and Onion endpoints returned 429. |
| VidApi, VidZee, AnyEmbed, FshareTV | VidApi movie, VidZee server 0, AnyEmbed API root and FshareTV IMDb movie path returned 404. FshareTV homepage loaded. |
| MafiaEmbed | TLS hostname mismatch on `player.nhdapi.com`. |
| Popr, VidSrc.cc | Requests timed out. |
| VidSrc Hair, VidSrcAPI, Vidly.to, VidKing | DNS failures. |
| VidSrc.net and VidSrc-Embed.ru | TLS certificate validation failed. |
| EmbedFlix.top | Parked domain. |
| BingeAPI, VidFast.net, CineSrc.st | Embed HTML loaded. VidFast redirected to `.vc`. No standalone media verified. Sandboxed Chromium could not start for third-party page checks on this host. |
| Nuvio Streams and Stremio Direct Stream | Documentation review only. No public playback endpoint verified. |
| ID mapping alternatives | Anonymous TMDB external-ID requests returned 401, Cinemeta's TMDB movie path returned 404, and `api.imdbapi.dev` failed DNS. Cno exposed an IMDb ID for 550. Masoko accepts TMDB IDs directly, so no conversion service is required. |

### Second survey — Stremio add-ons

Another pass checked the HTTP-stream listings on
`stremio-addons.net` (pages 1–6), plus add-ons named in the CinePro/AniFlow
leads. Requests were made from this machine on 2026-12-26; availability may
vary by region and time. The four providers promoted from this pass are
documented above (`fenixflix`, `kydra`, `plavio` and `cinejoy`), along with
the extra Masoko language routes.

| Candidate | Observation and decision |
| --- | --- |
| FenixFlix | Registered as `fenixflix`. Verified MP4/HLS streams and player playback (see above). |
| Kydra Web | Registered as `kydra`. Verified Kratos MP4, Poseidon HLS and Atena HLS (see above). |
| PlavioHD | Registered as `plavio`. Verified MultiMovies, CineJoy · Nebula and MoviesBazar routes (see above). Add-on listing returned no series for Breaking Bad and times out intermittently. |
| CineJoy (Solara direct) | Registered as `cinejoy`. Verified movies and episodes via IMDb ID mapping (see above). |
| Masoko extra languages | RapidVid Turkish, Vidara German and Vidsonic German registered; Vidsonic's The Matrix offer failed the runtime check. |
| FastCine Grátis | Movie lookup returned only a Discord promotion link; the series lookup returned one MP4 on `addon.fastcine.cc/q/...`, which returned HTTP 429 on the probe. Not registered. |
| Hyper, Stravo, Stravo II | Offers were DASH or MP4 links on `bcdnxw.hakunaymatata.com`; direct range probes returned HTTP 426. Not registered. |
| Iracemaflix | Movie lookup for Inception returned 50 Xtream links; several plain-HTTP MP4 links on raw IPs probed as seekable (`Content-Range` 3.3–4.3 GB for Inception/Fight Club). Series lookups timed out and the links are unencrypted, rotating direct IPs, so it was not registered. |
| Muvibox (NoTorrent) | Returned one proxied MP4 through `proxy.znzcloud.my.id`; its range response was `video/mp4` but only 824,720 bytes, identical for both Inception and the Breaking Bad episode. Treated as a placeholder/sample, not registered. |
| NightKnight Cinema | Results were official trailers, not full films or episodes. Not registered. |
| HdHub | Returned HubDrive file pages and direct MKV/R2 links (large remuxes); no verified HLS/MP4 playback path. Not registered. |
| Pipe | Returned many torrent-style MKV results (infoHash, no direct HTTP URL). Not registered. |
| Supreme | Returned torrent infoHash results (Meteor provider) for movies and series, not direct HTTP media. Not registered. |
| Spanish Streams | Returned torrent infoHash results with Spanish/Latino audio labels. Not registered. |
| King Cine | Returned Brazilian Portuguese embed-player and R2 links; many hosts were unknown or duplicates and no route was independently verified. Not registered. |
| Showbox | Requires a personal FebBox cookie before returning streams. Not registered. |
| FrostStream | Requires personal authentication. Not registered. |
| StreamX | Returned only a configure notice (install name + salt needed); no streams without configuration. Not registered. |
| PleiadesStream | Returned empty stream lists for both test titles. Not registered. |
| Cotonet | Returned empty stream lists for both test titles. Not registered. |
| Yukistreams | Manifest states it is catalog-only and does not serve streams. |
| BestCine | Manifest requires Google account sign-in and exposes no resources by default. Not registered. |
| LAT-ADD | Manifest requires a user account/login for a personal install link. Not registered. |
| Veyra | Manifest is a reinstall notice requiring Discord login. Not registered. |
| BXStream | Manifest requires account creation (`configurationRequired: true`). Not registered. |
| Stremy | Manifest requires configuration (`configurationRequired: true`). Not registered. |
| AI Streams v2 | Manifest is discovery/metadata/recommendations; no stream endpoint verified. Not registered. |
| CNCverse Bridge | Manifest is a Cloudstream plugin bridge; movie and series stream queries returned HTTP 429 and no direct media was verified. Not registered. |
| StremVerse | Manifest types are live events/replays (`types: ["tv"]`), not general movies/series. Not registered. |
| PencariMovie | Movie and series queries timed out. Not registered. |
| NoTorrent (`addon.notorrent2.workers.dev`) | TMDB-ID movie/series requests returned empty streams; IMDb-ID requests returned data but its direct URLs returned HTTP 403 on range probes. Not registered. |
| Flix-Streams | Manifest supports streams, but IMDb/TMDB test requests returned HTTP 400. Not registered. |
| Pengu | Manifest loaded, but movie/series requests returned empty streams. Not registered. |
