# 8 - Preload the next video

## Problem

Every change of video sets a new `src` on the single `<video>` element and waits for S3 to start sending it. Files
average about 4 MB (77 GB / 19.7k files), so there's a visible blank pause on each Next or auto-advance.

## Proposal

Use **two `<video>` elements** and swap between them:

- **active:** visible, playing.
- **standby:** hidden, `muted`, `preload="auto"`, loading `peekNext()` (the key `next()` would play).

On `next()`, if the standby element holds that key, swap which one is visible and play it. Otherwise (going back
through history, or the queue changed) load the key into the active element the normal way.

### Why not something simpler

- **A hidden element that only warms the cache.** Browsers fetch video with range requests and often don't reuse
  them for a second element, so the main element ends up downloading again. Swapping the element itself is reliable.
- **`<link rel="preload" as="video">`.** Browser support is poor and inconsistent.
- **`fetch()` into a blob URL.** It would work (CORS allows GET), but it holds whole files in memory and loses
  streaming. With two elements the browser keeps managing the buffer.

### Details

- **When to preload:** after the active video fires `canplaythrough`, so the preload doesn't take bandwidth from what's
  on screen.
- **Skip it** when `navigator.connection?.saveData` is set.
- **Discard the preload** when its key stops being next (category switch, a link opened, history changes):
  `removeAttribute('src'); load()` cancels the download.
- **Swapping:** copy `volume` and `muted` onto the incoming element, set `currentTime = 0`, swap the CSS class, call
  `play()` through `playKey` (11 handles its promise), then pause and empty the outgoing element.
- **Events:** `ended`, `error` and `playing` listeners go on both elements, and handlers do nothing unless
  `event.target` is the active element. An error in the standby element adds its key to `badKeys` and preloads the
  one after.
- **Everything else** that refers to `#video-area` (3, 2, 11) uses a `activeVideo()` helper instead.
- **Only the next one** is preloaded, not the previous: going back is rarer, and the browser often still has it cached.

## Open questions

- **Preload more than one ahead?** Recommendation: no. One is enough to hide the gap, and more wastes data on skips.

## Feedback 

- open question - agreed, loading only 1 is fine. 

## Test checklist

- [ ] Throttle to "Fast 4G" in devtools: Next after the current video has buffered starts almost immediately.
- [ ] The network panel shows the next file loading only after the current one can play through.
- [ ] Switch category while a preload is running: that request is cancelled.
- [ ] Volume and mute carry over on each swap.
- [ ] A blocked next file: skipped without being shown, and the one after it is preloaded instead.
- [ ] Previous still works (it loads normally) and Next afterwards is still instant once preloaded.
- [ ] Memory in a long session (100+ videos) stays flat.
