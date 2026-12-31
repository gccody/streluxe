# Streluxe for Roku

This BrightScript and SceneGraph channel works with the same HTTPS site and
[temporary playback links](../../docs/casting.md) as Streluxe for Apple TV.
There is no separate media server to run.

## Install

Use a Roku with [developer mode enabled](https://developer.roku.com/dev/docs/developer-setup).
**Sideloading replaces the current developer channel**, including Sports IPTV if
you have it installed. You can switch back by sideloading its ZIP again.
Sign out before switching channels on a shared Roku.

From the repository root, with Bash, zip and curl available, run
`tv/roku/tools/deploy.sh ROKU_IP`. Replace `ROKU_IP` with the TV's address.
Enter the Roku developer password at the prompt. You can also run
`tv/roku/tools/package.sh` and upload `tv/roku/out/streluxe.zip` using the TV's
developer installer. The package has the manifest, the channel's code and the
fonts and images in this directory, and nothing else.

## Watch

1. Check the site shown at the bottom of the sign-in screen. For a self-hosted
   instance, select **Change site** and enter its HTTPS origin without a path.
2. In the mobile app, go to **Settings → Sign in a TV or browser**. Scan or type
   the code on the TV and confirm within three minutes. You can also select
   **Use a sign-in key** and enter your 43-character Streluxe key.
   Redeem an invitation on the website first. The channel keeps the site and
   session in the Roku registry. It does not save the sign-in key.
3. Move with the arrows. **OK** opens a title, and in **Continue Watching** it
   plays right away; there **✱** opens the title, for example to remove it from the
   row. Anywhere else **✱** opens the search, which finds titles, people and genres.
   **Play** on the remote plays whatever has the focus. **Back** returns to the top of
   a page and then to the page before.
4. Press **Up** at the top of a page for the navigation bar. It has Home, TV
   Shows, Movies, My List, search and, behind your picture, the settings. The rows,
   their order and the suggestions are the ones the website shows for your profile.
5. While a video plays, **OK** or an arrow up or down brings up the controls: pause,
   ten seconds back or forward, start over, the next episode, all episodes, audio
   and subtitles, and the picture quality and sources. **Left** and **Right** move
   through the video, faster when held; **Rewind** and **Fast forward** speed up with
   every press until **OK** or **Play**. **✱** goes straight to audio and subtitles
   on a Roku player; a Roku TV keeps that key for its own settings during a video.
   When **Skip intro** or **Next episode** appears, press **OK** to use it. With a
   voice remote you can also say "skip intro", "next", "pause" or "rewind 30 seconds".
   **Back** closes one thing after the other: the panel, the controls, then playback,
   which requests revocation of the link. If the channel closes abruptly,
   a link can remain valid until replaced, signed out or expired (at most six hours).
6. In the settings you can switch profile, turn off the automatic next episode,
   prefer the highest quality over a fast start, and sign out. Signing out revokes
   the session on the server if it can be reached, and clears it from the Roku.

Sources with audio matching your saved preference or Roku language appear first.
The audio language, subtitles, their size and the speed you pick are kept in your
profile, for the website and the phone too. Subtitles that a video lacks come from
OpenSubtitles, through the same temporary link as the video. Unless
subtitles are on in your profile, the caption setting of the Roku applies, and it returns
when you leave a video. The speed can only be changed on a Roku that supports it. Playing on another
screen, picture in picture and full screen are for phones and browsers.

Playback supports MP4 and HLS with codecs your Roku can decode. The player tries
the next compatible source on an error or after 22 seconds waiting for playback. A source
you chose yourself is only replaced when you say so. Without a connection it waits and
goes on from the same place.
Family accounts stay in child mode. Manage approved titles on the website.
Progress, lists and searches are shared with web and mobile. The channel picks up what
changed there when you return to Home, TV Shows, Movies or My List, and when the
screensaver ends. Downloads are only available on mobile.

## How it is built

- `components/StreluxeScene` holds the artwork behind everything, the navigation
  bar and a stack of screens. Screens tell it what should happen next.
- `components/screens` has one component per screen, and `components/widgets` the
  parts they share. `core/Style.brs` has the type, movement and sounds.
  `widgets/Focus.brs` tells a screen which item is getting the focus while the
  list still moves; the lists of Roku itself only say so afterwards.
  `widgets/Glyphs` has the letters of all sizes of type drawn right after the start.
- `screens/PlayerScreen` has three scripts: `PlayerScreen.brs` finds something that
  plays and keeps it playing, `PlayerControls.brs` has the keys and moving through the
  video, and `PlayerChoices.brs` what the viewer can choose. Roku's own player interface
  is off, and its `Video` never gets the focus. `core/Languages.brs` names the tracks by
  the same rules as `src/player/tracks.ts`. Change them together.
- `components/core/ApiTask` is the only background thread. It makes every request,
  keeps the account and the catalog in memory and builds the lists, so that the
  thread that draws never waits. When the focus rests on a title for a moment, it
  fetches what its page needs ahead of time. When something new came in by itself,
  the screen on show asks again and replaces only the rows that changed.
  `core/Catalog.brs` picks the rows by the same rules as `src/core/catalog.ts`.
  Change them together.
  `core/Png.brs` tells the title logos that are too dark for this background.
- `components/Model.brs` has small functions without side effects that everything
  else uses.
- `tools/artwork.py` draws `fonts/` and `images/` from the web app's font, icons
  and colors. Run it after changing one of those; packaging doesn't need it.

A TV does a few things that a simulator doesn't show. Keep them in mind:

- It stops for about 10 ms for every letter that appears in a size for the first
  time. That is why there are only a few sizes, each with a name in `core/Style.brs`.
- It draws nothing that is behind something opaque, not even ahead of time.
- A label with a height leaves out every line that doesn't quite fit, whatever its
  `maxLines` says.
- It draws marks that a browser hides, such as a soft hyphen, as boxes. `letter()`
  takes them out, and `paragraph()` does the same with line breaks in descriptions.
- An observed field that holds a node also reports every change inside that node.
  That is why requests travel in an associative array.
- `roBitmap` stops the picture for a tenth of a second, whichever thread uses it.
- Only the main thread and tasks can play sounds.
- `setFocus` on a screen leaves the focus with whatever has it inside, even out of
  sight. The player has an empty node, `keys`, to give it to instead.
- A video that failed says "error" and then "finished", when the next one may already
  have been started. See `m.unheard` in `PlayerScreen.brs`.
- `seek` goes to the start of a segment unless `seekMode` is "accurate", and a paused
  video plays on after it, whatever `autoplayAfterSeek` says.
- `playStart` past the end plays the last two seconds.
- `minBandwidth` and `maxBandwidth` with nothing between them are an error, and the
  bandwidth in the playlist isn't exactly what they are compared with.
- The items of a `RowList` see `rowListHasFocus`, those of a grid `gridHasFocus`.

## Validate

From the repository root, with BrighterScript and the brs interpreter on PATH,
run the following commands. Neither tool is required to package the channel.

```sh
(cd tv/roku && bsc --createPackage false --copyToStaging false)
(cd tv/roku/tests && brs ../components/Model.brs ModelTest.brs)
(cd tv/roku/tests && brs ../components/Model.brs ../components/core/Languages.brs LanguagesTest.brs)
(cd tv/roku/tests && brs ../components/Model.brs ../components/core/Catalog.brs CatalogTest.brs)
(cd tv/roku/tests && brs ../components/core/Png.brs PngTest.brs)
```

On a TV, test sign-in, relaunch with a saved session, Home, search with a plus
sign and for a person, movie playback, a series with upcoming episodes, the change
to the next episode, pause and resume, every button of the player's controls, a video with
several audio tracks and subtitles, Back and sign-out. Use a test account and a
video you have permission to play.
