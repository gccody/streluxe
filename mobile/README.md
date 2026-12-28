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

## Downloads

On a title page, choose Download for the movie or the indicated episode. Keep the app open while
the file transfers. Direct MP4, MKV and WebM files served by your site are supported. HLS playlists
are excluded. Only download videos you have permission to save.

Open **Settings → Downloads** to play or remove files, or choose **Downloads** from the connection
error screen after an offline launch. Offline positions stay on the device. Downloads are shared by
profiles on the same site and account. Signing out hides them until you sign in again. Remove them
first to reclaim space. Downloads are unavailable once the app learns that parental controls are on.

## The player

`modules/streluxe-player` is a small Expo module around [mpv](https://mpv.io), which brings FFmpeg's demuxers and
decoders and libass for subtitles. The phone's hardware decodes what it can; the rest is decoded in software. That
adds, among others:

| | Beyond the built-in players |
| --- | --- |
| Containers | MKV, AVI, WMV/ASF, FLV, MPEG-TS and Ogg files |
| Video | HEVC and H.264 in 10 bits without hardware support, AV1, VP9, MPEG-2, MPEG-4 ASP (Xvid), WMV, ProRes, Theora (Android only) |
| Audio | DTS, TrueHD, AC-3, E-AC-3, Opus, Vorbis, FLAC, WMA |
| Subtitles | ASS/SSA with their styling, SRT and image subtitles inside the file |

It doesn't play anything protected by DRM.

`src/player/controller.ts` decides what to play: it tries the next source when one fails or stalls, waits when the
phone is offline, resumes, and steps the quality down.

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
