# 7 - Don't replay what you've seen

## Problem

Each visit is a fresh, independent shuffle. With 19.7k files (`wsg` 13,532, `comfy` 3,702, `gondola` 2,524),
someone who comes back often keeps seeing videos they've already watched, while thousands they haven't stay buried.

## Proposal

Remember which keys this browser has played, and put unseen files first.

### Storage

- `kaleidoscope.seen`: a JSON array of keys.
- Size: keys average about 45 characters, so even the whole library is about 900 KB. That's under the roughly 5 MB
  localStorage limit, and nobody gets close in practice.
- On load, after the media list arrives, drop any saved keys that no longer exist (pruned files), so the list can't
  grow without bound from deleted files.
- If a write fails (quota or blocked storage), log it and carry on. The feature degrades to plain shuffling.

### When a video counts as seen

When it fires `playing`, in `onNowPlaying`. Skipping something after a second still counts: you've judged it.
Files that fail to load are never marked.

The in-memory `Set` is written back to localStorage at most once every few seconds and on `pagehide`, rather than on
every video.

### Ordering

This fills in the `orderForPlayback(keys)` hook from 4:

```js
function orderForPlayback(keys) {
    const unseen = keys.filter(k => !seen.has(k))
    const seenKeys = keys.filter(k => seen.has(k))
    return shuffleArrayIntoNew(unseen).concat(shuffleArrayIntoNew(seenKeys))
}
```

When every file in a category has been seen, this is just a normal shuffle. A shared link (1) still plays its video
first, whether you've seen it or not.

### Showing it

The counter adds the unseen count for the active category: `57 / 3,702 · 3,120 new`. When that reaches 0 it reads
`all seen`.

### Resetting

Add a small "Reset seen" control next to the counter (or in the bar from 10), behind a `confirm()`. It clears the
list and rebuilds the queue.

## Open questions

- **Count as seen on start, or only after N seconds / on finish?** Recommendation: on start. It's simpler, and quick
  skips mean "don't show me this again" anyway.
- **Expire old entries** (e.g. allow a repeat after 6 months)? Recommendation: not now. Storing a timestamp per key
  later is a small change if it turns out to be wanted.

## Feedback 

- open question answers: 1 - on start. 2 - agree, dont bother with expiring. 

## Test checklist

- [ ] Watch 5 videos in `gondola`, reload, pick `gondola`: none of the 5 comes up in the first 100.
- [ ] The unseen count drops by one per new video, and doesn't change when replaying through history.
- [ ] Put a key that doesn't exist into `kaleidoscope.seen`, reload: it's removed.
- [ ] Reset seen: the count goes back to the category total.
- [ ] Storage blocked: plays normally with no errors shown.
