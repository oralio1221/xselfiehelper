(() => {
  if (window.__xselfiehelperBridgeInstalled) {
    return;
  }
  window.__xselfiehelperBridgeInstalled = true;

  const api = globalThis.browser ?? globalThis.chrome;

  function runtimeSend(message) {
    return new Promise((resolve) => {
      // Firefox's browser.* API is Promise-based and does not accept the
      // Chrome-style callback argument. Passing a callback there makes
      // sendMessage treat it as a different signature (and never call back),
      // leaving every upload probe hanging until its timeout.
      if (globalThis.browser && globalThis.browser.runtime) {
        try {
          Promise.resolve(globalThis.browser.runtime.sendMessage(message)).then(
            (response) => resolve(response),
            () => resolve(undefined)
          );
        } catch (err) {
          resolve(undefined);
        }
        return;
      }

      try {
        api.runtime.sendMessage(message, (response) => {
          // Explicitly read lastError to surface "extension context invalidated"
          // instead of leaving an unchecked-error warning in the console.
          void api.runtime.lastError;
          resolve(response);
        });
      } catch (err) {
        resolve(undefined);
      }
    });
  }

  async function fileToBase64(file) {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    } catch (arrayBufferError) {
      // Firefox: a File received through window.postMessage from the MAIN world
      // is a cross-compartment object. Its arrayBuffer() result can fail with
      // "Permission denied to access property constructor"; FileReader reads
      // the wrapped blob directly.
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Could not read the selected file'));
        reader.readAsDataURL(file);
      });
      const comma = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1;
      if (comma === -1) {
        throw new Error('Unexpected FileReader result');
      }
      return dataUrl.slice(comma + 1);
    }
  }

  window.addEventListener('message', async (event) => {
    // Only accept same-origin frames that speak the xselfiehelper protocol.
    if (event.source !== window) {
      return;
    }
    const data = event.data;
    if (!data || data.__xselfiehelper !== true || !data.request) {
      return;
    }

    const id = data.id;
    try {
      let request = data.request;

      if (
        request.op === 'append' &&
        request.file &&
        typeof request.file.arrayBuffer === 'function'
      ) {
        // Do not rely on `instanceof File`: in Firefox the File coming from the
        // page's MAIN world can be a cross-compartment object whose prototype is
        // not the isolated world's File.
        const imageBase64 = await fileToBase64(request.file);
        const { file: _file, ...rest } = request;
        request = { ...rest, imageBase64 };
      }

      const response = await runtimeSend({
        __xselfiehelper: true,
        id,
        request,
      });

      if (!response || response.__xselfiehelper !== true) {
        throw new Error(
          'No answer from the extension background. If you just reloaded or updated ' +
            'the extension, reload this tab and click the icon again.'
        );
      }

      event.source.postMessage({ ...response, replyTo: id }, window.location.origin);
    } catch (err) {
      event.source.postMessage(
        {
          __xselfiehelper: true,
          id,
          ok: false,
          fatal: true,
          error: String((err && err.message) || err),
          replyTo: id,
        },
        window.location.origin
      );
    }
  });
})();
