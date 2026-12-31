# Play on TV

Open the website over HTTPS and start a film or episode. Choose **Play on TV** at the top of the player.
The button appears for MP4, WebM and HLS sources served through Streluxe. If it's missing, check
**Speed and source** for another version. The TV must be able to reach the site and decode the video
and audio. The sender does no transcoding.

- In Chrome, choose **Google Cast** and select a nearby receiver. The first press loads Google's
  [Web Sender SDK](https://developers.google.com/cast/docs/web_sender/integrate). If the browser
  needs another click to open its device list, choose **Google Cast** again.
- In Safari, choose **AirPlay**, then **Choose AirPlay device** to open the
  [system route picker](https://developer.apple.com/documentation/webkitjs/adding_an_airplay_button_to_your_safari_media_controls).
  This option appears when Safari supports both the picker and native playback of the selected format.

Choose an online subtitle in **Audio and subtitles** before opening **Play on TV**.
The sender includes available WebVTT tracks with the temporary video link. Display depends
on the receiver and its caption settings. Revoking the link also blocks further subtitle downloads.

Leave the sender open to pause, resume, skip ten seconds and sync viewing progress. **Stop casting**
returns playback to the browser at the TV's last reported position. If the receiver cannot play the
file, try a different source. A device that blocks third-party scripts may block Google Cast.

## Privacy and access

A receiver gets a temporary link for one stream. Treat this link as private. Anyone who has the link
can request the video until it expires or is revoked. The receiver needs no sign-in key or browser
session cookie. A new link replaces the previous one for this session, including other tabs. Closing
the casting dialog requests revocation. The server also enforces a six-hour maximum and the signed-in
session's expiry. Switching between child and adult access invalidates that session's link.
Media already sent to the TV may keep playing from its buffer.

## Using a remote

Open the website with `?tv=1` or enable **TV mode** in Settings. Use the directional pad to move
focus and **OK** to select a control. **Back** closes the current panel before leaving the player.
Play, pause, stop, rewind, fast-forward, next and caption buttons work when the browser reports the
corresponding media keys. The player also recognizes legacy
[Samsung](https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html)
and [LG](https://webostv.developer.lge.com/develop/guides/magic-remote) key codes.
Hold rewind or fast-forward to repeat ten-second jumps.

## Checking a release

Run `bun test tests/casting.test.ts` and the browser suite described in the [README](../README.md#browser-tests).
The browser test uses a synthetic clip, simulated receiver APIs and real local database grants.
For a hardware check, use a permitted clip on a site reachable from both devices. Start in the
middle, select the TV, verify that sound moves to the TV, pause and seek, then stop casting.
Check that the local player resumes at the new position and the saved position reaches a second device.
Repeat with a disconnected receiver and check that playback can continue locally.
