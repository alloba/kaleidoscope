# 11 - Autoplay fallback

## Problem

The `<video>` has the `autoplay` attribute. Browsers block autoplay **with sound** until the user has interacted with
the site (Chrome has an engagement score, Safari and Firefox are stricter). On a first visit the page loads, picks a
video, and sits there paused with nothing explaining why. It looks broken.

Once the user has clicked anything, auto-advance on `ended` is allowed, so this only affects the first video.

## Proposal

Remove the `autoplay` attribute and start playback explicitly in `playKey`, handling the promise that `play()` returns:

```js
async function startPlayback(video) {
    try {
        await video.play()
    } catch (err) {
        if (err.name !== 'NotAllowedError') throw err   // a real load error: the 'error' handler deals with it
        showStartOverlay()
    }
}
```

### What to show when it's blocked

A full-stage overlay with a large ▶ button: "Click to start". Clicking it (or any key from 2) hides the overlay and
calls `play()` again. That click counts as the interaction, so sound is allowed and every later video plays.

The alternative is to start muted (muted autoplay is always allowed) and show a "Tap for sound" button. It gets
something moving sooner, but this content is sound-driven, so a silent start gives the wrong first impression. And
it needs care not to save the forced mute (see 3).

### Details

- `playsinline` (added in 10) is also needed for iOS to autoplay at all.
- When 8 is in place, every swap goes through `playKey`, so this handles both elements.
- The overlay waits for the media list: while loading, the counter's loading message shows as it does now.

## Open questions

- **"Click to start" or "start muted"?** Recommendation: click to start, for the reason above.

## Feedback 

- answer to open question - click to start is good. 

## Test checklist

- [ ] Chrome in a fresh profile / incognito: overlay shows, one click starts the video with sound, auto-advance
      keeps working.
- [ ] Firefox with autoplay set to "Block audio and video": same.
- [ ] Safari / iOS: same, and the video plays inline.
- [ ] A returning Chrome profile that's allowed to autoplay: no overlay, plays straight away.
- [ ] A broken first file: skipped by the error handler, no overlay shown by mistake.
