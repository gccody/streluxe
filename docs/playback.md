# Playback reliability

In the owner dashboard, open **Playback health** and select **web**, **ios** or **android**.
The dashboard evaluates each player separately over the last seven UTC days, including today.
**All** shows every platform warning alongside combined totals. A quiet dashboard can also mean
too few samples, particularly after an upgrade.

| Measure | Target per platform | Minimum data for a warning |
| --- | --- | --- |
| Source start success | At least 95% | 20 starts or failed starts in total |
| 95th percentile startup time | At most 10 seconds | 20 timed starts |
| Successful automatic fallback | At least 80% | 5 fallback attempts |
| Buffering per hour played | At most 30 seconds | 1 hour of playback |

These are operating targets. A successful fallback counts as a failed attempt on one source
and a start on another. Startup includes lookup and any failed attempts before the first
picture. Later source switches measure time from the switch. The web player excludes time
waiting for a user gesture when autoplay is blocked. Times are rounded up to 250 ms for
percentiles. Older samples without timing buckets still contribute to the mean.

## Investigating a warning

- **Slow startup** — compare cached and uncached lookup times, then inspect startup by source.
  Lookup totals cover all platforms. A stalled lookup times out after 45 seconds. The player
  keeps looking for backup sources if one background snapshot fails.
- **Failed starts** — compare failures and early interruptions by source. Automatic mode uses
  recent results on this device, then platform history when available. A new source gets eight
  seconds to start when a fallback is available. Measured performance adjusts this to 6–16
  seconds. A last source gets 20 seconds.
- **Failed fallback** — a failed early offer triggers one complete lookup, preserving the
  playhead and prioritizing untried offers. If only previously tried IDs return, they may
  now have renewed URLs. A manually chosen source stays selected until the viewer changes it.
- **Buffering** — compare stall counts with early interruptions. After 12 seconds of continuous
  buffering the player attempts recovery. An offline device waits for connectivity and retries
  the same source. Pausing suspends the stall timeout.

## Regression checks

Run `bun test tests/playback.test.ts mobile/tests/controller.test.ts` for simulated timeouts,
source failures, recovery, timing and threshold checks. Run `bun run test:e2e` for synthetic
Chromium playback with an isolated local database. The browser check requires a working second
source to play within ten seconds of the original request.

For a native release, exercise both iOS and Android with a local test video. Interrupt Wi-Fi
while buffering, wait for the offline message, reconnect and verify the same position resumes.
Repeat with a failing first source and a working second source. Confirm the dashboard shows
the correct platform, a single fallback and a single recovery.
