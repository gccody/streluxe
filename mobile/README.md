# Streluxe for iOS and Android

An Expo app for a Streluxe site you already run. It has the same accounts, profiles, lists and watch history as the
website, because it uses the website's own code for them (`../src/core`, `../src/player`, `../shared`). Members and
profiles are managed on the website.

It can't run in Expo Go: the player is a native module.

## Run it

```sh
bun install
EXPO_PUBLIC_STRELUXE_URL=https://your-site.example bunx expo run:android   # or run:ios, on a Mac
```

The address only fills in the sign-in screen; any site can be entered there, or paste an invitation link. Sites have
to use HTTPS, apart from `localhost`, `127.0.0.1` and `10.0.2.2` (the computer an Android emulator runs on).

You need the Android SDK (platform 37, NDK 27.1) with JDK 21, or Xcode with CocoaPods. The first `pod install`
downloads about 240 MB of mpv and FFmpeg builds, pinned with checksums in `modules/streluxe-player/ios/frameworks.txt`.

`bun run check` type-checks the app and tests the playback logic and sign-in address handling.

## Sign in another device

Choose **Sign in with your phone** on a TV or browser. On your phone, open **Settings → Sign in a TV or browser**.
Scan with the in-app camera or type the ten characters. Check the site, account, device and code before approving.
Use the same profile on each device to continue watching. Rebuild the native app after adding Expo Camera.

## Downloads

Choose **Download** on a title, or hold an episode tile to save that episode. This supports
direct MP4, MKV and WebM files served by your site. HLS playlists are excluded. Only save videos
you have permission to download.

Open **Settings → Downloads** for transfer progress, pause, resume, retry, cancellation, playback,
free space and removal. Downloads belong to the profile that saved them. After an offline launch,
open **Downloads** from the connection error screen and choose a profile. Watch positions sync
after you reconnect and sign in to the same site and account. If you launched offline, choose
**Try again** once the site is reachable. Removing a download preserves watch history.

Transfers can continue while the app is in the background. Android uses a foreground service,
and iOS uses a background URL session. If the app is terminated, reopen Downloads to resume.
Android can reuse partial files with byte-range support. iOS keeps pause data in memory because
it can include the session cookie. After a restart or an interruption, iOS may start from zero.
If iOS denies saving a background download, choose **Retry** to start over in the foreground.
Streluxe remembers that restriction for the site on this device. Keep the app open for these downloads.
Expired sources may require a retry. Signing out hides downloads until you sign in again.
Remove files first to reclaim space. Downloads are unavailable once the app learns that
parental controls are on.

## The player

`modules/streluxe-player` is a small Expo module around [mpv](https://mpv.io), which brings FFmpeg's demuxers and
decoders and libass for subtitles. The phone's hardware decodes what it can; the rest is decoded in software. That
adds, among others:

| | Beyond the built-in players |
| --- | --- |
| Containers | MKV, AVI, WMV/ASF, FLV, MPEG-TS and Ogg files |
| Video | HEVC and H.264 in 10 bits without hardware support, AV1, VP9, MPEG-2, MPEG-4 ASP (Xvid), WMV, ProRes, Theora (Android only) |
| Audio | DTS, TrueHD, AC-3, E-AC-3, Opus, Vorbis, FLAC, WMA |
| Subtitles | Embedded ASS/SSA, SRT and image subtitles, plus online WebVTT tracks during streaming |

In **Audio & subtitles**, choose a language or **Off**. The app remembers the choice and
uses the phone’s language for audio until you pick one. Online tracks marked **OpenSubtitles**
are fetched on selection and removed from the temporary cache when the stream closes.
Rebuild the native app for the new player command. Offline downloads do not include online tracks.

It doesn't play anything protected by DRM.

`src/player/controller.ts` decides what to play: it tries the next source when one fails or stalls, waits when the
phone is offline, resumes, and steps the quality down.

When the player finds [an intro, a recap or credits](../README.md), tap **Skip recap**, **Skip intro** or **Skip credits**.
Downloads keep matched times on this device after you play them online. If the next episode is also
downloaded, you can start it from the final credits without a connection.

### Picture in Picture

Leaving the app while a film plays moves it into a small window; there is a button for it too.

- **Android**: the activity itself shrinks. React Native doesn't draw while the app isn't in front, so the module
  lifts the video over the rest of the screen natively.
- **iOS**: apps may not use the graphics chip in the background. mpv therefore draws into memory, at most 1080p, and
  the frames go to an `AVSampleBufferDisplayLayer`, which the system can show in its window. Leaving the player's page
  closes the window.

### Looking into a problem

```sh
adb shell setprop log.tag.StreluxePlayer VERBOSE   # then reopen the player
adb logcat -s mpv
```

## Licences

The Android build of mpv ([libmpv-android](https://github.com/jarnedemeulemeester/libmpv-android)) is
GPL-3.0-or-later, so an Android app you give to others has to be offered under those terms. The iOS builds from
[MPVKit](https://github.com/mpvkit/MPVKit) are the LGPL ones, which ask you to let people replace the library; they are
linked statically. Check both before publishing in a store. `cacert.pem` is Mozilla's list of certificate authorities
from [curl.se](https://curl.se/docs/caextract.html); replace it now and then.
