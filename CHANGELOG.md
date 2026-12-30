# Changelog

All notable changes to this project are documented in this file.

## [1.4.6] - 2026-12-30

### Fixed
- Direct upload now validates HTTP 2xx responses for INIT, APPEND and FINALIZE
  instead of treating any HTTP error as success. Pending FINALIZE processing is
  polled via the media STATUS command before starting age verification.
- Firefox support: uploading the selfie in direct mode failed in APPEND with
  "Permission denied to access property constructor" when reading the
  cross-compartment `File` received from the MAIN world. `bridge.js` now falls
  back to `FileReader` when `arrayBuffer()` cannot read the wrapped blob.
- GraphQL mutation requests now build their JSON body with `JSON.stringify` and
  drop the request-specific `x-client-transaction-id` captured from earlier
  page requests.
- Header capture now ignores unauthenticated `/i/api/` XHRs, so a public/guest
  request cannot consume the bootstrap and block header acquisition.
- `watcher.js` now extracts media ids from GraphQL-only responses
  (`{ data: { id } }`) and registers FINALIZE-by-URL ids in the observed media
  list so the helper receives them.
- Assisted mode recovers from a failed verification by offering a "Retry with
  the same image" action instead of permanently marking the media id consumed.

## [1.4.5] - 2026-12-29

### Fixed
- Firefox support: the manifest only declared `background.service_worker`, which
  Firefox does not run. Added `background.scripts` alongside it (cross-browser MV3
  layout recommended by MDN) so the toolbar click handler and network relay load
  in Firefox too. Chrome 111-120 reject `background.scripts` in MV3 manifests, so
  the minimum Chrome version is now 121.
- Firefox support: `bridge.js` used the Chrome-style callback argument to
  `runtime.sendMessage`. Firefox's `browser.*` API is Promise-based and never
  invokes that callback, so upload probes timed out and the helper always fell
  back to assisted mode. It now uses the Promise API when `browser` exists.
- Firefox support: `bridge.js` detected the selected file with `instanceof File`,
  which can fail for a File coming from the page's MAIN world in Firefox. It now
  checks for an `arrayBuffer()` method instead.
- Firefox support: `watcher.js` now understands XHR responses with
  `responseType === 'json'` and `fetch()` calls whose input is a `URL`/`Request`
  object, so X's media upload flow is observed consistently.
- Assisted mode only reuses recently observed media ids from the current tab.
  Reusing an old media id from an earlier draft/verification could make X answer
  "You have already verified your age" and lock the account out of the flow.
- GraphQL mutation/status URLs are now built from the current page origin, so the
  helper also works when X is opened through the legacy `twitter.com` domain.

## [1.4.4] - 2026-12-29

### Changed
- Rebranded the extension as `xselfiehelper`.
- Removed the automatic age-assurance bypass and `hook.js`; the extension now
  focuses exclusively on the selfie upload helper.

### Fixed
- Helper could hang forever at "Installing hooks..." when the page made no fresh
  `/i/api/` XHR after the icon click (typical in a new profile / incognito with a
  cached timeline). Header acquisition now has three layers:
  a) page XHR headers (classic),
  b) page `fetch()` headers to `/i/api/`,
  c) after 4 s, fallback synthesis from the readable `ct0` cookie plus the public
     web bearer token (what third-party web clients use).
- Restored a "Waiting for headers..." log line and added 12 s guidance.
- `__xselfiehelperHeadersDone` is set on any bootstrap path so header refresh keeps working.

## [1.4.3] - 2026-08-XX

### Fixed
- Verification mutation is no longer fired on an unfinished media. The media id is
  allocated by X at INIT, before bytes are uploaded; calling
  StartSelfieAgeVerificationMutation at that point made the backend answer
  "Internal server error 500". watcher.js now tracks per-id state
  (`__xselfiehelperMediaStates[id].ready`) and the helper waits for FINALIZE/processing
  readiness (8 s grace fallback) before mutating.
- Automatic retry (up to 3 attempts, 2.5 s apart) on transient 5xx backend errors.
- Full mutation response is logged on backend errors for diagnosis.

## [1.4.2] - 2026-08-XX

### Fixed
- Helper UI is now a small floating corner panel (collapsible) instead of a
  fullscreen modal, so the post composer stays reachable in assisted mode.
- New `watcher.js`, declared in the manifest and running at `document_start` in
  every x.com page: records media ids from X's own uploads even if the image was
  attached BEFORE the toolbar icon was clicked. The helper reuses the newest
  previously-observed id.

## [1.4.1] - 2026-08-XX

### Fixed
- Legacy direct upload (`upload.x.com/i/media/upload.json?command=INIT`) returns
  HTTP 403 for the web flow now. Added **assisted mode**: the selfie is attached in
  X's own composer, X's own client uploads it, and the helper captures the resulting
  media id from the upload response to call `StartSelfieAgeVerificationMutation`.
- XHR hook no longer swallows every page request; only the first header capture is
  intercepted. X's own requests (including its uploads) keep working while the
  helper is open.
- Auth headers are refreshed from any later `/i/api/` request, so a token refresh
  mid-flow does not leave stale headers behind.
- Upload responses with unusable `media_id` fields are logged instead of ignored.
- `media_key` (e.g. `3_123...`) is rejected as a media id; only long numeric ids
  are sent as `imageId`.

### Added
- Startup probes of the direct upload path (with and without
  `x-client-transaction-id`) so the helper auto-selects direct vs assisted mode.

## [1.4.0] - 2026-08-XX

### Fixed
- Selfie upload helper no longer fails with `TypeError: Failed to fetch` during INIT:
  media-upload requests (`upload.x.com`) are now performed by the extension's
  background service worker, which is exempt from page CORS/CSP and content
  blockers thanks to the declared host permissions.
- Added `bridge.js` (isolated world): relays upload requests from the page to the
  background worker; detects a dead extension context and tells you to reload.
- Helper now logs HTTP status codes and server-reported errors so failures are
  diagnosable instead of generic.

### Changed
- Toolbar click injects `inject.js` into the MAIN world (header capture, UI) and
  `bridge.js` into the ISOLATED world (network relay). GraphQL status/mutation calls
  stay same-origin from the page as before.
