(() => {
if (window.__xselfiehelperInjected) {
  return;
}
window.__xselfiehelperInjected = true;

//
// xselfiehelper - selfie age-verification helper (v1.4.6)
//
// Flow:
//  1. On toolbar click, capture auth headers from the page's viewer_context XHR.
//  2. Probe legacy direct upload (upload.x.com command=INIT); it answers 403 now.
//  3. Assisted mode: attach the selfie in X's own composer. watcher.js (always-on,
//     main world) records the media_id X's own uploader produced - even if the
//     image was attached BEFORE this helper was opened. We consume it and call
//     StartSelfieAgeVerificationMutation, then poll the status.
//  4. UI is a small non-blocking corner panel so the composer stays reachable.
//

let authHeaders;
let uploadMode = null; // 'direct' | 'assisted'

const terminalContainer = document.createElement('span');

terminalContainer.innerHTML = `
    <div id="xshPanel" style="position: fixed; right: 12px; bottom: 12px; width: 420px; max-width: 92vw; z-index: 2147483647; background: #1b1b1b; border: 1px solid #444; border-radius: 10px; box-shadow: 0 4px 24px rgba(0,0,0,0.6); font-family: monospace; display: flex; flex-direction: column;">
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 10px; background: #2a2a2a; border-radius: 10px 10px 0 0;">
            <span style="color: #00ff00; font-size: 12px;">xselfiehelper</span>
            <button id="xshToggle" type="button" style="background: #444; color: #fff; border: none; border-radius: 4px; padding: 2px 8px; font-size: 11px; cursor: pointer;">hide</button>
        </div>
        <div id="xshBody" style="display: flex; flex-direction: column; padding: 8px; gap: 6px;">
            <textarea id="xshLog" readonly style="width: 100%; height: 120px; background: #000; color: #00ff00; font-family: monospace; font-size: 11px; border: none; resize: vertical; outline: none; padding: 8px; box-sizing: border-box;"></textarea>
            <button id="xshAction" type="button" disabled style="background-color: white; color: #000; border: white 3px solid; border-radius: 5px; width: 100%; text-align: center; padding: 4px; font-size: 13px; cursor: pointer;">...</button>
            <input id="xshFile" type="file" style="display: none" accept="image/jpeg">
        </div>
    </div>
`;

const mountRoot = document.body || document.documentElement;
mountRoot.appendChild(terminalContainer);

let logBox = terminalContainer.querySelector('#xshLog');
let actionButton = terminalContainer.querySelector('#xshAction');
let filePickerInput = terminalContainer.querySelector('#xshFile');
let toggleButton = terminalContainer.querySelector('#xshToggle');
let bodyBox = terminalContainer.querySelector('#xshBody');

let panelCollapsed = false;
toggleButton.onclick = () => {
    panelCollapsed = !panelCollapsed;
    bodyBox.style.display = panelCollapsed ? 'none' : 'flex';
    toggleButton.innerText = panelCollapsed ? 'show' : 'hide';
};

// The panel is a small fixed box in the corner - not a fullscreen overlay - so
// the page behind it stays fully clickable. Only its own area receives events.

filePickerInput.onchange = async function() {
    actionButton.disabled = true;
    if (filePickerInput.files.length == 1) {
        const file = filePickerInput.files[0];
        filePickerInput.value = '';
        performValidation(file);
    } else {
        actionButton.disabled = false;
    }
}

function appendLog(line) {
    if (logBox.value) {
        logBox.value += '\n' + line;
    } else {
        logBox.value = line;
    }
    logBox.scrollTo(0, 1e6);
}

function hasHeaderLoose(headers, name) {
    const lower = name.toLowerCase();
    return Object.keys(headers).some(k => k.toLowerCase() === lower);
}

function deleteHeaderLoose(headers, name) {
    const lower = name.toLowerCase();
    for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === lower) delete headers[k];
    }
}

//
// 1) Header capture from viewer_context XHR. Non-destructive: every request
// passes through untouched.
//

const originalXhrOpen = XMLHttpRequest.prototype.open;
const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
const originalXhrSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function (method, url, ...args) {
    this._xselfiehelperUrl = String(url);
    if (this._xselfiehelperUrl.includes('/i/api/')) {
        this._xselfiehelperHeaders = {};
    }
    return originalXhrOpen.apply(this, [method, url, ...args]);
};

XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (this._xselfiehelperHeaders && header.toLowerCase() != 'content-type') {
        this._xselfiehelperHeaders[header] = value;
    }
    return originalXhrSetRequestHeader.apply(this, [header, value]);
};

XMLHttpRequest.prototype.send = function (body) {
    if (this._xselfiehelperHeaders && window._onXhrIntercepted && !window._xselfiehelperHeadersDone) {
        // Only authenticated internal API calls are useful for bootstrapping.
        // A public/guest /i/api/ request has no authorization header and would
        // otherwise lock out the fallback header synthesis.
        if (hasHeaderLoose(this._xselfiehelperHeaders, 'authorization')) {
            window._onXhrIntercepted({ ...this._xselfiehelperHeaders });
            window._xselfiehelperHeadersDone = true;
        }
        this._xselfiehelperHeaders = null;
        return originalXhrSend.apply(this, [body]);
    }

    if (this._xselfiehelperHeaders && window._xselfiehelperHeadersDone && authHeaders) {
        try {
            const fresh = this._xselfiehelperHeaders;
            if (hasHeaderLoose(fresh, 'authorization')) {
                deleteHeaderLoose(fresh, 'content-type');
                const merged = { ...authHeaders };
                for (const k of Object.keys(fresh)) merged[k] = fresh[k];
                authHeaders = merged;
            } else {
                for (const k of Object.keys(fresh)) {
                    if (!hasHeaderLoose(authHeaders, k)) authHeaders[k] = fresh[k];
                }
            }
        } catch (e) {}
        this._xselfiehelperHeaders = null;
    }

    return originalXhrSend.apply(this, [body]);
};

//
// 2) Media-id consumption (assisted mode). watcher.js keeps recording ids in
//    window.__xselfiehelperMediaIds, including ids from uploads made before click.
//

let consumedMediaIds = new Set();
let mutationStarted = false;
let activeMediaId = null;

const READY_TIMEOUT_MS = 8000;
const READY_POLL_MS = 300;

window.__xselfiehelperOnMediaId = (id) => {
    if (uploadMode === 'assisted') {
        scheduleMediaId(id, 'live');
    }
};

// A media id captured from INIT is NOT usable yet: X allocated the id before the
// bytes were uploaded, and calling the verification mutation with an unfinished
// media made the backend answer "Internal server error 500". We now wait until
// the watcher reports the media as finalized (state.ready) before mutating.
function scheduleMediaId(id, source) {
    if (!id || consumedMediaIds.has(id)) return;
    consumedMediaIds.add(id);
    appendLog(`Media id captured (${source}): ${id}`);

    const started = Date.now();
    const check = () => {
        const state = (window.__xselfiehelperMediaStates || {})[id];
        if (state && state.ready) {
            proceed(`Media ${id} finalized (waited ${Date.now() - started} ms).`);
        } else if (Date.now() - started > READY_TIMEOUT_MS) {
            proceed(`Media ${id} readiness not observed after ${READY_TIMEOUT_MS} ms - proceeding anyway.`);
        } else {
            setTimeout(check, READY_POLL_MS);
        }
    };

    const proceed = (why) => {
        appendLog(why);
        if (uploadMode !== 'assisted' || mutationStarted) return;
        mutationStarted = true;
        activeMediaId = id;
        appendLog('Using that media id for age verification...');
        startAgeVerification(id);
    };

    check();
}

//
// 3) Bridge to background for direct-upload probes.
//

let msgSeq = 0;

function xshUpload(request) {
    return new Promise((resolve, reject) => {
        const id = ++msgSeq;

        const onMessage = (event) => {
            const data = event.data;
            if (!data || data.__xselfiehelper !== true || data.replyTo !== id) return;
            cleanup();
            resolve(data);
        };

        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(
                'Timed out talking to the extension bridge. Reload this tab and make sure ' +
                'the extension is loaded/enabled, then click its icon again.'
            ));
        }, 20000);

        function cleanup() {
            clearTimeout(timer);
            window.removeEventListener('message', onMessage);
        }

        window.addEventListener('message', onMessage);
        window.postMessage({ __xselfiehelper: true, id, request }, window.location.origin);
    });
}

async function probeDirectInit(headers) {
    try {
        const r = await xshUpload({
            op: 'init',
            totalBytes: 72822,
            mediaType: 'image/jpeg',
            headers,
        });
        if (!r.ok) return { status: 0, error: r.error };
        return { status: r.status, body: r.body };
    } catch (e) {
        return { status: 0, error: String((e && e.message) || e) };
    }
}

//
// 4) Main flow
//

appendLog('Installing hooks (header capture; upload watcher is always on)');
appendLog('Waiting for headers (scroll the timeline or open any post to force an API call)...');

window._onXhrIntercepted = (headers) => {
    bootstrapHeaders(headers, 'captured from the page XHR');
};

// v1.4.4: header acquisition no longer depends on a single source. Order:
//   a) the page's own XHR headers (classic path),
//   b) headers from a fetch() call to /i/api/ (some builds use fetch),
//   c) after 4 s without any: synthesize from the readable ct0 cookie plus the
//      public web bearer token (the same combo third-party web clients use).
async function bootstrapHeaders(headers, source) {
    if (window.__xselfiehelperBootstrapped || !headers) return;
    window.__xselfiehelperBootstrapped = true;
    window._onXhrIntercepted = null;
    window._xselfiehelperHeadersDone = true;
    authHeaders = headers;
    appendLog(`Got headers (${source})! Probing the direct upload endpoint...`);

    let probe = await probeDirectInit({ ...headers });
    appendLog(` - Probe A (all captured headers): HTTP ${probe.status}${probe.error ? ' / ' + probe.error : ''}`);

    if (probe.status === 200) {
        uploadMode = 'direct';
        enableDirectMode(headers);
        return;
    }

    const stripped = { ...headers };
    deleteHeaderLoose(stripped, 'x-client-transaction-id');
    probe = await probeDirectInit(stripped);
    if (probe.status === 200) {
        appendLog(' - Probe B (without x-client-transaction-id): HTTP 200');
        uploadMode = 'direct';
        enableDirectMode(stripped);
        return;
    }
    appendLog(` - Probe B (without x-client-transaction-id): HTTP ${probe.status}${probe.error ? ' / ' + probe.error : ''}`);

    uploadMode = 'assisted';
    enableAssistedMode();
}

// (b) fetch-based capture: some X builds perform their internal API calls with
// fetch() instead of XHR. Same rule: only while we are still waiting.
const origFetchForHeaders = window.fetch;
window.fetch = function (input, init) {
    try {
        if (!window.__xselfiehelperBootstrapped) {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (url.includes('/i/api/')) {
                const src = (init && init.headers) || (input && input.headers);
                if (src) {
                    const h = {};
                    new Headers(src).forEach((v, k) => {
                        if (k.toLowerCase() !== 'content-type') h[k] = v;
                    });
                    if (hasHeaderLoose(h, 'authorization')) {
                        bootstrapHeaders(h, 'captured from a page fetch()');
                    }
                }
            }
        }
    } catch (e) {}
    return origFetchForHeaders.apply(this, arguments);
};

// (c) last-resort synthesis: ct0 (readable cookie) + the public web bearer token.
function synthesizeHeaders() {
    const m = /(?:^|;\s*)ct0=([^;]+)/.exec(document.cookie || '');
    if (!m) return null;
    const ct0 = decodeURIComponent(m[1]);
    if (!ct0) return null;
    return {
        'authorization': 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
        'x-csrf-token': ct0,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'en',
    };
}

setTimeout(() => {
    if (window.__xselfiehelperBootstrapped) return;
    const h = synthesizeHeaders();
    if (h) {
        bootstrapHeaders(h, 'fallback: ct0 cookie + public web bearer');
    } else {
        appendLog('Still waiting: no API call seen and no ct0 cookie readable.');
        appendLog('Scroll the timeline, open a post, or reload this tab and click the icon again.');
    }
}, 4000);

setTimeout(() => {
    if (!window.__xselfiehelperBootstrapped) {
        appendLog('Still no headers after 12 s - scroll the timeline or open any post');
        appendLog('to force X to make an API call; capture will happen automatically.');
    }
}, 12000);

function enableDirectMode(headers) {
    appendLog('Direct upload works. Pick an image below.');
    actionButton.disabled = false;
    actionButton.innerText = 'Pick a selfie image';
    actionButton.onclick = () => filePickerInput.click();
    authHeaders = headers;
}

function enableAssistedMode() {
    appendLog('Direct upload is blocked (HTTP 403). ASSISTED mode:');
    appendLog('  1) Open the composer and attach your selfie JPEG (do NOT publish).');
    appendLog('  2) The helper grabs the media id automatically.');
    appendLog('  3) On SUCCESS, close the composer and discard the draft.');
    appendLog('This panel is small; it does not block the page. You can also attach');
    appendLog('the photo FIRST and click the icon afterwards - already-observed');
    appendLog('uploads in this tab are reused.');
    actionButton.disabled = true;
    actionButton.innerText = 'Waiting for an image upload in this tab...';

    // Reuse a media id recorded before the helper was opened (upload-before-click
    // flow). Only consider recent uploads: reusing an old id from an earlier
    // draft/verification can make X answer "You have already verified your age"
    // and lock the account out of the verification flow.
    const REUSE_MAX_AGE_MS = 10 * 60 * 1000;
    const existing = (window.__xselfiehelperMediaIds || []);
    const states = window.__xselfiehelperMediaStates || {};
    const now = Date.now();
    let reusable = null;
    for (let i = existing.length - 1; i >= 0; i--) {
        const id = existing[i];
        const state = states[id];
        if (!state || (now - state.firstSeen <= REUSE_MAX_AGE_MS)) {
            reusable = id;
            break;
        }
    }
    if (reusable) {
        appendLog(`Found ${existing.length} previously observed media id(s) in this tab.`);
        scheduleMediaId(reusable, 'previously observed in this tab');
    } else if (existing.length) {
        appendLog('Ignoring previously observed media id(s): too old to be the selfie uploaded for this run.');
    }
}

// --- Direct upload (only reachable when probes returned HTTP 200) ---

function isHttpOk(status) {
    return typeof status === 'number' && status >= 200 && status < 300;
}

function graphqlHeaders() {
    const headers = { ...authHeaders, 'content-type': 'application/json' };
    // x-client-transaction-id is request-specific; reusing a captured one on a
    // different request can be rejected. It is optional for these endpoints.
    deleteHeaderLoose(headers, 'x-client-transaction-id');
    return headers;
}

async function waitForDirectMediaReady(mediaId) {
    for (let attempt = 0; attempt < 60; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        let statusResult;
        try {
            statusResult = await xshUpload({
                op: 'status',
                mediaId,
                headers: authHeaders,
            });
        } catch (e) {
            appendLog(`Failed to check media status: ${e.message}`);
            return false;
        }
        if (!statusResult.ok || !isHttpOk(statusResult.status)) {
            appendLog(`STATUS failed: HTTP ${statusResult.status}${statusResult.error ? ' / ' + statusResult.error : ''}`);
            return false;
        }
        let data;
        try {
            data = JSON.parse(statusResult.body);
        } catch (e) {
            continue;
        }
        const state = data && data.processing_info && data.processing_info.state;
        if (!state || state === 'succeeded') {
            appendLog(' - Media processing complete.');
            return true;
        }
        if (state === 'failed') {
            appendLog(` - Media processing failed: ${JSON.stringify(data.processing_info).slice(0, 300)}`);
            return false;
        }
        appendLog(` - Media processing state: ${state}`);
    }
    appendLog('Media processing timed out.');
    return false;
}

async function uploadImage(image) {
    appendLog(`Uploading image (${image.size} bytes, ${image.type})...`);

    appendLog(' - Initializing...');
    let initResult;
    try {
        initResult = await xshUpload({
            op: 'init',
            totalBytes: image.size,
            mediaType: image.type,
            headers: authHeaders,
        });
    } catch (e) {
        appendLog(`Failed to initialize upload: ${e.message}. Aborting.`);
        processFailed();
        return null;
    }

    if (!initResult.ok) {
        appendLog(`Background error during INIT: ${initResult.error}. Aborting.`);
        processFailed();
        return null;
    }

    appendLog(` - INIT responded HTTP ${initResult.status}`);
    if (!isHttpOk(initResult.status)) {
        appendLog(`INIT failed with HTTP ${initResult.status}: ${String(initResult.body || '').slice(0, 300)}`);
        processFailed();
        return null;
    }
    let initData;
    try {
        initData = JSON.parse(initResult.body);
    } catch (e) {
        appendLog(`INIT returned non-JSON body:\n${String(initResult.body).slice(0, 300)}`);
        processFailed();
        return null;
    }

    if (initData.errors) {
        appendLog(`INIT reported errors: ${JSON.stringify(initData.errors)}`);
    }

    const mediaId = initData.media_id_string || initData.media_id;
    if (!mediaId) {
        appendLog(`Failed to get media ID from init: ${JSON.stringify(initData).slice(0, 500)}`);
        processFailed();
        return null;
    }

    appendLog(` - Initialized, media ID: ${mediaId}. Uploading...`);
    let appendResult;
    try {
        appendResult = await xshUpload({
            op: 'append',
            mediaId,
            mediaType: image.type,
            file: image,
            headers: authHeaders,
        });
    } catch (e) {
        appendLog(`Failed to append image data: ${e.message}. Aborting.`);
        processFailed();
        return null;
    }

    if (!appendResult.ok) {
        appendLog(`Background error during APPEND: ${appendResult.error}. Aborting.`);
        processFailed();
        return null;
    }
    appendLog(` - APPEND responded HTTP ${appendResult.status}`);
    if (!isHttpOk(appendResult.status)) {
        appendLog(`APPEND failed with HTTP ${appendResult.status}: ${String(appendResult.body || '').slice(0, 300)}`);
        processFailed();
        return null;
    }

    appendLog(' - Finalizing...');
    let finalizeResult;
    try {
        finalizeResult = await xshUpload({
            op: 'finalize',
            mediaId,
            headers: authHeaders,
        });
    } catch (e) {
        appendLog(`Failed to finalize upload: ${e.message}. Aborting.`);
        processFailed();
        return null;
    }

    if (!finalizeResult.ok) {
        appendLog(`Background error during FINALIZE: ${finalizeResult.error}. Aborting.`);
        processFailed();
        return null;
    }
    appendLog(` - FINALIZE responded HTTP ${finalizeResult.status}`);
    if (!isHttpOk(finalizeResult.status)) {
        appendLog(`FINALIZE failed with HTTP ${finalizeResult.status}: ${String(finalizeResult.body || '').slice(0, 300)}`);
        processFailed();
        return null;
    }

    let finalizeData = null;
    try {
        finalizeData = JSON.parse(finalizeResult.body);
    } catch (e) {}
    const finalizeState = finalizeData && finalizeData.processing_info && finalizeData.processing_info.state;
    if (finalizeState && finalizeState !== 'succeeded') {
        appendLog(` - FINALIZE processing state: ${finalizeState}`);
        const ready = await waitForDirectMediaReady(mediaId);
        if (!ready) {
            processFailed();
            return null;
        }
    }

    appendLog('Successfully uploaded');
    return mediaId;
}

async function performValidation(image) {
    appendLog('------');

    const mediaId = await uploadImage(image);
    if (!mediaId) {
        return;
    }
    startAgeVerification(mediaId);
}

// --- Shared: age verification mutation + polling ---

async function startAgeVerification(fullMediaId, attempt) {
    attempt = attempt || 1;
    appendLog(`Calling StartSelfieAgeVerificationMutation... (attempt ${attempt})`);

    const mediaId = String(fullMediaId).split('_')[0];

    let selfieRequest;
    let selfieStatus;
    try {
        selfieRequest = await fetch(`${window.location.origin}/i/api/graphql/PNS64VQh2A8sOThhLUZGww/StartSelfieAgeVerificationMutation`, {
            headers: graphqlHeaders(),
            body: JSON.stringify({ variables: { imageId: mediaId } }),
            method: "POST",
            credentials: 'include'
        });
        selfieStatus = selfieRequest.status;
        appendLog(` - Mutation responded HTTP ${selfieStatus}`);
        selfieRequest = await selfieRequest.json();
    } catch (e) {
        appendLog(`Fetch failed ${e}. Aborting.`);
        processFailed();
        return;
    }

    let selfieErrors = selfieRequest.data?.start_selfie_age_verification?.errors;
    if (selfieErrors && selfieErrors.length) {
        appendLog('Backend reported errors:');
        for (const line of selfieErrors) {
            appendLog(' - ' + JSON.stringify(line));
        }
        appendLog('Full response: ' + JSON.stringify(selfieRequest).slice(0, 800));

        // Transient 5xx from the verification backend: retry a couple of times.
        const joined = selfieErrors.join(' ');
        if (/500|internal server error/i.test(joined) && attempt < 3) {
            appendLog(`Transient backend error - retrying in 2.5 s (attempt ${attempt + 1})...`);
            setTimeout(() => {
                startAgeVerification(fullMediaId, attempt + 1);
            }, 2500);
            return;
        }

        processFailed();
        return;
    }

    const transactionId = selfieRequest.data?.start_selfie_age_verification?.transaction_id;
    if (!transactionId) {
        appendLog('Backend reported no error but also no transaction ID?');
        appendLog('Full response: ' + JSON.stringify(selfieRequest).slice(0, 800));
        processFailed();
        return;
    }
    appendLog(`Transaction ID: ${transactionId}. Waiting for result...`);

    setTimeout(() => {
        checkTransactionResult(transactionId, 0);
    }, 1000);
}

async function checkTransactionResult(transactionId, attempt) {
    if (attempt > 60) {
        appendLog('Verification still not complete after 60 attempts. Aborting.');
        processFailed();
        return;
    }

    appendLog(`Fetching status, attempt ${attempt}...`);

    let resultRequest;
    try {
        resultRequest = await fetch(`${window.location.origin}/i/api/graphql/sHACVgKhyAr4KlpWm3_MMw/StartSelfieAgeVerificationStatus`, {
            headers: graphqlHeaders(),
            body: JSON.stringify({ variables: { transactionId } }),
            method: "POST",
            credentials: 'include'
        });
        appendLog(` - Status responded HTTP ${resultRequest.status}`);
        resultRequest = await resultRequest.json();
    } catch (e) {
        appendLog('Fetch failed: ' + e + ". Aborting.");
        processFailed();
        return;
    }

    const status = resultRequest.data?.selfie_age_verification_status?.status;
    appendLog(`Current status: ${status}`);
    if (status == 'Processing') {
        setTimeout(() => {
            checkTransactionResult(transactionId, attempt + 1);
        }, 1000);
        return;
    } else if (status == 'Completed') {
        const ageVerified = resultRequest.data?.selfie_age_verification_status?.age_verified;
        appendLog(`Age verified: ${ageVerified}`);
        if (ageVerified) {
            appendLog('***************');
            appendLog('*** SUCCESS ***');
            appendLog('***************');
            if (uploadMode === 'assisted') {
                appendLog('Close the composer and discard the draft now.');
            }
            actionButton.innerText = 'Reload page';
            actionButton.onclick = () => {
                location.reload();
            }
            actionButton.disabled = false;
        } else {
            appendLog('Verification completed but age was NOT verified.');
            appendLog('Full response: ' + JSON.stringify(resultRequest.data?.selfie_age_verification_status).slice(0, 600));
            processFailed();
        }
    } else {
        appendLog('Unknown status. Full response: ' + JSON.stringify(resultRequest.data).slice(0, 600));
        processFailed();
    }
}

function processFailed() {
    if (uploadMode === 'assisted') {
        mutationStarted = false;
        if (activeMediaId) {
            consumedMediaIds.delete(activeMediaId);
            const retryId = activeMediaId;
            actionButton.innerText = 'Retry with the same image';
            actionButton.disabled = false;
            actionButton.onclick = () => {
                actionButton.disabled = true;
                actionButton.innerText = 'Waiting for an image upload in this tab...';
                scheduleMediaId(retryId, 'retry');
            };
        }
        appendLog('The process failed. Attach another image in the composer, or click Retry with the same image.');
    } else {
        actionButton.disabled = false;
        appendLog('The process failed. You can retry with another image.');
        appendLog('(If it keeps failing at INIT with a network error, an ad blocker or');
        appendLog(' DNS-level filter may be blocking upload.x.com.)');
    }
}

})();
