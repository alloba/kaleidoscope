# 4 - Consistent navigation

## Problem

There are four ways to move, and they behave differently:

| Trigger            | Today                                                                    |
|--------------------|--------------------------------------------------------------------------|
| Video ends         | `playNext()` - wraps to index 0 at the end of the list                    |
| Next button        | stops at the last item and replays it                                      |
| Previous button    | stops at index 0 and restarts the current video                            |
| Load error         | `playNext()` - always skips forward, even if you were going back           |
| Category switch    | reshuffles and resets the index. Previous can't return to what you watched |

The state is two globals, `activeContent` (the shuffled list) and `activeContentIndex`. Going back and going forward are
the same operation on one array, which is why history and the play order can't be told apart.

## Proposal

Split "what has been played" from "what will be played", using the model in [README](README.md#shared-player-model-introduced-by-4).

### Operations

```js
function next() {
    if (historyPos < history.length - 1) {
        historyPos += 1                   // we went back earlier, so replay forward through history
    } else {
        const key = takeFromQueue()       // skips badKeys, and builds a new order when the queue runs out
        history.push(key)
        historyPos = history.length - 1
    }
    direction = +1
    playKey(history[historyPos])
}

function previous() {
    if (historyPos <= 0) return            // nothing earlier. The button is disabled in this state
    historyPos -= 1
    direction = -1
    playKey(history[historyPos])
}
```

- **Wrap-around:** when the queue runs out, `takeFromQueue()` calls `orderForPlayback()` again for a **new** shuffle
  instead of replaying the same order. With 2.5k–13.5k files per category this is rare, but a new order is the
  expected behaviour.
- **Video ends**, **Next button** and **swipe/keyboard** (2, 10) all call `next()`. **Previous** calls `previous()`.
  That makes them identical.
- **Category switch:** `queue = orderForPlayback(categories.get(name))`, `queuePos = 0`, then `next()`. History is
  kept, so Previous goes back into the old category. History after `historyPos` is dropped first (like a browser's
  forward history), because the new category's queue replaces it.
- **Load error:** add the key to `badKeys`, remove it from `history`, then move again in `direction`. Going back over
  a broken file keeps going back. If we're at the start of history, go forward instead. The existing
  `consecutiveErrors` guard stays, so a fully offline page stops with "Unable to load media." instead of looping.
- **Previous button disabled** when `historyPos === 0`, so it no longer looks like it does nothing.

### Counter

Today it shows `index / length`. With this change it shows how far into the category's queue you are:
`queuePos / queue.length`, for example `57 / 3,702`. When you've gone back in history, it adds how far back:
`57 / 3,702 · 3 back`. Numbers are formatted with `toLocaleString()`.

### Code structure

The player state and these functions move into a small section (or a `src/player.js`) with no DOM access, apart from
calling `playKey`. That keeps the ordering logic testable without a browser.

## Out of scope

- Persisting history across reloads. 7 covers "don't show me the same things again" in a cheaper way.

## Feedback 

- looks good

## Test checklist

- [ ] Next at the end of a small category wraps to a new shuffle, not the same order.
- [ ] Previous at the first video is disabled, and does nothing via the keyboard.
- [ ] Watch 3 in `comfy`, switch to `wsg`, watch 2, press Previous 3 times: you're back on the second-to-last `comfy` video.
- [ ] From there, Next walks forward through the same 3 history items, then continues the `wsg` queue.
- [ ] Block one media URL in devtools (request blocking): forward skips it; going back over it skips it backward.
- [ ] Go offline after load: stops with "Unable to load media." and doesn't spin.
