# Streluxe for Roku

This BrightScript and SceneGraph channel works with the same HTTPS site and
[temporary playback links](../../docs/casting.md) as Streluxe for Apple TV.
There is no separate media server to run.

## Install

Use a Roku with [developer mode enabled](https://developer.roku.com/dev/docs/developer-setup).
**Sideloading replaces the current developer channel**, including Sports IPTV if
you have it installed. You can switch back by sideloading its ZIP again.
Sign out before switching channels on a shared Roku.

From the repository root, with Bash, FFmpeg, zip and curl available, run
`tv/roku/tools/deploy.sh ROKU_IP`. Replace `ROKU_IP` with the TV's address.
Enter the Roku developer password at the prompt. You can also run
`tv/roku/tools/package.sh` and upload `tv/roku/out/streluxe.zip` using the TV's
developer installer. Packaging uses the web app's icon and includes only the
manifest, channel code and generated images.

## Watch

1. Check the site shown on the sign-in screen. For a self-hosted instance,
   select **Change site** and enter its HTTPS origin without a path.
2. Select **Sign in with your phone**. In the mobile app, go to **Settings →
   Sign in a TV or browser**. Scan or type the code and confirm within three minutes.
   You can also select **Enter sign-in key** and enter your 43-character Streluxe key.
   Redeem an invitation on the website first. The channel keeps the site and
   session in the Roku registry. It does not save the sign-in key.
3. Use the arrows to move between rows and titles. Press **OK** to play a movie
   or choose a season and episode. Press **✱** to search. **Back** from the
   catalog focuses the top menu. Choose **Home** to clear a search.
4. Use the native playback controls to pause, seek and resume. When a skip button
   appears, press **OK** to skip the section or **Down** to keep watching.
   **Next episode** appears during final credits when available. **Back** closes
   playback and requests revocation of the link. If the channel closes abruptly,
   a link can remain valid until replaced, signed out or expired (at most six hours).
5. In **Account**, choose **Sign out** to revoke the session on the server.
   **Forget session on this Roku** only clears local access and works offline.

Playback supports MP4 and HLS with codecs your Roku can decode. The player tries
the next compatible source on an error or after 22 seconds waiting for playback.
Family accounts stay in child mode. Manage approved titles on the website.
Choose a profile to share progress with web and mobile. Open Home to refresh Continue Watching and Watched. Downloads are only available on mobile.

## Validate

From the repository root, with BrighterScript and the brs interpreter on PATH,
run the following commands. Neither tool is required to package the channel.

```sh
(cd tv/roku && bsc --createPackage false --copyToStaging false)
(cd tv/roku/tests && brs ../components/Model.brs ModelTest.brs)
```

On a TV, test sign-in, relaunch with a saved session, Home, search with a plus
sign, movie playback, a series with upcoming episodes, pause and resume, Back
and sign-out. Use a test account and a video you have permission to play.
