const api = globalThis.browser ?? globalThis.chrome;

const UPLOAD_BASE = "https://upload.x.com/i/media/upload.json";

function isXUrl(urlString) {
  if (!urlString) {
    return false;
  }
  let url;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  const host = url.hostname;
  return (
    host === 'x.com' ||
    host === 'twitter.com' ||
    host.endsWith('.x.com') ||
    host.endsWith('.twitter.com')
  );
}

async function doFetch(request) {
  let url;
  let options;

  if (request.op === 'init') {
    url =
      `${UPLOAD_BASE}?command=INIT` +
      `&total_bytes=${encodeURIComponent(request.totalBytes)}` +
      `&media_type=${encodeURIComponent(request.mediaType)}` +
      `&media_category=${encodeURIComponent(request.mediaCategory || 'tweet_image')}`;
    options = { method: 'POST', headers: request.headers, credentials: 'include' };
  } else if (request.op === 'append') {
    const binary = atob(request.imageBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: request.mediaType || 'image/jpeg' });

    const formData = new FormData();
    formData.append('media', blob, 'selfie.jpeg');
    formData.append('command', 'APPEND');
    formData.append('media_id', String(request.mediaId));
    formData.append('segment_index', '0');

    url = UPLOAD_BASE;
    options = { method: 'POST', headers: request.headers, body: formData, credentials: 'include' };
  } else if (request.op === 'finalize') {
    url = `${UPLOAD_BASE}?command=FINALIZE&media_id=${encodeURIComponent(String(request.mediaId))}`;
    options = { method: 'POST', headers: request.headers, credentials: 'include' };
  } else if (request.op === 'status') {
    url = `${UPLOAD_BASE}?command=STATUS&media_id=${encodeURIComponent(String(request.mediaId))}`;
    options = { method: 'GET', headers: request.headers, credentials: 'include' };
  } else {
    throw new Error(`Unknown operation: ${request.op}`);
  }

  // Extension service-worker fetches are exempt from page CORS/CSP as long as the
  // target origin is covered by host_permissions, which this extension declares
  // for upload.x.com. This is why these requests live here instead of the page.
  const response = await fetch(url, options);
  const body = await response.text();
  return { status: response.status, body };
}

api.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !isXUrl(tab.url)) {
    return;
  }

  try {
    // The header-capture hook MUST run in the page's main world (it patches the
    // page's own XMLHttpRequest). The network bridge runs isolated and talks to
    // this background worker via chrome.runtime messaging.
    await api.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['inject.js'],
      world: 'MAIN',
    });
  } catch (err) {
    console.error('xselfiehelper: failed to inject main-world helper', err);
  }

  try {
    await api.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['bridge.js'],
      world: 'ISOLATED',
    });
  } catch (err) {
    console.error('xselfiehelper: failed to inject network bridge', err);
  }
});

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.__xselfiehelper !== true || !message.request) {
    return false;
  }
  (async () => {
    try {
      const result = await doFetch(message.request);
      sendResponse({
        __xselfiehelper: true,
        id: message.id,
        ok: true,
        status: result.status,
        body: result.body,
      });
    } catch (err) {
      sendResponse({
        __xselfiehelper: true,
        id: message.id,
        ok: false,
        fatal: true,
        error: String((err && err.message) || err),
      });
    }
  })();
  return true; // keep the channel open for the async sendResponse
});
