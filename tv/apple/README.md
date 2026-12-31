# Streluxe for Apple TV

This SwiftUI app runs on tvOS 17 or later. Open `StreluxeTV.xcodeproj` in Xcode 16 or
later, select your development team under **Signing & Capabilities**, and choose a
paired Apple TV or tvOS simulator. It has no third-party dependencies.

## Watch

1. Check your site's HTTPS address and choose **Sign in with your phone**.
   In the mobile app, open **Settings → Sign in a TV or browser**. Scan or enter
   the code and confirm within three minutes. You can also use your 43-character key.
   Redeem invitations on the website first. Apple TV stores the session in the device
   keychain. The sign-in key stays out of storage.
2. Browse **Home** or use **Search**. Select a movie and press **Play**, or select a
   show, choose a season and press the episode you want. Scheduled episodes are hidden
   when the catalog lists their future air date.
3. Use the Siri Remote for AVKit playback controls. When timestamps are available, select
   **Skip intro**, **Skip recap** or **Skip credits**. **Next episode** appears during final
   credits if another episode is available. Press **Back** to exit.
4. Open **Account** to sign out. If the site is unreachable at launch,
   **Forget this session** removes the local session only.

Sources with audio matching the Apple TV language are tried first. During playback, open
**Online subtitles** in the transport bar to choose an available language or **Off**.
This setting carries over to the next video. AVKit handles embedded captions separately.

The site must have the [casting API](../../docs/casting.md) and its database migration.
The app requests temporary playback links for HLS and MP4. It tries another source if
AVKit rejects the first or waits 18 seconds for data. A new link replaces the previous
one for the TV session. The current link can remain valid after closing the player until
the next grant, sign-out, revocation or expiry.

When parental controls are enabled, this client stays in child mode. Catalog artwork
and descriptions remain visible. Only approved titles can play. Manage approvals on
the website. Choose a profile to sync progress with web and mobile. Home shows Continue Watching and Watched. Downloads are only available on mobile.

## Build and check

From this directory on a Mac with Xcode and the tvOS SDK, build an unsigned app for
each destination. To run the app on a physical device, use a signed build in Xcode.

```sh
xcodebuild -project StreluxeTV.xcodeproj -scheme StreluxeTV \
  -destination 'generic/platform=tvOS' -derivedDataPath ./build CODE_SIGNING_ALLOWED=NO build
xcodebuild -project StreluxeTV.xcodeproj -scheme StreluxeTV \
  -destination 'generic/platform=tvOS Simulator' -derivedDataPath ./build CODE_SIGNING_ALLOWED=NO build
```

The macOS fixture exercises the same Swift client without using a real site or account.
It checks authentication, query encoding, the catalog, available episodes, supported
formats, playback link validation, denied access and logout.

```sh
mkdir -p build
xcrun swiftc App/Client.swift Tests/ClientFixture.swift -o build/check
./build/check
```

On a device, check login, relaunch with the saved session, navigate both tabs with the
remote, play a permitted test movie and a series episode, and test **Back** and sign-out.
Verify that a title outside a child account's approved list shows an error.
