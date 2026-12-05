const DEBUG_LIMIT_PAGE_RESULTS = false
const xmlParser = new DOMParser()
const LOADING_MESSAGE = 'Fetching Content. Please Wait...'
const MEDIA_BASE_URL = 'https://kaleidoscope-media.s3.us-east-1.amazonaws.com/'
// Files that archivist keeps beside the media (hash manifest, published index). They are never media.
const SIDECAR_NAME_PREFIX = '.archivist-'
const INDEX_FILENAME = '.archivist-index.json'

function isSidecarKey(key){
    return key.split('/').pop().startsWith(SIDECAR_NAME_PREFIX)
}

// Slow path: pages through every key under the prefix (1000 per request, one after another).
async function listObjectsInS3Bucket(prefix = null) {
    let allContent = []
    let nextMarker = null
    let pagingCount = 1
    while (true){
        console.log(`Fetching content: page ${pagingCount}`)
        updateCounter(LOADING_MESSAGE + ` page ${pagingCount}`) //breaks my separation between pure and stateful ish, but it's nice to get loading updates on the page.
        pagingCount += 1

        const res = await makePagedCall(nextMarker, {prefix})
        allContent = allContent.concat(res.contents)

        if(! res.isTruncated){
            return allContent
        }
        if(DEBUG_LIMIT_PAGE_RESULTS){
            console.log('Debug setting - limiting content results to 1 page.')
            return allContent
        }

        const prevMarker = nextMarker
        // NextMarker is only returned when a delimiter is used. otherwise, the last key of the (alphabetical) page works.
        nextMarker = res.nextMarker ?? res.contents[res.contents.length - 1].key

        if (prevMarker === nextMarker){
            throw Error(`Duplicated marker -- will not continue, to prevent looping -> ${prevMarker}::${nextMarker}`)
        }
    }
}

async function makePagedCall(marker, {prefix = null, delimiter = null} = {}){
    const params = new URLSearchParams() // encodes for us. markers are raw keys, so that matters
    if (marker != null) params.set('marker', marker)
    if (prefix != null) params.set('prefix', prefix)
    if (delimiter != null) params.set('delimiter', delimiter)
    const query = params.toString()
    const res = await fetch(MEDIA_BASE_URL + (query ? `?${query}` : ''), {method: 'GET'})
    if (! res.ok) {
        throw Error(`S3 list request failed: ${res.status} ${res.statusText}`)
    }
    return new S3ListResults(await res.text())
}

// Fast path: archivist publishes a names-only index beside the media in each folder, so a handful of small parallel
// requests replace paging through the whole bucket. Folders without an index are listed directly instead.
async function listKeysViaIndexes() {
    const root = await makePagedCall(null, {delimiter: '/'}) // top-level folders (and any loose files), in one request
    if (root.isTruncated || root.commonPrefixes.length === 0) {
        throw Error('Top-level listing is not usable for index loading.')
    }
    updateCounter(LOADING_MESSAGE + ` ${root.commonPrefixes.length} folders`)
    const perFolder = await Promise.all(root.commonPrefixes.map(async prefix => {
        // no-cache: always revalidate (cheap, it is ETag based), so new files show up promptly
        const res = await fetch(MEDIA_BASE_URL + prefix + INDEX_FILENAME, {cache: 'no-cache'})
        if (res.status === 404 || res.status === 403) {
            console.log(`No index in ${prefix}, listing it directly.`)
            return (await listObjectsInS3Bucket(prefix)).map(x => x.key)
        }
        if (! res.ok) {
            throw Error(`Index request failed for ${prefix}: ${res.status} ${res.statusText}`)
        }
        const index = await res.json()
        if (index?.version !== 1 || ! Array.isArray(index.files)) {
            throw Error(`Unrecognized index format in ${prefix}`)
        }
        return index.files.map(name => prefix + name)
    }))
    return root.contents.map(x => x.key).concat(perFolder.flat())
}

async function loadMediaKeys() {
    let keys
    try {
        keys = await listKeysViaIndexes()
    } catch (err) {
        console.warn('Could not use the published indexes. Falling back to listing the whole bucket.', err)
        keys = (await listObjectsInS3Bucket()).map(x => x.key)
    }
    return keys.filter(key => ! isSidecarKey(key))
}

function prepareCategories(allKeys){
    const categories = new Map()

    // always include an artificial 'all' category
    categories.set('all', [...allKeys])

    allKeys.forEach(key => {
        const category = key.split("/")[0]
        if (! categories.has(category)){
            categories.set(category, [])
        }
        categories.get(category).push(key)
    })

    return categories
}

// Fisher-Yates shuffle, returns a new array and leaves the input alone.
function shuffleArrayIntoNew(arrayIn){
    const newArr = [...arrayIn]
    for (let i = newArr.length - 1; i > 0; i--){
        const j = Math.floor(Math.random() * (i + 1));
        [newArr[i], newArr[j]] = [newArr[j], newArr[i]]
    }
    return newArr
}

////////player state: what has been played vs what will be played/////////////
// `played` is the session's history (across category switches) and `queue` is the upcoming order for the active
// category. Previous walks back through `played`. Next walks forward through it, then takes from `queue`.
// (Not named `history`, which would shadow window.history.)

const MAX_CONSECUTIVE_ERRORS = 10 // stop instead of churning through every file when nothing loads (ex: offline)

let categories = new Map()
let activeCategory = null
let queue = []          // play order for the active category
let queuePos = 0        // index of the next key to take from the queue
let played = []         // everything played this session, in order
let playedPos = -1      // index into `played` of what is playing now
let direction = 1       // +1 after next(), -1 after previous(). Load errors keep moving the same way
const badKeys = new Set() // failed to load this session, never offered again
let consecutiveErrors = 0

// Unseen files first, each part shuffled. Once everything has been seen this is a plain shuffle.
function orderForPlayback(keys){
    const unseen = keys.filter(key => ! seen.has(key))
    const seenKeys = keys.filter(key => seen.has(key))
    return shuffleArrayIntoNew(unseen).concat(shuffleArrayIntoNew(seenKeys))
}

////////seen files: remembered per browser, so return visits favor what hasn't been watched/////////////

let seen = new Set()
let seenSaveTimer = null
const SEEN_SAVE_DELAY_MS = 5000

// Drops saved keys that no longer exist (pruned files), so the list can't grow from deleted files.
function loadSeen(allKeys){
    let saved = []
    try {
        saved = JSON.parse(loadSetting('seen', '[]'))
    } catch (err) {
        console.warn('Ignoring unreadable seen list', err)
    }
    const existing = new Set(allKeys)
    seen = new Set(Array.isArray(saved) ? saved.filter(key => existing.has(key)) : [])
}

function saveSeen(){
    clearTimeout(seenSaveTimer)
    seenSaveTimer = null
    saveSetting('seen', JSON.stringify([...seen]))
}

// Counted as seen as soon as it starts playing. A quick skip is a judgement too.
function markSeen(key){
    if (seen.has(key)) return
    seen.add(key)
    if (seenSaveTimer == null) seenSaveTimer = setTimeout(saveSeen, SEEN_SAVE_DELAY_MS)
}

function resetSeen(){
    if (! confirm('Forget which videos have been watched in this browser?')) return
    seen.clear()
    saveSeen()
    if (activeCategory != null){
        queue = orderForPlayback(categories.get(activeCategory))
        queuePos = 0
    }
    updateCounter()
}

function unseenCount(category){
    return categories.get(category).reduce((n, key) => seen.has(key) ? n : n + 1, 0)
}

// Next key from the queue, skipping bad ones. When the queue runs out it gets a fresh order (not a replay of the
// same one). Returns null if every key in the category has failed.
function takeFromQueue(){
    for (let pass = 0; pass < 2; pass++){
        while (queuePos < queue.length){
            const key = queue[queuePos++]
            if (! badKeys.has(key)) return key
        }
        queue = orderForPlayback(categories.get(activeCategory))
        queuePos = 0
    }
    return null
}

function next(){
    if (activeCategory == null) return // nothing loaded yet
    if (playedPos < played.length - 1){
        playedPos += 1 // we went back earlier, so replay forward through history
    } else {
        const key = takeFromQueue()
        if (key == null){
            updateCounter('Unable to load media.')
            return
        }
        played.push(key)
        playedPos = played.length - 1
    }
    direction = 1
    playKey(played[playedPos])
}

// What next() would play, without changing anything. null when it can't be known ahead (the queue is about to be
// reshuffled), in which case nothing is preloaded.
function peekNext(){
    if (activeCategory == null) return null
    if (playedPos < played.length - 1) return played[playedPos + 1]
    for (let i = queuePos; i < queue.length; i++){
        if (! badKeys.has(queue[i])) return queue[i]
    }
    return null
}

function previous(){
    if (playedPos <= 0) return // nothing earlier
    playedPos -= 1
    direction = -1
    playKey(played[playedPos])
}

// firstKey (optional) plays before the shuffle continues, e.g. from a shared link.
function selectCategory(name, firstKey = null){
    console.log(`Changing active media category to ${name}`)
    activeCategory = name
    queue = orderForPlayback(categories.get(name))
    queuePos = 0
    played.length = playedPos + 1 // drop forward history; the new queue replaces it
    if (firstKey == null){
        next()
        return
    }
    const index = queue.indexOf(firstKey)
    if (index >= 0){
        queue.splice(index, 1)
        queue.unshift(firstKey)
        next()
    } else {
        playOutOfQueue(firstKey) // a link may pair a file with a category it isn't in. Play it, then carry on
    }
}

// Plays a key that isn't coming from the queue, as the newest history entry.
function playOutOfQueue(key){
    played.length = playedPos + 1
    played.push(key)
    playedPos = played.length - 1
    direction = 1
    playKey(key)
}

function handleLoadError(){
    const key = played[playedPos]
    badKeys.add(key)
    consecutiveErrors += 1
    console.log(`Failed to load ${key} (${consecutiveErrors} in a row)`)
    if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS){
        updateCounter('Unable to load media.')
        return
    }
    played.splice(playedPos, 1)
    if (direction < 0 && playedPos > 0){
        playedPos -= 1 // keep going back
        playKey(played[playedPos])
    } else {
        playedPos -= 1 // next() steps onto whatever followed the bad key, or takes from the queue
        next()
    }
}

////////page-oriented functions below this point/////////////

function updateCounter(optionalText) {
    const counterElement = document.getElementById('counter-text');
    if (optionalText != null){
        counterElement.textContent = optionalText
        return
    }
    let text = `${queuePos.toLocaleString()} / ${queue.length.toLocaleString()}`
    const back = played.length - 1 - playedPos
    if (back > 0) text += ` · ${back.toLocaleString()} back`
    const unseen = unseenCount(activeCategory)
    text += unseen > 0 ? ` · ${unseen.toLocaleString()} new` : ' · all seen'
    counterElement.textContent = text
}

function updateNavButtons(){
    document.getElementById('previous-button').disabled = playedPos <= 0
}

function initializeRadioButtons(optionsList){
    const radioButtonsContainer = document.getElementById('categories');

    optionsList.forEach(option => {
        const radioButton = document.createElement('input');
        radioButton.type = 'radio';
        radioButton.name = 'category';
        radioButton.value = option;
        radioButton.id = `category-${option}`;
        radioButton.addEventListener('change', event => selectCategory(event.target.value))

        const label = document.createElement('label');
        label.textContent = option;
        label.htmlFor = radioButton.id;

        radioButtonsContainer.appendChild(radioButton);
        radioButtonsContainer.appendChild(label);
    });
}

function playKey(contentKey){
    console.log(`Setting media playback to ${contentKey}`)
    updateCounter()
    updateNavButtons()
    updateShareUrl(contentKey)
    document.title = `${contentKey.split('/').pop()} · Kaleidoscope`
    updateOverlay(contentKey)
    if (standbyKey === contentKey && ! isActiveFullscreen()){
        swapInStandby()
    } else {
        activeVideo().src = MEDIA_BASE_URL + contentKey
    }
    if (standbyKey != null && (standbyKey !== peekNext() || isActiveFullscreen())) cancelPreload()
    startPlayback(activeVideo())
}

// Browsers block autoplay with sound until the user has interacted with the page. When that happens, a "click to
// start" overlay waits for the click (which counts as the interaction), instead of a paused page that looks broken.
// Other failures (a file that won't load) are left to the error handler.
function startPlayback(video){
    video.play().catch(err => {
        console.log(`Playback did not start: ${err.name}`)
        if (err.name === 'NotAllowedError' && video === activeVideo()) showStartOverlay()
    })
}

function showStartOverlay(){
    const overlay = document.getElementById('start-overlay')
    overlay.hidden = false
    overlay.focus()
}

function hideStartOverlay(){
    document.getElementById('start-overlay').hidden = true
}

////////preloading: two <video> elements. One plays, the other quietly loads what comes next/////////////
// Swapping elements is what makes Next instant. A hidden element that only warms the cache doesn't work reliably,
// because browsers fetch video with range requests that a second element often doesn't reuse.

let activeEl = null
let standbyEl = null
let standbyKey = null // what the standby element holds (or is loading), if anything

function activeVideo(){
    return activeEl
}

function emptyVideo(video){
    video.pause()
    video.removeAttribute('src') // removing it (rather than src = '') cancels the download without an error event
    video.load()
}

// Native fullscreen belongs to one <video> element, so a swap would drop out of it. While the active video is
// fullscreen, Next loads into it instead, and there's nothing to preload for.
function isActiveFullscreen(){
    return document.fullscreenElement === activeEl || activeEl.webkitDisplayingFullscreen === true
}

function preloadNext(){
    if (navigator.connection?.saveData || isActiveFullscreen()) return
    const key = peekNext()
    if (key == null || key === standbyKey) return
    console.log(`Preloading ${key}`)
    standbyKey = key
    standbyEl.muted = true
    standbyEl.src = MEDIA_BASE_URL + key
}

function cancelPreload(){
    console.log(`Dropping preload of ${standbyKey}`)
    standbyKey = null
    emptyVideo(standbyEl)
}

function swapInStandby(){
    const incoming = standbyEl
    const outgoing = activeEl
    activeEl = incoming
    standbyEl = outgoing
    standbyKey = null
    incoming.volume = outgoing.volume
    incoming.muted = outgoing.muted
    incoming.currentTime = 0
    incoming.classList.add('active')
    outgoing.classList.remove('active')
    emptyVideo(outgoing)
    outgoing.muted = true
    // it may have finished buffering while it was the standby, in which case canplaythrough has already fired
    if (incoming.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) preloadNext()
}

function handleStandbyError(){
    if (standbyKey == null) return
    console.log(`Preload failed for ${standbyKey}, skipping it`)
    badKeys.add(standbyKey)
    standbyKey = null
    emptyVideo(standbyEl)
    preloadNext()
}

////////shareable links: #c=<category>&v=<key>/////////////
// The hash needs no server-side routing. replaceState (not pushState) so Back leaves the site rather than stepping
// through every video watched.

function buildShareUrl(key, category){
    const params = new URLSearchParams({c: category, v: key})
    return `${location.origin}${location.pathname}#${params}`
}

function updateShareUrl(key){
    history.replaceState(null, '', buildShareUrl(key, activeCategory))
}

function readLinkFromHash(){
    const params = new URLSearchParams(location.hash.slice(1))
    return {category: params.get('c'), key: params.get('v')}
}

// Starts playback from a link if the hash has one, otherwise the default category. Also used for hand-edited hashes.
function startFromLink(link, isInitialLoad){
    const allKeys = new Set(categories.get('all'))
    const categoryName = categories.has(link.category) ? link.category : (isInitialLoad ? 'all' : activeCategory)
    let key = link.key
    if (key != null && ! allKeys.has(key)){
        showNotice('That video is no longer available.')
        key = null
    }
    if (! isInitialLoad && categoryName === activeCategory){
        if (key != null && key !== played[playedPos]) playOutOfQueue(key)
        return
    }
    document.getElementById(`category-${categoryName}`).checked = true
    selectCategory(categoryName, key)
}

////////layout: swipe, idle/////////////

const SWIPE_MIN_PX = 60
const NATIVE_CONTROLS_PX = 48 // the bottom of the video, where the seek bar lives. Swipes starting there are ignored
const IDLE_MS = 3000

// Left swipe is Next, right swipe is Previous.
function initializeSwipe(stage){
    let start = null
    stage.addEventListener('touchstart', event => {
        start = null
        if (event.touches.length !== 1) return
        const touch = event.touches[0]
        if (touch.clientY > activeVideo().getBoundingClientRect().bottom - NATIVE_CONTROLS_PX) return
        start = {x: touch.clientX, y: touch.clientY}
    }, {passive: true})
    stage.addEventListener('touchend', event => {
        if (start == null) return
        const touch = event.changedTouches[0]
        const dx = touch.clientX - start.x
        const dy = touch.clientY - start.y
        start = null
        if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)){
            dx < 0 ? next() : previous()
        }
    })
}

// body.idle hides the cursor over the stage (and the overlay) after a few seconds without input, while playing.
let idleTimer = null
function wake(){
    document.body.classList.remove('idle')
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
        if (! activeVideo().paused) document.body.classList.add('idle')
    }, IDLE_MS)
}


////////overlay: file name, folder, date added, and copy link / open / download/////////////

const addedDates = new Map() // key -> Date, or null when unknown
const dateFormat = new Intl.DateTimeFormat(undefined, {year: 'numeric', month: 'short', day: 'numeric'})

function currentKey(){
    return played[playedPos]
}

function updateOverlay(key){
    document.getElementById('overlay').classList.remove('hidden')
    document.getElementById('file-name').textContent = key.split('/').pop()
    document.getElementById('file-name').title = key
    document.getElementById('open-file').href = MEDIA_BASE_URL + key
    renderFileMeta(key)
    if (! addedDates.has(key)) fetchAddedDate(key)
}

function renderFileMeta(key){
    const folder = key.includes('/') ? key.split('/')[0] : ''
    const added = addedDates.get(key)
    const parts = [folder, added ? `added ${dateFormat.format(added)}` : null].filter(Boolean)
    document.getElementById('file-meta').textContent = parts.join(' · ')
}

// S3's Last-Modified is when archivist uploaded the file (it matches archivist's filename timestamps), and it's a
// CORS-safelisted header. The bucket's CORS rule only allows GET (not HEAD, and a Range header is refused too), so
// this is a plain GET that is aborted as soon as the headers arrive.
async function fetchAddedDate(key){
    addedDates.set(key, null)
    const controller = new AbortController()
    try {
        const res = await fetch(MEDIA_BASE_URL + key, {signal: controller.signal, cache: 'no-store'})
        controller.abort() // only the headers are needed
        const header = res.ok ? res.headers.get('Last-Modified') : null
        const date = header ? new Date(header) : null
        addedDates.set(key, date && ! isNaN(date) ? date : null)
    } catch (err) {
        console.log(`Could not read the date for ${key}`, err)
    }
    if (currentKey() === key) renderFileMeta(key) // unless the user has already moved on
}

async function copyLink(){
    const button = document.getElementById('copy-link')
    const url = buildShareUrl(currentKey(), activeCategory)
    let copied = false
    try {
        await navigator.clipboard.writeText(url)
        copied = true
    } catch {
        copied = copyWithTextarea(url) // navigator.clipboard needs a secure context (https or localhost)
    }
    if (! copied) showNotice(url)
    button.textContent = copied ? 'Copied' : 'Copy link'
    setTimeout(() => button.textContent = 'Copy link', 2000)
}

function copyWithTextarea(text){
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
        ok = document.execCommand('copy')
    } catch {
        ok = false
    }
    area.remove()
    return ok
}

// Both fetches below skip the HTTP cache. The <video> elements request the same URLs without an Origin header, so S3
// answers them without CORS headers, and with no Vary: Origin a cached copy of that answer fails fetch()'s CORS check.

// The download attribute is ignored on cross-origin links, so fetch the file (the bucket's CORS allows GET) and
// save it from a blob URL instead. Falls back to opening the file.
async function downloadFile(){
    const button = document.getElementById('download-file')
    const key = currentKey()
    const url = MEDIA_BASE_URL + key
    button.disabled = true
    button.textContent = 'Downloading…'
    try {
        const res = await fetch(url, {cache: 'no-store'})
        if (! res.ok) throw Error(`${res.status} ${res.statusText}`)
        const blobUrl = URL.createObjectURL(await res.blob())
        const link = document.createElement('a')
        link.href = blobUrl
        link.download = key.split('/').pop()
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
    } catch (err) {
        console.log(`Download failed for ${key}, opening it instead`, err)
        window.open(url, '_blank', 'noopener')
    } finally {
        button.disabled = false
        button.textContent = 'Download'
    }
}

function initializeOverlay(){
    document.getElementById('copy-link').addEventListener('click', copyLink)
    document.getElementById('download-file').addEventListener('click', downloadFile)
}

////////keyboard: ←/→ (or p/n) for previous/next/////////////

const KEY_ACTIONS = {ArrowRight: () => next(), n: () => next(), ArrowLeft: () => previous(), p: () => previous()}

// Capture phase, so it runs before a focused video's own key handling (where arrows seek) and the same keys do the
// same thing wherever the focus is.
function handleShortcut(event){
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return // leave browser shortcuts alone
    const action = KEY_ACTIONS[event.key]
    if (action == null) return
    const target = event.target
    if (target.isContentEditable || target.matches?.('input[type=text], input:not([type]), textarea, select')) return
    // a category pill reached with Tab keeps its arrow keys for moving between categories
    if (target.matches?.('#categories input') && event.key.startsWith('Arrow')) return
    event.preventDefault()
    event.stopPropagation()
    action()
}

function initializeKeyboard(){
    document.addEventListener('keydown', handleShortcut, {capture: true})
    // a pill clicked with the mouse would otherwise keep focus, and the arrows would switch category instead
    document.getElementById('categories').addEventListener('click', event => {
        if (event.detail > 0) document.activeElement?.blur() // detail is 0 for keyboard-triggered clicks
    })
}

let noticeTimer = null
function showNotice(text){
    const notice = document.getElementById('notice')
    notice.textContent = text
    notice.hidden = false
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => notice.hidden = true, 4000)
}

// localStorage can be blocked or full. Settings are a nicety, so failures fall back quietly.
const SETTINGS_PREFIX = 'kaleidoscope.'
function loadSetting(name, fallback){
    try {
        return localStorage.getItem(SETTINGS_PREFIX + name) ?? fallback
    } catch {
        return fallback
    }
}
function saveSetting(name, value){
    try {
        localStorage.setItem(SETTINGS_PREFIX + name, String(value))
    } catch (err) {
        console.warn(`Could not save setting ${name}`, err)
    }
}

const DEFAULT_VOLUME = 0.2
function restoreVolumeSettings(videoElement){
    const volume = Number(loadSetting('volume', DEFAULT_VOLUME))
    videoElement.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_VOLUME
    videoElement.muted = loadSetting('muted', 'false') === 'true'
}

function initializePage(){
    activeEl = document.getElementById('player-a')
    standbyEl = document.getElementById('player-b')
    standbyEl.muted = true
    restoreVolumeSettings(activeEl)

    // Both elements get every listener. Events only count from the active one, except load errors in the standby.
    const whenActive = handler => event => { if (event.target === activeEl) handler(event) }
    for (const video of [activeEl, standbyEl]){
        video.addEventListener('ended', whenActive(next))
        video.addEventListener('playing', whenActive(() => {
            hideStartOverlay() // also covers starting some other way, like the next/previous keys
            consecutiveErrors = 0
            markSeen(played[playedPos])
            updateCounter()
        }))
        video.addEventListener('canplaythrough', whenActive(preloadNext)) // after the current one, so it gets the bandwidth first
        video.addEventListener('volumechange', whenActive(() => {
            saveSetting('volume', activeEl.volume)
            saveSetting('muted', activeEl.muted)
        }))
        // a file that fails to load shouldn't stall the stream. skip it, unless everything is failing (ex: offline).
        video.addEventListener('error', event => event.target === activeEl ? handleLoadError() : handleStandbyError())
    }
    window.addEventListener('pagehide', () => { if (seenSaveTimer != null) saveSeen() })
    initializeSwipe(document.getElementById('stage'))
    initializeKeyboard()
    initializeOverlay()
    document.getElementById('start-overlay').addEventListener('click', () => {
        hideStartOverlay()
        startPlayback(activeVideo())
    })
    for (const type of ['mousemove', 'touchstart', 'keydown']) document.addEventListener(type, wake, {passive: true})
    for (const video of [activeEl, standbyEl]) video.addEventListener('pause', whenActive(wake))
    document.addEventListener('fullscreenchange', () => {
        if (isActiveFullscreen()){
            if (standbyKey != null) cancelPreload() // it can't be swapped in now
        } else if (activeEl.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA){
            preloadNext()
        }
    })
    document.getElementById('reset-seen').addEventListener('click', resetSeen)

    loadMediaKeys()
        .then(allKeys => {
            categories = prepareCategories(allKeys)
            loadSeen(allKeys)
            initializeRadioButtons([...categories.keys()])
            startFromLink(readLinkFromHash(), true)
            // only fires for hand-edited hashes. the page's own replaceState calls don't trigger it
            window.addEventListener('hashchange', () => startFromLink(readLinkFromHash(), false))
        })
        .catch(err => {
            console.error(err)
            updateCounter('Failed to load the media list. Try refreshing the page.')
        })

    document.getElementById('previous-button').addEventListener('click', previous)
    document.getElementById('next-button').addEventListener('click', next)
    updateNavButtons()
}

updateCounter(LOADING_MESSAGE)
initializePage()
