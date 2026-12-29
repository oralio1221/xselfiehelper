(() => {
  if (window.__xselfiehelperBridgeInstalled) {
    return;
  }
  window.__xselfiehelperBridgeInstalled = true;

  const api = globalThis.browser ?? globalThis.chrome;

  function runtimeSend(message) {
    return new Promise((resolve) => {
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
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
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

      if (request.op === 'append' && request.file instanceof File) {
        const imageBase64 = await fileToBase64(request.file);
        request = { ...request, file: undefined, imageBase64 };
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
