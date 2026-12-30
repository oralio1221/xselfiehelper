//
// xselfiehelper upload watcher - always-on MAIN-world observer (declared in manifest,
// runs at document_start on every x.com / twitter.com page).
//
// It NEVER blocks or modifies page requests. It only reads media-upload
// responses from X's own client and records the numeric media ids, so that
// later - even if the user attached the image BEFORE clicking the extension
// icon, or opened a fresh tab - the helper can pick the id up and use it for
// age verification.
//
(() => {
  if (window.__xselfiehelperWatcherInstalled) {
    return;
  }
  window.__xselfiehelperWatcherInstalled = true;

  const MAX_IDS = 20;
  const mediaIds = (window.__xselfiehelperMediaIds = window.__xselfiehelperMediaIds || []);
  // id -> { ready: bool, firstSeen: ts } ; "ready" means X reported the media as
  // finalized/processed, so it is safe to reference it from a mutation.
  const mediaStates = (window.__xselfiehelperMediaStates = window.__xselfiehelperMediaStates || {});

  function extractMediaId(text) {
    if (!text) return null;
    try {
      const data = JSON.parse(text);
      const candidates = [];
      const push = (v) => { if (v != null && String(v).length) candidates.push(String(v)); };
      push(data.media_id_string);
      push(data.media_id);
      push(data.media && data.media.media_id_string);
      push(data.media && data.media.media_id);
      push(data.data && data.data.media_id);
      push(data.data && data.data.id);
      return candidates.length ? candidates[0] : null;
    } catch (e) {
      return null;
    }
  }

  function isPlausibleMediaId(id) {
    // Only long numeric strings. media_key ("3_123...") is NOT a media id.
    return /^[0-9]{15,25}$/.test(id || '');
  }

  function shouldInspect(url) {
    if (!url) return false;
    return (
      /upload\.x\.com|upload\.twitter\.com/i.test(url) ||
      /\/i\/api\/[\w.]+\/media/i.test(url) ||
      /\/i\/media\/upload/i.test(url) ||
      /\/2\/media\/upload/i.test(url)
    );
  }

  // Heuristics for "the media is final now". X's responses vary between the
  // legacy upload.json flow (FINALIZE command) and possible GraphQL variants.
  function isFinalizeSignal(url, text, id) {
    if (/finalize/i.test(url || '')) return true;
    if (/processing_info/i.test(text || '') && /succeeded/i.test(text || '')) return true;
    // A full media entity (with media_key + size/original_info) echoed back
    // usually mirrors the post-finalize state.
    if (id && text && text.indexOf(id) !== -1 &&
        /media_key/i.test(text) && /(original_info|"size"\s*:)/i.test(text)) return true;
    return false;
  }

  function record(url, payload) {
    try {
      const text =
        typeof payload === 'string'
          ? payload
          : payload != null
            ? (() => { try { return JSON.stringify(payload); } catch (e) { return ''; } })()
            : '';
      const id = extractMediaId(text);
      if (!id || !isPlausibleMediaId(id)) {
        // Fallback: FINALIZE responses may not echo media_id. If the URL carries
        // it, use that.
        const m = /[?&]media_id=([0-9]{15,25})/.exec(url || '');
        if (m && isFinalizeSignal(url, text, m[1])) {
          const fid = m[1];
          if (!mediaStates[fid]) mediaStates[fid] = { ready: false, firstSeen: Date.now() };
          mediaStates[fid].ready = true;
          mediaStates[fid].readyAt = Date.now();
          const isNewFid = mediaIds.indexOf(fid) === -1;
          if (isNewFid) {
            mediaIds.push(fid);
            if (mediaIds.length > MAX_IDS) mediaIds.shift();
            if (typeof window.__xselfiehelperOnMediaId === 'function') {
              try { window.__xselfiehelperOnMediaId(fid); } catch (e) {}
            }
          }
        }
        return;
      }

      if (!mediaStates[id]) {
        mediaStates[id] = { ready: false, firstSeen: Date.now() };
      }
      if (isFinalizeSignal(url, text, id)) {
        mediaStates[id].ready = true;
        mediaStates[id].readyAt = Date.now();
      }

      const isNew = mediaIds.indexOf(id) === -1;
      if (isNew) {
        mediaIds.push(id);
        if (mediaIds.length > MAX_IDS) mediaIds.shift();
      }

      if (isNew && typeof window.__xselfiehelperOnMediaId === 'function') {
        try { window.__xselfiehelperOnMediaId(id); } catch (e) {}
      }
    } catch (e) {}
  }

  // --- XHR observer ---
  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    this._xshWatchUrl = String(url);
    return xhrOpen.apply(this, [method, url, ...args]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    try {
      if (shouldInspect(this._xshWatchUrl)) {
        this.addEventListener('load', () => {
          try {
            if (this.responseType === '' || this.responseType === 'text') {
              record(this._xshWatchUrl, this.responseText);
            } else if (this.responseType === 'json') {
              record(this._xshWatchUrl, this.response);
            }
          } catch (e) {}
        });
      }
    } catch (e) {}
    return xhrSend.apply(this, [body]);
  };

  // --- fetch observer ---
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      let url = '';
      if (typeof input === 'string') {
        url = input;
      } else if (input && typeof input.url === 'string') {
        url = input.url;
      } else if (input != null) {
        try { url = String(input); } catch (e) {}
      }
      const promise = origFetch.apply(this, arguments);
      if (shouldInspect(url)) {
        try {
          promise.then((res) => {
            try {
              res.clone().text().then((text) => record(url, text)).catch(() => {});
            } catch (e) {}
          }).catch(() => {});
        } catch (e) {}
      }
      return promise;
    };
  }
})();
