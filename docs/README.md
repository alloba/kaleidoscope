# Planned changes

One file per change, for review before anything is built. The numbers match the original suggestion list
(5, 6, 12 and 13 were not picked up).

| #  | Plan                                                         | Size   |
|----|--------------------------------------------------------------|--------|
| 1  | [Shareable links](01-shareable-links.md)                     | small  |
| 2  | [Keyboard shortcuts](02-keyboard-shortcuts.md)               | small  |
| 3  | [Remember settings](03-remember-settings.md)                 | small  |
| 4  | [Consistent navigation](04-consistent-navigation.md)         | medium |
| 7  | [Don't replay what you've seen](07-skip-seen.md)             | medium |
| 8  | [Preload the next video](08-preload-next.md)                 | medium |
| 9  | [Filename overlay and file actions](09-file-overlay.md)      | small  |
| 10 | [Layout and mobile](10-layout-and-mobile.md)                 | medium |
| 11 | [Autoplay fallback](11-autoplay-fallback.md)                 | small  |

## Suggested build order

1. **4 - Consistent navigation.** It replaces the `activeContent`/`activeContentIndex` pair with a player model
   (below) that 1, 3, 7, 8 and 9 all build on. Doing it first avoids writing those features twice.
2. **3 - Remember settings**, then **1 - Shareable links.** Both decide what plays on load, and 1 overrides 3.
3. **7 - Skip seen.** It plugs into the ordering function that 4 introduces.
4. **8 - Preload next.** It changes the page from one `<video>` element to two, which 10, 11 and 2 then work with.
5. **10 - Layout and mobile.** It restructures the markup. Doing it before 9 means the overlay is styled once.
6. **9 - File overlay**, **2 - Keyboard shortcuts**, **11 - Autoplay fallback.** Small, and independent of each other
   by this point.

Each one is a separate commit (or PR) that leaves the site working.

## Shared player model (introduced by 4)

```js
categories   // Map<categoryName, key[]>, as today
queue        // key[] - the play order for the active category, built by orderForPlayback()
queuePos     // index of the next key to take from the queue
played       // key[] - everything played this session, in order, across category switches
playedPos    // index into played of what is playing now
             // (named `played`, not `history`, which would shadow window.history)
badKeys      // Set<key> - files that failed to load this session, never offered again
```

- **Next:** move forward in `history` if we went back earlier, otherwise take the next key from `queue`.
- **Previous:** move back in `history`.
- **Category switch:** build a new `queue`, keep `history`.

Other plans hook in at named points:

| Hook                     | Used by                    |
|--------------------------|----------------------------|
| `orderForPlayback(keys)` | 7 (seen files go last)     |
| `onNowPlaying(key)`      | 1 (URL), 7 (mark seen), 9 (overlay) |
| `peekNext()`             | 8 (what to preload)        |
| `playKey(key)`           | 8 (element swap), 11 (play promise) |

## Things that apply to every plan

- **No build step.** Plain scripts stay as they are. New code goes in `src/index.js`, or in a new
  `src/<name>.js` loaded from `index.html` when it is self-contained.
- **Testing is manual** (see [TEST_PLAN.md](TEST_PLAN.md)). Run `python -m http.server` in `src/` and check against the live bucket. Each plan ends with
  a checklist. Optionally, pure helpers (hash parsing, ordering, name cleaning) could get a small `node --test` file,
  since they don't touch the DOM.
- **Deploy.** Pushing `src/` deploys it. CloudFront's default TTL is 60s (max 120s), so a deploy shows up within
  about two minutes without an invalidation.
- **localStorage.** Every read and write is wrapped in try/catch, so a browser with storage blocked still plays.
  All keys are prefixed `kaleidoscope.`.
