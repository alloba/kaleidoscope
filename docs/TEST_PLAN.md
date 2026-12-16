# Test plan

Manual regression plan for the Kaleidoscope page. Run it before merging any change to `src/`. There is no
automated suite and no build step; the page talks to the live public S3 bucket.

Per-feature details and rationale live in the numbered plans (`01-…` to `11-…`); this file is the consolidated,
runnable checklist. Mark a section "n/a" only if the change cannot affect it.

## Setup

```
cd src && python -m http.server 8000      # open http://localhost:8000
```

- Use a Chromium browser with devtools open (Console and Network tabs). **Pass criterion for every section: no
  uncaught errors in the Console** (failed media requests that the page skips are expected).
- Start from a clean state: in devtools run `localStorage.clear()` and reload, unless a step says otherwise.
- Also run the smoke test (section 1) in Firefox, and on a phone or devtools device mode when `index.html`,
  `style.css` or touch/fullscreen code changed.
- Optional syntax check: `node --check src/index.js && node --check src/ContentClasses.js`.

## 1. Smoke test (always run)

- [ ] Page loads, shows "Fetching Content. Please Wait..." then a category list and a counter.
- [ ] A video starts (or the "Click to start" overlay appears; one click starts it with sound).
- [ ] Next and Previous buttons change the video; Previous is disabled on the first video.
- [ ] Video ends: the next one starts automatically.
- [ ] Console has no uncaught errors.

## 2. Loading and categories

- [ ] A radio-style pill exists per top-level bucket folder plus `all`; `all` is the default on a clean profile.
- [ ] Selecting a category plays only files from that folder; `all` mixes folders.
- [ ] `.archivist-*` sidecar files never play or appear in the counter.
- [ ] Network: each folder's `.archivist-index.json` is requested (small, parallel). Block one index request in
      devtools: that folder still loads via a direct listing. Block the bucket-root listing: counter shows "Failed to load the media list. Try refreshing the page."
      rather than hanging.
- [ ] Switching category keeps history (see 3) and rebuilds the queue.

## 3. Navigation and history

- [ ] Next at the end of a small category wraps to a fresh shuffle, not the same order.
- [ ] Previous on the first video is disabled and does nothing via keyboard.
- [ ] Watch 3 in category A, switch to B, watch 2, press Previous 3 times: you are on the second-to-last A video.
      Next then walks forward through the same history, then continues B's queue.
- [ ] Block one media URL (devtools request blocking): Next skips it; Previous over it skips backward.
- [ ] Go offline after load: after 10 consecutive load failures the counter shows "Unable to load media." and it stops cycling.
- [ ] The counter reads `pos / total`, plus `· N back` when stepped back in history, plus `· N new` (or `· all seen`).

## 4. Shareable links

- [ ] The URL hash (`#c=<category>&v=<key>`) updates on every change, including auto-advance, without adding
      history entries (Back after 10 videos leaves the site).
- [ ] Open the URL in a new tab: same video first, same category, then shuffles on.
- [ ] `c=all` link: plays the video, continues across all folders.
- [ ] Made-up `v`: the notice "That video is no longer available." shows for ~4s, then normal playback. Made-up `c`: falls back to `all` on load.
- [ ] Edit the hash to another valid key in the address bar: switches to it.
- [ ] Overlay "Copy link" puts a URL on the clipboard that opens the same video.

## 5. Keyboard shortcuts

- [ ] `→` and `n` = next; `←` and `p` = previous, with focus on the body, on the video (arrows must not seek), and
      on a category pill (arrows move between pills instead; `n`/`p` still work).
- [ ] Ctrl/Cmd/Alt/Shift combinations (e.g. Ctrl+←, Cmd+R) are untouched.
- [ ] Shortcuts do nothing while typing in a text input/select, if any exist.
- [ ] Clicking a pill with the mouse, then pressing `←`/`→`, navigates videos (focus was released).

## 6. Remembered settings (localStorage, keys prefixed `kaleidoscope.`)

- [ ] Set volume to ~0.6, reload: volume is ~0.6. Mute, reload: still muted.
- [ ] Category is not persisted: pick a non-default category, reload with an empty hash: `all` is selected.
      (The hash, section 4, is what restores a category.)
- [ ] `localStorage['kaleidoscope.volume']='abc'`, reload: default volume (0.2).
- [ ] Only `kaleidoscope.volume`, `.muted` and `.seen` are written to localStorage (no category key).
- [ ] Browser with site data blocked: page still plays at default volume, no errors.

## 7. Skip seen

- [ ] Watch 5 videos in one category, reload, select it: none of those 5 are in the first 100 played.
- [ ] The counter's "N new" figure ("all seen" at zero) drops by one per new video and does not change when replaying via Previous/Next history.
- [ ] A bogus key added to `kaleidoscope.seen`, then reload: it is pruned.
- [ ] Seen state is saved ~5s after a video starts, or on page hide: wait 6s (or switch tabs) before reloading when testing persistence.
- [ ] "reset seen": a confirm dialog ("Forget which videos have been watched in this browser?") appears; Cancel changes nothing, OK returns "N new" to the category total and reshuffles.
- [ ] Storage blocked: plays normally, no errors shown.

## 8. Preload and element swap

Two `<video>` elements: one active, one standby that loads the next key. Console logs "Preloading <key>" / "Dropping preload of <key>" / "Preload failed for <key>, skipping it".

- [ ] Throttle to "Fast 4G": Next after the current video has buffered starts almost immediately.
- [ ] Network: the next file is requested only after the active video fires `canplaythrough`.
- [ ] Switching category (or anything that changes the upcoming key) during a preload cancels that request ("Dropping preload").
- [ ] Volume and mute carry over on every swap (change them, press Next, check). The standby loads muted; it is unmuted/volume-matched only on swap.
- [ ] A standby file that errors is skipped (never offered again this session) and the following one is preloaded.
- [ ] Previous loads normally (no swap); Next afterwards is instant once preloaded.
- [ ] Fullscreen: while the video is fullscreen no preload happens and any pending one is dropped; Next loads into the same element (fullscreen persists). Leaving fullscreen resumes preloading once the current video is buffered.
- [ ] DevTools "Save-Data" / `navigator.connection.saveData` true: nothing is preloaded.
- [ ] Long session (~100 videos, e.g. hold `n`): no growth in memory, no leaked `<video>` src or stuck requests.

## 9. File overlay and actions

- [ ] Overlay (top left) shows the file name (full key as hover tooltip), then `folder · added <date>`. Check names
      with a timestamp, with an md5 suffix, and with neither. If the date cannot be read (CORS/network error) the
      line shows the folder only, with no error.
- [ ] Date for a timestamped file matches S3 `LastModified` (spot-check one).
- [ ] While playing, the overlay fades (and the cursor hides) after 3s without mouse move/touch/keypress; any of
      those, or pausing, brings it back. It never fades while paused.
- [ ] "Copy link" shows "Copied" for 2s and the clipboard holds a working share link (over http, non-localhost, the
      textarea fallback or a notice with the URL is used).
- [ ] In native video fullscreen the overlay may not be visible (it is not inside the fullscreen element); note the
      actual behaviour.
- [ ] "Open file" opens the media in a new tab. "Download" saves a playable file with its original name
      (Chrome and Firefox); the button reads "Downloading…" and is disabled meanwhile. If the fetch fails the file
      opens in a new tab instead (log: "Download failed").
- [ ] Clicking the video around the overlay still reaches the native controls.

## 10. Layout, mobile, fullscreen

- [ ] Desktop 1080p, a 4:3 window and an ultrawide window: video letterboxed, never cropped, nothing overlaps.
- [ ] Phone/device mode, portrait and landscape: no page scroll, category pills scroll sideways, buttons tappable.
- [ ] Swipe left = Next, swipe right = Previous (touch, single finger). Needs horizontal travel of at least 60px and more horizontal than vertical movement; a short or mostly-vertical drag does nothing.
- [ ] A swipe starting in the bottom 48px of the video (the seek bar) is ignored; dragging the seek bar does not change video. A two-finger touch does not trigger a swipe.
- [ ] iOS Safari: video plays inline (not forced fullscreen).
- [ ] Fullscreen: video and overlay show, categories and controls hidden; Esc exits.
- [ ] Tab through the page: every control has a visible focus state.

## 11. Autoplay fallback

- [ ] Fresh/incognito Chrome: "Click to start" overlay appears; one click starts with sound and auto-advance then
      keeps working.
- [ ] Firefox with autoplay set to "Block audio and video": same.
- [ ] Safari/iOS: same, inline.
- [ ] Returning profile allowed to autoplay: no overlay, plays immediately.
- [ ] The "Click to start" overlay appears only when play() is rejected with NotAllowedError; starting via n/p keys
      also hides it.
- [ ] A broken first file is skipped by the error handler without showing the overlay.

## 12. Deploy sanity (after a deploy, or when `deploy-site.yml` changes)

- [ ] `curl -sI https://kaleidoscope.alexlbates.com/index.js` shows `cache-control: no-cache` (repeat for
      `index.html`, `style.css`, `ContentClasses.js`).
- [ ] Hard-load the live site and repeat section 1; confirm no CORS errors in the Console on overlay date fetches.
