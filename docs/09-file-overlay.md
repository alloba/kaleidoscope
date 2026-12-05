# 9 - Filename overlay and file actions

## Problem

There's no way to see what's playing (the name only goes to the console), and no way to save it or link to it.

## Proposal

A small overlay in the top-left corner of the stage (10), showing:

- **The name, cleaned up.** Archivist adds a suffix to every name, and it isn't useful to read. Strip either form
  before the extension:
  - `_` + a 13-digit millisecond timestamp (about 50% of files), e.g. `zombola_1740788290542.webm` becomes `zombola`;
  - `_` + a 22-character base64 md5 (about 27%), e.g. `zen_gondola_K888l6zeTt2rpIigj7iJcQ.webm` becomes `zen_gondola`.

  The full key is in the element's `title` tooltip.
- **Category, and saved date** when the name has a timestamp: `wsg · saved Dec 4, 2026`. Files without one show only
  the category.
- **Three buttons:**

| Button     | Does                                                                                          |
|------------|-----------------------------------------------------------------------------------------------|
| Copy link  | Copies `buildShareUrl()` from 1 with `navigator.clipboard`, then shows "Copied" for 2s.        |
| Open file  | Opens the raw media URL in a new tab (`rel="noopener"`).                                      |
| Download   | See below.                                                                                   |

### Download

The `download` attribute is ignored for links to another origin, and the media is on the S3 domain, not the site's.
So: `fetch` the file (the bucket's CORS rule allows GET from any origin), make a blob URL, click a temporary
`<a download="<original name>">`, then revoke the URL. Files are a few MB, so holding one in memory is fine. The button
shows "Downloading…" and is disabled until it's done. If the fetch fails, fall back to opening the file.

### Behaviour

- It updates in `onNowPlaying`.
- It fades out with the `idle` class from 10, and comes back on mouse move or tap.
- It sits above the video but doesn't block it: `pointer-events: none` on the container, re-enabled on the buttons.
- `navigator.clipboard` needs a secure context. The site is HTTPS, and `localhost` counts. If it's missing, the
  button selects a text field with the link instead.

The name-cleaning function is pure and lives beside the other helpers, so the `node --test` idea in the README covers it.


## Feedback 

- dont bother cleaning up the filename. including the suffix is fine. 
- if the timestamp is coming from metadata its fine to include, but basing it off the filename isnt reliable enough for me to bother with. so skip if that was the approach you have in mind. 


## Test checklist

- [ ] Names with a timestamp, with an md5 suffix, and with neither all display sensibly.
- [ ] The saved date is right for a timestamped file (spot-check one against S3 `LastModified`).
- [ ] Copy link pastes a URL that opens the same video (1).
- [ ] Download saves a playable `.webm` with its original name, in Chrome and Firefox.
- [ ] The overlay fades after 3s of no movement, comes back on move, and shows in fullscreen.
- [ ] Clicking on the video around the overlay still reaches the native controls.
