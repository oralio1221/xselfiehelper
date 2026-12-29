<div align="center">
<table align="center" style="border-collapse:collapse;">
<tr>
<td valign="middle" align="right">
<pre style="margin:0; background:transparent; border:none; text-align:left; display:inline-block;">
⠀⠀⠀⠀⠀⠀⠀⠀⢀⣴⣿⣿⣿⣷⣶⣴⣾⣿⣿⣿⣦⡀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⣀⣤⣤⣴⣾⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣷⣤⣤⣤⣄⠀⠀⠀⠀
⠀⠀⠀⣼⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣷⠀⠀⠀
⠀⠀⠀⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡀⠀⠀
⢀⣤⣾⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣦⡀
⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠟⠁⢈⢻⣿⣿⣿⣿⣿⣿⣿
⢿⣿⣿⣿⣿⣿⣿⣿⡿⠻⣿⣿⣿⣿⣿⣿⣿⠟⠁⠠⢀⣴⣿⣿⣿⣿⣿⣿⣿⣿
⢈⣿⣿⣿⣿⣿⣿⣯⡁⠀⠈⠻⣿⣿⣿⠟⠁⢀⣐⣽⣿⣿⣿⣿⣿⣿⣿⣿⣿⡁
⣾⣿⣿⣿⣿⣿⣿⣿⣿⣦⡀⠀⠈⠛⠁⠂⢔⣴⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣷
⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣦⡀⠀⢐⣴⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿
⠈⠛⢿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣶⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠟⠁
⠀⠀⠀⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠇⠀⠀
⠀⠀⠀⢻⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡿⠀⠀⠀
⠀⠀⠀⠀⠉⠛⠛⠛⢿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠟⠛⠛⠉⠁⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠻⣿⣿⣿⠿⢿⡻⠿⣿⣿⣿⠟⠁⠀⠀⠀⠀⠀⠀⠀⠀
</pre>
</td>
<td valign="middle" align="left">
<h1 style="margin:0; padding-left:20px;">xselfiehelper</h1>
</td>
</tr>
</table>
</div>

Browser extension for [x.com](https://x.com) (and legacy `twitter.com` domains) that helps you upload a selfie to X's age-verification flow. It only provides the selfie upload helper: it does not disable or bypass the age-assurance prompt.

Works in **Chrome** (111+) and **Firefox** (128+).

## How it works

Click the extension icon on an x.com tab to inject the helper. The helper:

1. Captures the authentication headers X uses for its own internal API calls. If no live request is observed, it can fall back to the readable `ct0` cookie plus X's public web bearer token.
2. Probes the legacy direct upload endpoint (`upload.x.com/i/media/upload.json?command=INIT`). Direct upload is done from the extension's background service worker so it is not blocked by page CORS/CSP.
3. If direct upload is available (HTTP 200), lets you pick a **JPEG** selfie and uploads it directly.
4. If direct upload is blocked (HTTP 403, the current normal case), switches to **assisted mode**: attach your selfie JPEG in X's own post composer without publishing. X's own client uploads it, an always-on `watcher.js` records the resulting numeric media id, and the helper waits until the media is finalized.
5. Calls X's GraphQL age-verification mutation with that media id and polls the status endpoint until verification completes.

The helper UI is a small, collapsible corner panel, so the post composer stays usable in assisted mode.

## Installation

### Chrome / Chromium / Edge

1. Clone this repository.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the repository folder.

### Firefox

1. Clone this repository.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and choose `manifest.json`.

For a permanent Firefox install you will need to sign the extension through Mozilla Add-ons or use Firefox Developer Edition with `xpinstall.signatures.required` disabled. Update `browser_specific_settings.gecko.id` in `manifest.json` before publishing under your own name.

## Usage

### Selfie verification helper

1. Open your timeline on x.com while logged in.
2. Click the **xselfiehelper** extension icon.
3. Wait for the helper to capture authentication headers. If it is waiting, scroll the timeline or open any post to force an API call.
   - If direct upload works, click **Pick a selfie image** and choose a **JPEG** photo.
   - If direct upload is blocked, **assisted mode** starts: open X's post composer, attach your selfie JPEG, and do **not** publish. The helper captures the media id automatically and starts verification.
4. Wait for **SUCCESS** in the helper panel. In assisted mode, close the composer and discard the draft.
5. Click **Reload page**.

Any ordinary phone-style photo works; there is no fixed dimension requirement.
Practical recommendations: JPEG, under ~5 MB, portrait or square framing, face
clearly visible and well lit. Use a photo of a real adult face; aged/celebrity
photos work too since facial age estimation never does an identity match.

## Warnings

- **Use at your own risk.** This project is not affiliated with, endorsed by, or supported by X Corp.
- You are responsible for complying with X's Terms of Service and applicable laws in your jurisdiction.
- The selfie helper may occasionally leave an account in a bad state ("You have already verified your age. Please restart your app to continue"). Reports suggest this can happen even with valid-looking images.
- Use a real adult photo in **JPEG** format only. PNG and obviously invalid images appear more likely to cause issues.
- GraphQL operation IDs in `inject.js` are hardcoded and may break when X updates its web client.
- Only long numeric media ids are accepted as `imageId`; `media_key` values such as `3_123...` are rejected.

## Project layout

```
xselfiehelper/
  manifest.json    Extension manifest (MV3)
  watcher.js       Always-on media-id observer (MAIN world)
  background.js    Toolbar click handler, upload requests and message relay
  bridge.js        Isolated-world relay between page helper and background
  inject.js        Helper UI, header capture and verification flow
  icons/           Extension icons
```

## Permissions

| Permission | Why |
|---|---|
| `scripting` | Inject the selfie helper and bridge on toolbar click |
| `activeTab` | Run only on the tab you interact with |
| `host_permissions` for x.com / twitter.com / upload.x.com | Content scripts and API calls |

The extension requests no `cookies`, `storage`, or broad `<all_urls>` access.

## Building a release zip

From the repository root:

```sh
zip -r xselfiehelper.zip . -x '*.git*' -x '.DS_Store' -x 'xselfiehelper.zip'
```

Upload the zip to the Chrome Web Store or sign it for Firefox distribution.

## Contributing

Issues and pull requests are welcome. Keep changes small and focused. Do not commit signing keys, personal Firefox extension IDs, or packaged `.crx` / `.xpi` files.

## License

MIT — Copyright (c) 2026 vurzumm. See [LICENSE](LICENSE).

`xselfiehelper` is a fork of `xbypass` by vurzumm.
