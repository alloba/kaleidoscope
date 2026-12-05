# 1 - Shareable links

## Problem

The URL never changes, so there's no way to send someone the video you're watching, and a reload loses your place.

## Proposal

Keep the current video and category in the URL **hash**:

```
https://kaleidoscope.alexlbates.com/#c=wsg&v=wsg%2F--Remix_1742775460691.webm
```

- `v` is the full media key, `c` the category.
- A hash needs no server-side routing, so the S3 website origin and CloudFront stay as they are.
- `URLSearchParams` does the encoding both ways. Keys can contain `-` and `_`; archivist strips anything else.

### Writing the URL

In `onNowPlaying(key)`, call `history.replaceState(null, '', '#' + params)`.

`replaceState` is used instead of `pushState`, so the browser's Back button still leaves the site instead of stepping
through every video watched. See the open questions.

### Reading the URL on load

After the media list loads:

1. Parse the hash. If `c` names a category that exists, select it. Otherwise use the normal default (3).
2. If `v` is a key in that category: build the queue as usual, move `v` to the front, and play it. The shuffle
   continues after it.
3. If `v` isn't in the list: show a short message in the counter area for a few seconds ("That video is no longer
   available"), then play normally. Files do disappear: the dedupe/prune tools delete from S3, and versioning is off.
4. If `v` is valid but its folder isn't `c` (and `c` isn't `all`), use `c` anyway. Whoever made the link chose the category.

### Editing the hash by hand

Listen for `hashchange`. If `v` differs from what's playing, treat it like opening a link: play it next and append it to
history. The page's own `replaceState` calls don't fire `hashchange`, so this doesn't loop.

### Copy link

The plain way to share is copying the address bar. 9 adds a "Copy link" button using the same `buildShareUrl(key, category)`.

## Known issue (existing, not caused by this)

A folder named `all` in the bucket would collide with the made-up `all` category. There isn't one today. I won't
handle that here.

## Open questions

- **Should Back step through videos instead?** `pushState` would make the browser's Back button act as Previous,
  which some people would like, but leaving the site would then mean pressing Back once per video. Recommendation:
  `replaceState`. 

## Feedback 
  - Answer to open question - go with replaceState

## Test checklist

- [ ] The URL updates on every video change, including auto-advance.
- [ ] Copy the URL into a new tab: the same video plays first, in the same category, then shuffles on.
- [ ] A link with `c=all`: plays the video, then continues across all folders.
- [ ] A link with a made-up `v`: message shown, then normal playback.
- [ ] A link with a made-up `c`: falls back to the saved category / `all`.
- [ ] Editing the hash in the address bar to another valid key switches to it.
- [ ] Back after 10 videos leaves the site (or returns to the previous page).
