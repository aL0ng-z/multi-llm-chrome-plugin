// Background Service Worker
const CONTROLLER_PAGE = 'popup.html';
const FRAME_CACHE_TTL_MS = 3000;
const frameResolveCache = new Map();

async function getSessionState() {
  const result = await chrome.storage.session.get(['multiAISession']);
  return result.multiAISession || {};
}

async function setSessionState(state) {
  await chrome.storage.session.set({ multiAISession: state });
}

async function openOrFocusController() {
  const session = await getSessionState();

  if (session.controllerWindowId) {
    try {
      const existingWindow = await chrome.windows.get(session.controllerWindowId);
      await chrome.windows.update(existingWindow.id, { focused: true });
      return existingWindow;
    } catch {
      await setSessionState({ ...session, controllerWindowId: null, controllerTabId: null });
    }
  }

  const displays = await chrome.system?.display?.getInfo() || [];
  const primaryDisplay = displays.find(d => d.isPrimary) || displays[0];

  let width = 1400;
  let height = 900;
  let left = 100;
  let top = 50;

  if (primaryDisplay) {
    width = Math.min(1400, primaryDisplay.workArea.width - 100);
    height = Math.min(900, primaryDisplay.workArea.height - 100);
    left = Math.floor((primaryDisplay.workArea.width - width) / 2);
    top = Math.floor((primaryDisplay.workArea.height - height) / 2);
  }

  const newWindow = await chrome.windows.create({
    url: chrome.runtime.getURL(CONTROLLER_PAGE),
    type: 'popup',
    width: width,
    height: height,
    left: left,
    top: top
  });

  const tab = newWindow.tabs?.[0];

  await setSessionState({
    ...session,
    controllerWindowId: newWindow.id,
    controllerTabId: tab?.id
  });

  return newWindow;
}

chrome.runtime.onInstalled?.addListener(() => {
  console.log('[Multi AI] 插件已安装');

  chrome.contextMenus.create({
    id: 'multi-ai-split',
    title: '在Multi AI分屏中打开',
    contexts: ['page', 'link']
  });
});

chrome.action?.onClicked?.addListener(() => {
  openOrFocusController();
});

chrome.contextMenus.onClicked?.addListener((info, tab) => {
  if (info.menuItemId === 'multi-ai-split') {
    const url = info.linkUrl || info.pageUrl;

    getSessionState()
      .then(session => setSessionState({ ...session, pendingOpenUrl: url }))
      .then(openOrFocusController);
  }
});

chrome.windows.onRemoved?.addListener(async (windowId) => {
  const session = await getSessionState();
  if (session.controllerWindowId && windowId === session.controllerWindowId) {
    await setSessionState({
      controllerTabId: null,
      controllerWindowId: null,
      splitTabs: [],
      splitWindows: [],
      pendingOpenUrl: null
    });
  }
});

chrome.runtime.onMessage?.addListener((request, sender, sendResponse) => {
  switch (request.action) {
    case 'registerController': {
      getSessionState()
        .then(session => setSessionState({ ...session, controllerTabId: sender.tab?.id || session.controllerTabId }))
        .then(() => sendResponse({ ok: true }))
        .catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }

    case 'updateTabInfo':
      updateTabInfo(sender.tab.id, request.info);
      break;

    case 'getTabInfo':
      getTabInfo(request.tabId).then(sendResponse);
      return true;

    case 'sendMessageToFrame':
      handleSendMessageToFrame(request, sendResponse);
      return true;

    case 'sendImageToFrame':
      handleSendImageToFrame(request, sendResponse);
      return true;

    case 'sendFileToFrame':
      handleSendFileToFrame(request, sendResponse);
      return true;
  }
});

async function handleSendMessageToFrame(request, sendResponse) {
  const { tabId, targetOrigin, frameName, splitIndex, message } = request;

  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });

    if (!frames || frames.length === 0) {
      sendResponse({ success: false, error: 'No frames found' });
      return;
    }

    const targetHost = new URL(targetOrigin).hostname;

    let targetFrame = null;

    const matchingFrames = frames.filter(frame => {
      try {
        if (!frame.url || frame.url === 'about:blank') return false;
        const frameHost = new URL(frame.url).hostname;
        return frameHost === targetHost ||
               frameHost.endsWith('.' + targetHost) ||
               targetHost.endsWith('.' + frameHost);
      } catch {
        return false;
      }
    });

    if (matchingFrames.length === 0) {
      sendResponse({ success: false, error: `Frame not found for ${targetOrigin}` });
      return;
    }

    if (matchingFrames.length === 1) {
      targetFrame = matchingFrames[0];
    } else {
      for (const frame of matchingFrames) {
        try {
          const nameCheckResults = await chrome.scripting.executeScript({
            target: { tabId: tabId, frameIds: [frame.frameId] },
            func: (expectedName) => window.name === expectedName,
            args: [frameName]
          });
          if (nameCheckResults?.[0]?.result === true) {
            targetFrame = frame;
            break;
          }
        } catch {
          // 忽略执行失败的 frame
        }
      }

      if (!targetFrame) {
        targetFrame = matchingFrames[0];
      }
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId, frameIds: [targetFrame.frameId] },
      func: injectAndSendMessage,
      args: [message]
    });

    const result = results?.[0]?.result;
    sendResponse({
      success: result?.success || false,
      error: result?.error,
      method: result?.method,
      hostname: result?.hostname
    });

  } catch (error) {
    sendResponse({ success: false, error: `执行脚本失败: ${error.message}` });
  }
}

async function injectAndSendMessage(message) {
  const hostname = window.location.hostname;

  const SITE_CONFIG = {
    'www.doubao.com': {
      inputSelectors: [
        'textarea[data-testid="chat-input"]',
        'textarea[data-testid*="input"]',
        '#chat-input textarea',
        '#chat-input-area textarea',
        'textarea[placeholder*="输入"]',
        'textarea[placeholder*="问"]',
        'textarea[placeholder*="Message"]',
        '[class*="chat-input"] textarea',
        '[class*="input-area"] textarea',
        'div[class*="editor"] [contenteditable="true"]',
        'div[contenteditable="true"][data-testid*="editor"]',
        'div[contenteditable="true"][aria-label*="输入"]',
        'div[contenteditable="true"][aria-label*="内容"]',
        '[data-testid*="editor"]',
        '[data-testid*="input"]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendSelectors: [
        'button[data-testid="send-button"]:not([disabled])',
        'div[data-testid="send-button"]:not([disabled])',
        'button[data-testid*="send"]:not([disabled])',
        '[data-testid*="send-button"]',
        'button[class*="send-btn"]:not([disabled])',
        'button[class*="sendBtn"]:not([disabled])',
        'div[class*="send-btn"]:not([disabled])',
        'button[class*="send"]:not([disabled])',
        'button[aria-label*="发送"]',
        'button[aria-label*="Send"]',
        'button[class*="submit"]:not([disabled])',
        'div[class*="submit"]:not([disabled])',
        'button[class*="confirm"]:not([disabled])',
        'div[role="button"][class*="send"]',
        'div[role="button"][class*="submit"]'
      ],
      useEnter: true,
      enterWithoutShift: true,
      preferEnter: true,
      extraInputEvents: true
    },
    'www.kimi.com': {
      inputSelectors: [
        '[data-testid="msh-chatinput-editor"]',
        'div[data-slate-editor="true"]',
        'div[contenteditable="true"][data-slate-editor]',
        'div.editor-container [contenteditable="true"]',
        'div[contenteditable="true"]'
      ],
      sendSelectors: [
        '[data-testid="msh-chatinput-send-button"]',
        'button[data-testid*="send"]',
        'button[class*="send"]'
      ],
      useEnter: true,
      isSlate: true
    },
    'gemini.google.com': {
      inputSelectors: [
        'div[contenteditable="true"].ql-editor',
        'rich-textarea .ql-editor',
        '.text-input-field_textarea-wrapper [contenteditable="true"]',
        'div.ql-editor[contenteditable="true"]',
        'rich-textarea div[contenteditable="true"]',
        'div[contenteditable="true"][aria-label]',
        'div[contenteditable="true"]'
      ],
      sendSelectors: [
        'button.send-button:not([disabled])',
        'button[aria-label="Send message"]',
        'button[data-test-id="send-button"]'
      ],
      useEnter: true,
      enterWithoutShift: true,
      preferEnter: true,
      isContentEditable: true
    },
    'chat.deepseek.com': {
      inputSelectors: [
        '#chat-input',
        'textarea[placeholder]',
        'textarea'
      ],
      sendSelectors: [
        'div[role="button"][class*="send"]',
        'button[aria-label*="Send"]',
        'div[class*="send"]'
      ],
      useEnter: true
    },
    'chat.qwen.ai': {
      inputSelectors: [
        'textarea[placeholder]',
        'textarea[class*="input"]',
        'textarea'
      ],
      sendSelectors: [
        'button[type="submit"]',
        'button[class*="send"]',
        'button[aria-label*="发送"]'
      ],
      useEnter: true
    },
    'chatglm.cn': {
      inputSelectors: [
        'textarea[placeholder]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendSelectors: [
        'button[type="submit"]',
        'button[class*="send"]'
      ],
      useEnter: true
    },
    'chatgpt.com': {
      inputSelectors: [
        '#prompt-textarea',
        'div[contenteditable="true"][id="prompt-textarea"]',
        'textarea[placeholder]'
      ],
      sendSelectors: [
        'button[data-testid="send-button"]',
        'button[aria-label*="Send message"]'
      ],
      useEnter: false
    },
    'grok.com': {
      inputSelectors: [
        'textarea[data-testid]',
        'textarea[rows]',
        'div[contenteditable="true"]',
        'textarea[placeholder*="Ask"]',
        'textarea[placeholder*="Message"]',
        'textarea[class*="input"]',
        'textarea[placeholder]',
        'textarea'
      ],
      sendSelectors: [
        'button[type="submit"]',
        'button[aria-label*="Send"]',
        'button[aria-label*="Submit"]',
        'button[class*="send"]',
        'button svg'
      ],
      useEnter: true,
      enterWithoutShift: true
    },
    'claude.ai': {
      inputSelectors: [
        'div[contenteditable="true"][class*="ProseMirror"]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendSelectors: [
        'button[aria-label*="Send"]',
        'button[type="submit"]'
      ],
      useEnter: true
    }
  };

  const config = SITE_CONFIG[hostname] || {
    inputSelectors: ['textarea', 'div[contenteditable="true"]'],
    sendSelectors: ['button[type="submit"]'],
    useEnter: true
  };

  console.log(`[Multi-AI] 正在处理: ${hostname}, 配置:`, config);

  try {
    let inputEl = null;
    let matchedSelector = null;
    for (const selector of config.inputSelectors) {
      try {
        const el = document.querySelector(selector);
        if (el && isVisible(el)) {
          inputEl = el;
          matchedSelector = selector;
          break;
        }
      } catch (e) {
        // 选择器可能无效
      }
    }

    if (!inputEl) {
      const allSelectors = config.inputSelectors.join(', ');
      return { success: false, error: `[${hostname}] 未找到输入框, 尝试的选择器: ${allSelectors}` };
    }

    const inputType = inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT'
      ? inputEl.tagName
      : (config.isSlate ? 'Slate' : (config.isContentEditable ? 'ContentEditable' : 'DIV'));
    console.log(`[Multi-AI] 找到输入框: ${matchedSelector}, 类型: ${inputType}`);

    inputEl.focus();
    inputEl.click();

    await new Promise(r => setTimeout(r, 100));

    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      console.log(`[Multi-AI] 使用 value 设置文本`);
      inputEl.value = message;
      const proto = inputEl.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(inputEl, message);
      }
      inputEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));

      if (config.extraInputEvents) {
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
        inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true, composed: true }));
        inputEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      }
    } else if (inputEl.contentEditable === 'true') {
      inputEl.focus();

      if (config.isSlate) {
        console.log(`[Multi-AI] 使用 Slate 模式设置文本`);
        inputEl.innerHTML = '';
        inputEl.focus();
        await new Promise(r => setTimeout(r, 50));
        document.execCommand('insertText', false, message);
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: message
        }));
      } else if (config.isContentEditable) {
        console.log(`[Multi-AI] 使用 ContentEditable 模式设置文本`);
        inputEl.innerHTML = '';
        inputEl.focus();
        const textNode = document.createTextNode(message);
        inputEl.appendChild(textNode);
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(inputEl);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: message
        }));
        console.log(`[Multi-AI] ContentEditable 设置完成, 内容: ${inputEl.textContent?.substring(0, 50)}...`);
      } else {
        console.log(`[Multi-AI] 使用普通 ContentEditable 模式设置文本`);
        inputEl.innerHTML = '';
        inputEl.focus();
        await new Promise(r => setTimeout(r, 50));
        inputEl.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          composed: true,
          cancelable: true,
          inputType: 'insertText',
          data: message
        }));
        const textNode = document.createTextNode(message);
        inputEl.appendChild(textNode);
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(inputEl);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: message
        }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 100));
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: message
        }));
        console.log(`[Multi-AI] 普通 ContentEditable 设置完成, 内容: ${inputEl.textContent?.substring(0, 50)}...`);
      }
    }

    return new Promise(resolve => {
      setTimeout(async () => {
        if (config.preferEnter && config.useEnter) {
          inputEl.focus();
          inputEl.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            composed: true,
            inputType: 'insertText'
          }));
          await new Promise(r => setTimeout(r, 200));
          const enterEventInit = {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            composed: true,
            cancelable: true
          };
          inputEl.dispatchEvent(new KeyboardEvent('keydown', enterEventInit));
          inputEl.dispatchEvent(new KeyboardEvent('keypress', enterEventInit));
          inputEl.dispatchEvent(new KeyboardEvent('keyup', enterEventInit));
          setTimeout(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', enterEventInit));
          }, 50);

          await new Promise(r => setTimeout(r, 500));
          const currentValueAfterSend = inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT'
            ? inputEl.value
            : inputEl.textContent || inputEl.innerText;

          if (currentValueAfterSend && currentValueAfterSend.trim() && currentValueAfterSend.trim() === message.trim()) {
            resolve({ success: false, hostname: hostname, error: '发送后输入框内容仍在，可能发送失败' });
          } else {
            resolve({ success: true, hostname: hostname, method: 'enter' });
          }
          return;
        }

        let clickedBtn = false;

        for (const selector of config.sendSelectors) {
          try {
            const elements = document.querySelectorAll(selector);
            for (const el of elements) {
              const clickable = el.closest('button') || el.closest('div[role="button"]') || el.closest('[class*="send"]') || el;
              if (clickable && isVisible(clickable) && !clickable.disabled) {
                clickable.click();
                clickedBtn = true;
                break;
              }
            }
          } catch (e) {
            // 选择器可能无效，继续尝试下一个
          }
          if (clickedBtn) break;
        }

        if (config.useEnter) {
          setTimeout(() => {
            const currentValue = inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT'
              ? inputEl.value
              : inputEl.textContent || inputEl.innerText;

            if (currentValue && currentValue.trim()) {
              inputEl.focus();
              const enterEventInit = {
                key: 'Enter',
                code: 'Enter',
                keyCode: 13,
                which: 13,
                bubbles: true,
                composed: true,
                cancelable: true
              };
              inputEl.dispatchEvent(new KeyboardEvent('keydown', enterEventInit));
              inputEl.dispatchEvent(new KeyboardEvent('keypress', enterEventInit));
              inputEl.dispatchEvent(new KeyboardEvent('keyup', enterEventInit));
            }

            resolve({ success: true, hostname: hostname, method: clickedBtn ? 'click+enter' : 'enter' });
          }, 100);
        } else if (clickedBtn) {
          resolve({ success: true, hostname: hostname, method: 'click' });
        } else {
          resolve({ success: false, hostname: hostname, error: '未能发送' });
        }
      }, 300);
    });

  } catch (error) {
    return { success: false, error: `[${hostname}] ${error.message}` };
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.opacity !== '0'
      && el.offsetWidth > 0
      && el.offsetHeight > 0;
  }
}

const tabInfoMap = new Map();
function getFrameCacheKey(tabId, targetOrigin, frameName) {
  return `${tabId}::${targetOrigin}::${frameName}`;
}

function getCachedFrame(tabId, targetOrigin, frameName) {
  const key = getFrameCacheKey(tabId, targetOrigin, frameName);
  const cached = frameResolveCache.get(key);

  if (!cached) {
    return null;
  }

  if (cached.expiresAt <= Date.now()) {
    frameResolveCache.delete(key);
    return null;
  }

  return cached;
}

function setCachedFrame(tabId, targetOrigin, frameName, frame) {
  const key = getFrameCacheKey(tabId, targetOrigin, frameName);
  frameResolveCache.set(key, {
    frameId: frame.frameId,
    url: frame.url,
    expiresAt: Date.now() + FRAME_CACHE_TTL_MS
  });
}

function clearCachedFrame(tabId, targetOrigin, frameName) {
  frameResolveCache.delete(getFrameCacheKey(tabId, targetOrigin, frameName));
}

function frameMatchesOrigin(frameUrl, targetOrigin) {
  try {
    if (!frameUrl || frameUrl === 'about:blank') return false;
    const frameHost = new URL(frameUrl).hostname;
    const targetHost = new URL(targetOrigin).hostname;
    return frameHost === targetHost ||
           frameHost.endsWith(`.${targetHost}`) ||
           targetHost.endsWith(`.${frameHost}`);
  } catch {
    return false;
  }
}

function updateTabInfo(tabId, info) {
  tabInfoMap.set(tabId, {
    ...tabInfoMap.get(tabId),
    ...info,
    lastUpdate: Date.now()
  });
}

async function getTabInfo(tabId) {
  return tabInfoMap.get(tabId) || null;
}

setInterval(() => {
  const now = Date.now();
  const timeout = 5 * 60 * 1000;

  for (const [tabId, info] of tabInfoMap.entries()) {
    if (now - info.lastUpdate > timeout) {
      tabInfoMap.delete(tabId);
    }
  }
}, 60000);

async function handleSendImageToFrameLegacy(request, sendResponse) {
  const { tabId, targetOrigin, frameName, splitIndex, imageData, imageType, imageName } = request;

  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });

    if (!frames || frames.length === 0) {
      sendResponse({ success: false, error: 'No frames found' });
      return;
    }

    const targetHost = new URL(targetOrigin).hostname;
    let targetFrame = null;

    const matchingFrames = frames.filter(frame => {
      try {
        if (!frame.url || frame.url === 'about:blank') return false;
        const frameHost = new URL(frame.url).hostname;
        return frameHost === targetHost ||
               frameHost.endsWith('.' + targetHost) ||
               targetHost.endsWith('.' + frameHost);
      } catch {
        return false;
      }
    });

    if (matchingFrames.length === 0) {
      sendResponse({ success: false, error: `Frame not found for ${targetOrigin}` });
      return;
    }

    if (matchingFrames.length > 1) {
      for (const frame of matchingFrames) {
        try {
          const nameCheckResults = await chrome.scripting.executeScript({
            target: { tabId: tabId, frameIds: [frame.frameId] },
            func: (expectedName) => window.name === expectedName,
            args: [frameName]
          });
          if (nameCheckResults?.[0]?.result === true) {
            targetFrame = frame;
            break;
          }
        } catch {
          // 忽略执行失败的 frame
        }
      }
    }

    if (!targetFrame) {
      targetFrame = matchingFrames[0];
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId, frameIds: [targetFrame.frameId] },
      func: injectAndPasteImage,
      args: [imageData, imageType, imageName]
    });

    const result = results?.[0]?.result;
    sendResponse({
      success: result?.success || false,
      error: result?.error
    });

  } catch (error) {
    sendResponse({ success: false, error: `发送图片失败: ${error.message}` });
  }
}

async function injectAndPasteImageLegacy(imageData, imageType, imageName) {
  try {
    const byteString = atob(imageData);
    const byteArray = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      byteArray[i] = byteString.charCodeAt(i);
    }

    const blob = new Blob([byteArray], { type: imageType });
    const clipboardItem = new ClipboardItem({
      [imageType]: blob
    });
    await navigator.clipboard.write([clipboardItem]);

    const inputEl = findInputForPaste();
    if (!inputEl) {
      return { success: false, error: '未找到可粘贴的输入框' };
    }

    inputEl.focus();
    inputEl.click();
    await new Promise(r => setTimeout(r, 100));

    const pasted = document.execCommand('paste');

    if (!pasted) {
      const ctrlVEvent = {
        key: 'v',
        code: 'KeyV',
        keyCode: 86,
        which: 86,
        ctrlKey: true,
        bubbles: true,
        composed: true,
        cancelable: true
      };
      inputEl.dispatchEvent(new KeyboardEvent('keydown', ctrlVEvent));
      inputEl.dispatchEvent(new KeyboardEvent('keyup', ctrlVEvent));
    }

    return { success: true, method: pasted ? 'execCommand' : 'keydown' };

  } catch (error) {
    return { success: false, error: error.message };
  }

  function findInputForPaste() {
    const selectors = [
      'textarea[data-testid="chat-input"]',
      '#chat-input textarea',
      'div[contenteditable="true"]',
      'textarea',
      'input[type="text"]'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && isVisible(el)) return el;
    }
    return null;
  }

function isVisible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' &&
         style.visibility !== 'hidden' &&
         style.opacity !== '0' &&
         el.offsetWidth > 0 &&
         el.offsetHeight > 0;
  }
}

async function resolveTargetFrame(tabId, targetOrigin, frameName, options = {}) {
  if (!options.forceRefresh) {
    const cachedFrame = getCachedFrame(tabId, targetOrigin, frameName);
    if (cachedFrame && frameMatchesOrigin(cachedFrame.url, targetOrigin)) {
      return { frame: cachedFrame, error: null };
    }

    if (cachedFrame) {
      clearCachedFrame(tabId, targetOrigin, frameName);
    }
  }

  const frames = await chrome.webNavigation.getAllFrames({ tabId });

  if (!frames || frames.length === 0) {
    return { frame: null, error: 'No frames found' };
  }

  let targetFrame = null;

  const matchingFrames = frames.filter(frame => frameMatchesOrigin(frame.url, targetOrigin));

  if (matchingFrames.length === 0) {
    return { frame: null, error: `Frame not found for ${targetOrigin}` };
  }

  if (matchingFrames.length > 1) {
    for (const frame of matchingFrames) {
      try {
        const nameCheckResults = await chrome.scripting.executeScript({
          target: { tabId: tabId, frameIds: [frame.frameId] },
          func: (expectedName) => window.name === expectedName,
          args: [frameName]
        });

        if (nameCheckResults?.[0]?.result === true) {
          targetFrame = frame;
          break;
        }
      } catch {
        // Ignore frame name check failures and fall back to the first match.
      }
    }
  }

  const resolvedFrame = targetFrame || matchingFrames[0];
  setCachedFrame(tabId, targetOrigin, frameName, resolvedFrame);
  return { frame: resolvedFrame, error: null };
}

async function executeAttachmentTransfer(tabId, targetOrigin, frameName, args) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { frame, error } = await resolveTargetFrame(tabId, targetOrigin, frameName, {
      forceRefresh: attempt > 0
    });

    if (!frame) {
      return { success: false, error: error || 'No frame available' };
    }

    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frame.frameId] },
        func: injectAndTransferAttachment,
        args
      });

      return results?.[0]?.result || { success: false, error: 'No execution result returned' };
    } catch (error) {
      clearCachedFrame(tabId, targetOrigin, frameName);

      if (attempt === 1) {
        return { success: false, error: `Failed to execute attachment transfer: ${error.message}` };
      }
    }
  }

  return { success: false, error: 'Attachment transfer failed' };
}

async function handleSendImageToFrame(request, sendResponse) {
  const { tabId, targetOrigin, frameName, imageData, imageType, imageName } = request;

  try {
    const result = await executeAttachmentTransfer(
      tabId,
      targetOrigin,
      frameName,
      [imageData, imageType, imageName, { kind: 'image', allowPasteFallback: true }]
    );
    sendResponse({
      success: !!result?.success,
      error: result?.error
    });
  } catch (error) {
    sendResponse({ success: false, error: `Failed to send image: ${error.message}` });
  }
}

async function handleSendFileToFrame(request, sendResponse) {
  const { tabId, targetOrigin, frameName, fileData, fileType, fileName } = request;

  try {
    const result = await executeAttachmentTransfer(
      tabId,
      targetOrigin,
      frameName,
      [fileData, fileType, fileName, { kind: 'file', allowPasteFallback: false }]
    );
    sendResponse({
      success: !!result?.success,
      error: result?.error
    });
  } catch (error) {
    sendResponse({ success: false, error: `Failed to send file: ${error.message}` });
  }
}

async function injectAndTransferAttachment(fileData, fileType, fileName, options = {}) {
  // 状态变量必须在 try 块之前声明，以便辅助函数可以访问
  let uploadSurfaceOpened = false;
  let qwenFileInputPrepared = false;
  let qwenPreparationAttempted = false;

  function inferAttachmentKind(file) {
    return file?.type?.startsWith('image/') ? 'image' : 'file';
  }

  function getSiteConfig() {
    const generic = {
      fileInputs: [
        '#filesUpload',
        'input[type="file"]#filesUpload',
        'input[type="file"][id*="filesUpload"]',
        'input[type="file"][name*="file"]',
        'input[type="file"][accept]',
        'input[type="file"]',
        '[data-testid*="file-input"]',
        '[class*="file-input"]'
      ],
      dropZones: [
        '#dropzone-container',
        '#dropzone',
        '.dropzone-container',
        '.dropzone-overlay',
        '[data-testid*="drop"]',
        '[class*="dropzone"]',
        '[class*="drop-zone"]',
        '[class*="upload-zone"]',
        '[class*="file-upload"]',
        '[class*="attachment-card"]',
        '[class*="attachment"]',
        '[class*="upload"]'
      ],
      openers: [
        '.toolkit-trigger-btn',
        '[class*="toolkit-trigger"]',
        'button[aria-label*="Upload"]',
        'button[aria-label*="upload"]',
        'button[aria-label*="Attach"]',
        'button[aria-label*="attach"]',
        'button[title*="Upload"]',
        'button[title*="Attach"]',
        '[class*="attach"]',
        '[class*="upload"]'
      ],
      pasteTargets: [
        '[data-testid="msh-chatinput-editor"]',
        '.chat-input-editor',
        'div[data-slate-editor="true"]',
        'div[contenteditable="true"][data-slate-editor]',
        'textarea[data-testid="chat-input"]',
        '#chat-input textarea',
        '#prompt-textarea',
        'rich-textarea div[contenteditable="true"]',
        'div[contenteditable="true"]',
        'textarea',
        'input[type="text"]'
      ]
    };

    const perSite = {
      'www.doubao.com': {
        fileInputs: [
          'input[type="file"][data-testid="upload-file-input"]',
          '[data-testid="upload-file-input"]',
          'input[type="file"]'
        ],
        uploadReadyTimeoutMs: 4000,
        waitForFileInputOnly: true,
        attachmentConfirmationTimeoutMs: 6000
      },
      'www.kimi.com': {
        fileInputs: [
          '#filesUpload',
          'input[type="file"][id="filesUpload"]',
          'input[type="file"]'
        ],
        dropZones: [
          '.toolkit-popover',
          '.toolkit-container',
          '.upload-file-list',
          '.chat-input',
          '.chat-editor'
        ],
        openers: [
          '.toolkit-trigger-btn',
          '.chat-editor-action .left-area .icon-button',
          '.toolkit-container [role="button"]',
          '.toolkit-container button'
        ],
        pasteTargets: [
          '[data-testid="msh-chatinput-editor"]',
          '.chat-input-editor',
          'div[data-slate-editor="true"]',
          'div[contenteditable="true"][data-slate-editor]'
        ],
        uploadReadyTimeoutMs: 1000,
        openSurfaceBeforeUse: true
      },
      'chat.qwen.ai': {
        fileInputs: [
          '#filesUpload',
          'input[type="file"][id="filesUpload"]',
          'input[type="file"]'
        ],
        dropZones: [
          '#dropzone-container',
          '#dropzone',
          '.dropzone-container',
          '.dropzone-overlay',
          '.attachment-card-container'
        ],
        openers: [
          '[class*="omni-button-drop"]',
          '[class*="advanced-dropdown"]',
          '.mode-select-open',
          '.mode-select',
          '[class*="attachment"]',
          '[class*="upload"]'
        ],
        uploadMenuTriggers: [
          '.mode-select-open',
          '.mode-select'
        ],
        uploadMenuItems: [
          '.mode-select-dropdown-item',
          '.mode-selector-drawer-control-item',
          '.mode-selector-drawer-list-item'
        ],
        preferDropZoneFirst: true,
        allowHiddenDropZones: true,
        prepareInputBeforeUse: true
      }
    };

    const siteConfig = perSite[window.location.hostname] || {};
    return {
      fileInputs: [...(siteConfig.fileInputs || []), ...generic.fileInputs],
      dropZones: [...(siteConfig.dropZones || []), ...generic.dropZones],
      openers: [...(siteConfig.openers || []), ...generic.openers],
      pasteTargets: [...(siteConfig.pasteTargets || []), ...generic.pasteTargets],
      uploadMenuTriggers: siteConfig.uploadMenuTriggers || [],
      uploadMenuItems: siteConfig.uploadMenuItems || [],
      preferDropZoneFirst: !!siteConfig.preferDropZoneFirst,
      allowHiddenDropZones: !!siteConfig.allowHiddenDropZones,
      prepareInputBeforeUse: !!siteConfig.prepareInputBeforeUse,
      uploadReadyTimeoutMs: siteConfig.uploadReadyTimeoutMs || 0,
      openSurfaceBeforeUse: !!siteConfig.openSurfaceBeforeUse,
      waitForFileInputOnly: !!siteConfig.waitForFileInputOnly,
      attachmentConfirmationTimeoutMs: siteConfig.attachmentConfirmationTimeoutMs || 450
    };
  }

  async function uploadViaInputOrDrop(file, kind) {
    const config = getSiteConfig();
    const beforeMarkers = countAttachmentMarkers();
    const beforeInputs = new Set(document.querySelectorAll('input[type="file"]'));

    if (config.uploadReadyTimeoutMs > 0) {
      await waitForUploadControls(config, file, kind, beforeInputs, config.uploadReadyTimeoutMs);
    }

    if (config.openSurfaceBeforeUse) {
      await openUploadSurface(config.openers, kind);
    }

    if (config.preferDropZoneFirst) {
      const dropFirstResult = await tryDropZoneUpload(config, file, kind, beforeMarkers);
      if (dropFirstResult.success) {
        return dropFirstResult;
      }
    }

    if (config.prepareInputBeforeUse) {
      await prepareSiteFileInput(config, kind);
    }

    let fileInput = findBestFileInput(config.fileInputs, file, kind, beforeInputs);
    if (!fileInput) {
      const opened = await openUploadSurface(config.openers, kind);
      if (opened) {
        if (config.prepareInputBeforeUse) {
          await prepareSiteFileInput(config, kind);
        }
        fileInput = await waitForFileInput(config.fileInputs, file, kind, beforeInputs);
      }
    }

    if (fileInput) {
      await simulateFileInput(fileInput, file);
      const attachmentCountIncreased = await waitForAttachmentMarkers(
        beforeMarkers,
        config.attachmentConfirmationTimeoutMs
      );
      const hasFiles = !!fileInput.files?.length;
      return {
        success: hasFiles || attachmentCountIncreased,
        method: 'fileInput',
        error: hasFiles || attachmentCountIncreased ? undefined : 'File input accepted no files'
      };
    }

    const dropResult = await tryDropZoneUpload(config, file, kind, beforeMarkers);
    if (dropResult.success) {
      return dropResult;
    }

    return { success: false, error: dropResult.error || 'No upload input or drop zone found' };
  }

  async function pasteImageIntoInput(file) {
    const config = getSiteConfig();
    const beforeMarkers = countAttachmentMarkers();
    const inputEl = findBestPasteTarget(config.pasteTargets);
    if (!inputEl) {
      return { success: false, error: 'No paste target found' };
    }

    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    focusElement(inputEl);
    await sleep(80);

    let pastePrevented = false;

    try {
      const beforeInputEvent = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        composed: true,
        inputType: 'insertFromPaste'
      });
      defineTransferProperty(beforeInputEvent, 'dataTransfer', dataTransfer);
      inputEl.dispatchEvent(beforeInputEvent);
    } catch {
      // Ignore unsupported beforeinput construction.
    }

    const pasteEvent = new Event('paste', {
      bubbles: true,
      cancelable: true,
      composed: true
    });
    defineTransferProperty(pasteEvent, 'clipboardData', dataTransfer);
    pastePrevented = inputEl.dispatchEvent(pasteEvent) === false;

    const attachmentCountIncreased = await waitForAttachmentMarkers(
      beforeMarkers,
      config.attachmentConfirmationTimeoutMs
    );
    const handled = attachmentCountIncreased || pastePrevented;

    return {
      success: handled,
      method: 'paste',
      error: handled ? undefined : 'Synthetic paste did not add an attachment'
    };
  }

  function defineTransferProperty(target, key, value) {
    try {
      Object.defineProperty(target, key, { configurable: true, value });
    } catch {
      try {
        target[key] = value;
      } catch {
        // Ignore if the event property is read only in this context.
      }
    }
  }

  async function waitForAttachmentMarkers(beforeMarkers, timeoutMs = 450) {
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      if (countAttachmentMarkers() > beforeMarkers) {
        return true;
      }

      await sleep(50);
    }

    return countAttachmentMarkers() > beforeMarkers;
  }

  function findBestFileInput(selectors, file, kind, beforeInputs) {
    const candidates = collectElements(selectors, false);
    const scored = candidates
      .map(input => ({
        input,
        score: scoreFileInput(input, file, kind, beforeInputs)
      }))
      .filter(item => item.score > -500)
      .sort((a, b) => b.score - a.score);

    return scored[0]?.input || null;
  }

  async function waitForUploadControls(config, file, kind, beforeInputs, timeoutMs) {
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      const fileInput = findBestFileInput(config.fileInputs, file, kind, beforeInputs);
      if (config.waitForFileInputOnly) {
        if (fileInput) {
          return true;
        }

        await sleep(50);
        continue;
      }

      const dropZone = findBestDropZone(config.dropZones, kind, config.allowHiddenDropZones);
      const opener = findBestUploadOpener(config.openers, kind);

      if (fileInput || dropZone || opener) {
        return true;
      }

      await sleep(50);
    }

    return false;
  }

  async function waitForFileInput(selectors, file, kind, beforeInputs) {
    for (let attempt = 0; attempt < 8; attempt++) {
      await sleep(50);
      const input = findBestFileInput(selectors, file, kind, beforeInputs);
      if (input) {
        return input;
      }
    }

    return null;
  }

  function findBestDropZone(selectors, kind, allowHidden = false) {
    const candidates = collectElements(selectors, !allowHidden);
    const scored = candidates
      .map(element => ({
        element,
        score: scoreDropZone(element, kind)
      }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored[0]?.element || null;
  }

  async function tryDropZoneUpload(config, file, kind, beforeMarkers) {
    let dropZone = findBestDropZone(config.dropZones, kind, config.allowHiddenDropZones);
    if (!dropZone) {
      const opened = await openUploadSurface(config.openers, kind);
      if (opened) {
        await sleep(120);
        dropZone = findBestDropZone(config.dropZones, kind, config.allowHiddenDropZones);
      }
    }

    if (!dropZone) {
      return { success: false, error: 'No drop zone found' };
    }

    const dropResult = await simulateDrop(dropZone, file);
    const attachmentCountIncreased = await waitForAttachmentMarkers(
      beforeMarkers,
      config.attachmentConfirmationTimeoutMs
    );
    const handled = attachmentCountIncreased || dropResult.dragOverPrevented || dropResult.dropPrevented;
    return {
      success: handled,
      method: 'drop',
      error: handled ? undefined : 'Drop zone did not handle the attachment'
    };
  }

  function findBestPasteTarget(selectors) {
    const candidates = collectElements(selectors, true);
    const scored = candidates
      .map(element => ({
        element,
        score: scorePasteTarget(element)
      }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored[0]?.element || null;
  }

  function findBestUploadOpener(selectors, kind) {
    const candidates = collectElements(selectors, true);
    const scored = candidates
      .map(element => ({
        element,
        score: scoreUploadOpener(element, kind)
      }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored[0]?.element || null;
  }

  async function openUploadSurface(selectors, kind) {
    if (uploadSurfaceOpened) {
      return true;
    }

    const opener = findBestUploadOpener(selectors, kind);
    if (!opener) {
      return false;
    }

    clickElement(opener);
    uploadSurfaceOpened = true;
    await sleep(180);
    return true;
  }

  async function prepareSiteFileInput(config, kind) {
    if (window.location.hostname !== 'chat.qwen.ai') {
      return false;
    }

    if (qwenPreparationAttempted) {
      return qwenFileInputPrepared;
    }

    qwenPreparationAttempted = true;

    const input = document.querySelector('#filesUpload');
    if (!(input instanceof HTMLInputElement)) {
      return false;
    }

    const originalClick = input.click?.bind(input);
    let clickIntercepted = false;

    try {
      input.click = () => {
        clickIntercepted = true;
      };

      const opened = await openUploadMenu(config.uploadMenuTriggers, config.uploadMenuItems, kind);
      await sleep(180);

      qwenFileInputPrepared = opened && (
        clickIntercepted ||
        !!input.getAttribute('accept') ||
        !!input.getAttribute('data-type')
      );
      return qwenFileInputPrepared;
    } finally {
      if (originalClick) {
        input.click = originalClick;
      } else {
        delete input.click;
      }
    }
  }

  async function openUploadMenu(triggerSelectors, itemSelectors, kind) {
    const triggerCandidates = collectElements(triggerSelectors, true);
    if (triggerCandidates.length === 0) {
      return false;
    }

    const trigger = triggerCandidates
      .map(element => ({ element, score: scoreUploadMenuTrigger(element) }))
      .sort((a, b) => b.score - a.score)[0]?.element;

    if (!trigger) {
      return false;
    }

    clickElement(trigger);
    await sleep(150);

    const menuItem = findBestUploadMenuItem(itemSelectors, kind);
    if (!menuItem) {
      return false;
    }

    clickElement(menuItem);
    await sleep(150);
    return true;
  }

  function findBestUploadMenuItem(selectors, kind) {
    const candidates = collectElements(selectors, true);
    const scored = candidates
      .map(element => ({ element, score: scoreUploadMenuItem(element, kind) }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored[0]?.element || null;
  }

  function scoreFileInput(input, file, kind, beforeInputs) {
    if (!input || input.tagName !== 'INPUT' || input.type !== 'file' || input.disabled) {
      return -1000;
    }

    const hint = getElementHint(input);
    const accept = (input.getAttribute('accept') || '').toLowerCase();
    const extension = getFileExtension(file.name);
    let score = 0;

    if (input.id === 'filesUpload') score += 150;
    if (beforeInputs && !beforeInputs.has(input)) score += 20;
    if (hint.includes('upload')) score += 30;
    if (hint.includes('attach')) score += 25;
    if (hint.includes('toolkit')) score += 15;
    if (hint.includes('file')) score += 12;
    if (isNearComposer(input)) score += 18;
    if (isVisible(input)) score += 8;
    if (input.multiple) score += 8;

    if (!accept) {
      score += 12;
    } else {
      if (accept.includes('*/*')) score += 20;
      if (file.type && accept.includes(file.type.toLowerCase())) score += 30;
      if (extension && accept.includes(extension)) score += 24;
      if (kind === 'image' && accept.includes('image')) score += 36;
      if (kind !== 'image' && (accept.includes('application') || accept.includes('text') || accept.includes('pdf') || accept.includes('doc'))) {
        score += 18;
      }
      if (kind !== 'image' && accept.includes('image') && !accept.includes(file.type.toLowerCase())) {
        score -= 12;
      }
    }

    return score;
  }

  function scoreDropZone(element, kind) {
    if (!element) return -1000;

    const hint = getElementHint(element);
    let score = 0;

    if (element.id === 'dropzone-container' || element.id === 'dropzone') score += 120;
    if (hint.includes('dropzone')) score += 60;
    if (hint.includes('drop')) score += 35;
    if (hint.includes('upload')) score += 28;
    if (hint.includes('attach')) score += 24;
    if (hint.includes('card')) score += 10;
    if (kind === 'image' && hint.includes('image')) score += 18;
    if (hint.includes('send')) score -= 40;
    if (isNearComposer(element)) score += 18;
    if (isVisible(element)) score += 15;

    return score;
  }

  function scorePasteTarget(element) {
    if (!element) return -1000;

    const hint = getElementHint(element);
    let score = 0;

    if (element.id === 'prompt-textarea') score += 70;
    if (hint.includes('chatinput')) score += 40;
    if (hint.includes('editor')) score += 35;
    if (hint.includes('textarea')) score += 22;
    if (hint.includes('slate')) score += 22;
    if (element.tagName === 'TEXTAREA') score += 20;
    if (element.isContentEditable || element.contentEditable === 'true') score += 24;
    if (isNearComposer(element)) score += 18;
    if (isVisible(element)) score += 15;

    return score;
  }

  function scoreUploadOpener(element, kind) {
    if (!element) return -1000;

    const hint = getElementHint(element);
    let score = 0;

    if (hint.includes('toolkit-trigger')) score += 80;
    if (hint.includes('upload')) score += 45;
    if (hint.includes('attach')) score += 38;
    if (hint.includes('toolkit')) score += 30;
    if (kind === 'image' && hint.includes('image')) score += 15;
    if (hint.includes('send')) score -= 60;
    if (isNearComposer(element)) score += 18;
    if (isVisible(element)) score += 14;

    return score;
  }

  function scoreUploadMenuTrigger(element) {
    if (!element) return -1000;

    const hint = getElementHint(element);
    let score = 0;

    if (hint.includes('mode-select-open')) score += 120;
    if (hint.includes('mode-select')) score += 80;
    if (hint.includes('plus')) score += 20;
    if (hint.includes('upload')) score += 15;
    if (isNearComposer(element)) score += 18;
    if (isVisible(element)) score += 14;

    return score;
  }

  function scoreUploadMenuItem(element, kind) {
    if (!element) return -1000;

    const hint = getElementHint(element);
    let score = 0;

    if (hint.includes('mode-select-dropdown-item')) score += 30;
    if (hint.includes('upload attachment')) score += 140;
    if (hint.includes('upload')) score += 100;
    if (hint.includes('attachment')) score += 70;
    if (hint.includes('attach')) score += 50;
    if (hint.includes('upload attachment')) score += 40;
    if (kind === 'image' && hint.includes('image')) score += 10;
    if (kind !== 'image' && hint.includes('file')) score += 10;
    if (hint.includes('deep research') || hint.includes('web search') || hint.includes('slides') || hint.includes('travel')) {
      score -= 120;
    }

    return score;
  }

  function collectElements(selectors, visibleOnly) {
    const elements = [];
    const seen = new Set();

    for (const selector of selectors) {
      try {
        const matches = document.querySelectorAll(selector);
        for (const element of matches) {
          if (!element || seen.has(element)) continue;
          if (visibleOnly && !isVisible(element)) continue;
          seen.add(element);
          elements.push(element);
        }
      } catch {
        // Ignore invalid selectors from generic fallbacks.
      }
    }

    return elements;
  }

  function countAttachmentMarkers() {
    const selectors = [
      '.attachment-card-container',
      '.upload-file-list',
      '[upload-file-list]',
      '[class*="attachment-card"]',
      '[class*="attachment"]',
      '[class*="uploaded"]',
      '[class*="upload-file"]',
      '[class*="file-card"]',
      '[class*="image-preview"]'
    ];

    const markerSet = new Set();
    for (const selector of selectors) {
      try {
        document.querySelectorAll(selector).forEach(node => markerSet.add(node));
      } catch {
        // Ignore invalid selectors.
      }
    }

    return markerSet.size;
  }

  function getElementHint(element) {
    if (!element) return '';

    return [
      element.id,
      element.className,
      element.getAttribute?.('name'),
      element.getAttribute?.('title'),
      element.getAttribute?.('aria-label'),
      element.getAttribute?.('placeholder'),
      element.getAttribute?.('data-testid'),
      element.getAttribute?.('accept'),
      element.textContent
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  function getFileExtension(name) {
    const extension = name?.split('.').pop()?.toLowerCase();
    return extension ? `.${extension}` : '';
  }

  function isNearComposer(element) {
    return !!element?.closest?.(
      '#chat-input, #chat-box, .chat-input, .chat-editor, .chat-editor-action, .toolkit-container, .toolkit-popover, .send-button-container, [class*="chat-input"], [class*="editor"], [class*="composer"], [class*="attachment"], [class*="upload"]'
    );
  }

  async function simulateDrop(element, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    const dragEnterEvent = new DragEvent('dragenter', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    const dragOverEvent = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    const dropEvent = new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    const dragEnterAccepted = element.dispatchEvent(dragEnterEvent);
    await sleep(60);
    const dragOverAccepted = element.dispatchEvent(dragOverEvent);
    await sleep(60);
    const dropAccepted = element.dispatchEvent(dropEvent);

    return {
      dragEnterPrevented: dragEnterAccepted === false,
      dragOverPrevented: dragOverAccepted === false,
      dropPrevented: dropAccepted === false
    };
  }

  async function simulateFileInput(input, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    try {
      const filesSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
      if (filesSetter) {
        filesSetter.call(input, dataTransfer.files);
      } else {
        input.files = dataTransfer.files;
      }
    } catch {
      input.files = dataTransfer.files;
    }

    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  function clickElement(element) {
    const target = element?.closest?.('button, [role="button"], label') || element;
    if (!target) return;

    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    target.click?.();
  }

  function focusElement(element) {
    element?.focus?.();
    element?.click?.();
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' &&
           style.visibility !== 'hidden' &&
           style.opacity !== '0' &&
           el.offsetWidth > 0 &&
           el.offsetHeight > 0;
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // === 主执行逻辑 ===
  try {
    const byteString = atob(fileData);
    const byteArray = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      byteArray[i] = byteString.charCodeAt(i);
    }

    const file = new File([byteArray], fileName, { type: fileType });
    const uploadResult = await uploadViaInputOrDrop(file, options.kind || inferAttachmentKind(file));
    if (uploadResult.success) {
      return uploadResult;
    }

    if (options.allowPasteFallback && file.type.startsWith('image/')) {
      const pasteResult = await pasteImageIntoInput(file);
      if (pasteResult.success) {
        return pasteResult;
      }

      const combinedError = [uploadResult.error, pasteResult.error].filter(Boolean).join(' | ');
      return { success: false, error: combinedError || 'Unable to transfer image' };
    }

    return uploadResult;
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function handleSendFileToFrameLegacy(request, sendResponse) {
  const { tabId, targetOrigin, frameName, splitIndex, fileData, fileType, fileName } = request;

  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });

    if (!frames || frames.length === 0) {
      sendResponse({ success: false, error: 'No frames found' });
      return;
    }

    const targetHost = new URL(targetOrigin).hostname;
    let targetFrame = null;

    const matchingFrames = frames.filter(frame => {
      try {
        if (!frame.url || frame.url === 'about:blank') return false;
        const frameHost = new URL(frame.url).hostname;
        return frameHost === targetHost ||
               frameHost.endsWith('.' + targetHost) ||
               targetHost.endsWith('.' + frameHost);
      } catch {
        return false;
      }
    });

    if (matchingFrames.length === 0) {
      sendResponse({ success: false, error: `Frame not found for ${targetOrigin}` });
      return;
    }

    if (matchingFrames.length > 1) {
      for (const frame of matchingFrames) {
        try {
          const nameCheckResults = await chrome.scripting.executeScript({
            target: { tabId: tabId, frameIds: [frame.frameId] },
            func: (expectedName) => window.name === expectedName,
            args: [frameName]
          });
          if (nameCheckResults?.[0]?.result === true) {
            targetFrame = frame;
            break;
          }
        } catch {
          // 忽略执行失败的 frame
        }
      }
    }

    if (!targetFrame) {
      targetFrame = matchingFrames[0];
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId, frameIds: [targetFrame.frameId] },
      func: injectAndUploadFile,
      args: [fileData, fileType, fileName]
    });

    const result = results?.[0]?.result;
    sendResponse({
      success: result?.success || false,
      error: result?.error
    });

  } catch (error) {
    sendResponse({ success: false, error: `发送文件失败: ${error.message}` });
  }
}

async function injectAndUploadFileLegacy(fileData, fileType, fileName) {
  try {
    const byteString = atob(fileData);
    const byteArray = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      byteArray[i] = byteString.charCodeAt(i);
    }
    const file = new File([byteArray], fileName, { type: fileType });

    const fileInput = findFileInput();
    const dropZone = findDropZone();

    if (fileInput) {
      await simulateFileInput(fileInput, file);
      await new Promise(r => setTimeout(r, 150));
      return {
        success: fileInput.files?.length > 0,
        method: 'fileInput',
        error: fileInput.files?.length > 0 ? undefined : '文件未进入上传输入框'
      };
    } else if (dropZone) {
      await simulateDrop(dropZone, file);
      return { success: true, method: 'drop' };
    } else {
      return { success: false, error: '未找到文件上传区域' };
    }

  } catch (error) {
    return { success: false, error: error.message };
  }

  function findDropZone() {
    const selectors = [
      '[data-testid*="drop"]',
      '[class*="drop-zone"]',
      '[class*="upload-zone"]',
      '[class*="file-upload"]',
      '[data-testid*="upload"]',
      '[aria-label*="上传"]',
      '[aria-label*="附件"]'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && isVisible(el)) return el;
    }
    return null;
  }

  function findFileInput() {
    const selectors = [
      'input[type="file"]',
      '[data-testid*="file-input"]',
      '[class*="file-input"]'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el) return el;
    }
    return null;
  }

  async function simulateDrop(element, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    const dragEnterEvent = new DragEvent('dragenter', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    const dragOverEvent = new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    const dropEvent = new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: dataTransfer
    });

    element.dispatchEvent(dragEnterEvent);
    await new Promise(r => setTimeout(r, 50));
    element.dispatchEvent(dragOverEvent);
    await new Promise(r => setTimeout(r, 50));
    element.dispatchEvent(dropEvent);
  }

  async function simulateFileInput(input, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    input.files = dataTransfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' &&
           style.visibility !== 'hidden' &&
           style.opacity !== '0' &&
           el.offsetWidth > 0 &&
           el.offsetHeight > 0;
  }
}

async function handleSendFileToFrameLegacyFinal(request, sendResponse) {
  const { tabId, targetOrigin, frameName, fileData, fileType, fileName } = request;

  try {
    const { frame, error } = await resolveTargetFrame(tabId, targetOrigin, frameName);
    if (!frame) {
      sendResponse({ success: false, error: error || 'No frame available' });
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId, frameIds: [frame.frameId] },
      func: injectAndTransferAttachment,
      args: [fileData, fileType, fileName, { kind: 'file', allowPasteFallback: false }]
    });

    const result = results?.[0]?.result;
    sendResponse({
      success: !!result?.success,
      error: result?.error
    });
  } catch (error) {
    sendResponse({ success: false, error: `Failed to send file: ${error.message}` });
  }
}
