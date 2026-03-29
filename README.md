# Multi AI Split Screen

A Chrome/Edge Manifest V3 extension for comparing multiple AI web apps side by side in one controller window.

Type once, send to multiple models, and compare responses in parallel.

## Features

- 2 / 3 / 4 / 6 split layouts
- Per-pane model selection
- Broadcast text input to all visible panes
- Attachment sending for images and files
- Per-pane refresh and open-in-new-tab actions
- Saved layout, model, and timing preferences
- No build step required for local use

## Supported Models

- Doubao
- ChatGLM
- DeepSeek
- Gemini
- Qwen
- ChatGPT
- Grok
- Claude
- Kimi

Support depends on each site's current DOM structure. If a provider changes its UI, selectors may need to be updated.

## How It Works

The extension opens a dedicated controller window and renders multiple iframes, one for each selected AI site. It then uses `chrome.scripting.executeScript` to inject interaction logic into the target frame and simulate user actions such as:

- typing into the chat input
- clicking the send button
- uploading files through file inputs, drop zones, or paste flows

To make iframe embedding possible, the extension uses `declarativeNetRequest` rules to remove response headers such as `X-Frame-Options` and `Content-Security-Policy` for supported sites.

## Important Notes

- This project is not affiliated with any supported AI provider.
- Compatibility is inherently brittle because it depends on third-party web UIs.
- Some attachment flows rely on simulated browser events and may stop working after site updates.
- You are responsible for using this project in a way that complies with the terms of the sites you access.

## Installation

### Load as an unpacked extension

1. Clone the repository:

```bash
git clone https://github.com/aL0ng-z/multi-llm-chrome-plugin.git
cd multi-llm-chrome-plugin
```

2. Open your browser extension page:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`

3. Enable Developer Mode.

4. Click `Load unpacked` and select the project folder.

## Usage

1. Click the extension icon to open the controller window.
2. Choose a split layout.
3. Select the model shown in each pane.
4. Enter a prompt in the bottom input box.
5. Click `Send All` or use the configured shortcut.

### Attachments

- Images and files can be selected from the attachment button next to the input.
- Attachments are prepared once and then distributed to all visible panes.
- Real-world success rates depend on the target site's upload implementation.

## Project Structure

```text
.
├─ manifest.json
├─ background.js
├─ popup.html
├─ popup.js
├─ popup.css
├─ content.js
├─ rules.json
├─ resources/
└─ LICENSE
```

## Development

This is a plain browser extension project. There is no bundler, package manager, or build pipeline in the default workflow.

Useful local checks:

```bash
node --check popup.js
node --check background.js
node --check content.js
```

## Known Limitations

- Third-party site updates can break selectors at any time.
- Login state is managed separately by each embedded site.
- Some providers require site-specific timing or upload handling logic.
- First-load behavior may differ from warm-page behavior on some sites.

## Contributing

Issues and pull requests are welcome. Small, targeted fixes are preferred over large refactors when dealing with site compatibility.

## License

MIT. See [LICENSE](LICENSE).
