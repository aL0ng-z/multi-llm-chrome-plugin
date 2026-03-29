(function() {
  'use strict';

  const SITE_DETECTORS = {
    'chatglm.cn': {
      name: '智谱清言',
      inputSelector: [
        'textarea[placeholder*="输入"]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[type="submit"]',
        'button[aria-label*="发送"]',
        'button[aria-label*="Send"]',
        'button svg[viewBox]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'chat.deepseek.com': {
      name: 'DeepSeek',
      inputSelector: [
        '#chat-input',
        'textarea[placeholder]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[aria-label*="Send"]',
        'button[type="submit"]',
        'div[role="button"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'www.doubao.com': {
      name: '豆包',
      inputSelector: [
        '.chat-input textarea',
        'textarea[data-testid="chat-input"]',
        'textarea[placeholder*="输入"]',
        'textarea[placeholder*="问"]',
        'div[contenteditable="true"][data-testid*="editor"]',
        'div[contenteditable="true"][aria-label*="输入"]',
        'div[contenteditable="true"]',
        '[data-testid*="editor"]',
        'textarea'
      ],
      sendButtonSelector: [
        '.send-btn',
        'button[type="submit"]',
        'button[aria-label*="发送"]',
        'div[data-testid="send-button"]',
        'button[data-testid="send-button"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'chat.qwen.ai': {
      name: '千问',
      inputSelector: [
        'textarea[placeholder]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[type="submit"]',
        'button[aria-label*="发送"]',
        'button[aria-label*="Send"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'www.kimi.com': {
      name: 'Kimi',
      inputSelector: [
        'div[contenteditable="true"][data-slate-editor]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[type="submit"]',
        'button[aria-label*="发送"]',
        'button[data-testid*="send"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'gemini.google.com': {
      name: 'Gemini',
      inputSelector: [
        'rich-textarea div[contenteditable="true"]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[aria-label*="Send"]',
        'button[aria-label*="发送"]',
        'button[type="submit"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'chatgpt.com': {
      name: 'ChatGPT',
      inputSelector: [
        '#prompt-textarea',
        'div[contenteditable="true"][id="prompt-textarea"]',
        'textarea[placeholder]',
        'div[contenteditable="true"]'
      ],
      sendButtonSelector: [
        'button[data-testid="send-button"]',
        'button[aria-label*="Send message"]',
        'button[type="submit"]'
      ],
      fileInputSelector: 'input[type="file"]'
    },
    'grok.com': {
      name: 'Grok',
      inputSelector: [
        'textarea[placeholder]',
        'div[contenteditable="true"]',
        'textarea'
      ],
      sendButtonSelector: [
        'button[type="submit"]',
        'button[aria-label*="Send"]'
      ],
      fileInputSelector: 'input[type="file"]'
    }
  };

  let currentSite = null;
  let listenerReady = false;

  function init() {
    detectSite();
    if (!listenerReady) {
      setupMessageListener();
      listenerReady = true;
    }
    if (currentSite) {
      console.log(`[Multi AI] 已检测到 ${currentSite.name}`);
    }
  }

  function detectSite() {
    const hostname = window.location.hostname;
    currentSite = SITE_DETECTORS[hostname];
  }

  function setupMessageListener() {
    chrome.runtime.onMessage?.addListener((request, sender, sendResponse) => {
      switch (request.action) {
        case 'sendMessage':
          handleSendMessage(request.message, sendResponse);
          break;
        case 'uploadFile':
          handleFileUpload(request.files, sendResponse);
          break;
        case 'pasteImage':
          handlePasteImage(request.imageData, request.imageType, sendResponse);
          break;
        case 'dropFile':
          handleDropFile(request.fileData, request.fileType, request.fileName, sendResponse);
          break;
        case 'ping':
          sendResponse({ status: 'ok', site: currentSite?.name || window.location.hostname });
          break;
      }

      return true;
    });
  }

  async function handleSendMessage(message, sendResponse) {
    const maxRetries = 3;
    let lastError = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          await delay(500);
        }

        const inputElement = findInputElement();
        if (!inputElement) {
          throw new Error('未找到输入框');
        }

        setInputValue(inputElement, message);

        await delay(200);

        const sendButton = findSendButton();
        if (sendButton && !sendButton.disabled) {
          clickElement(sendButton);
          await delay(100);
          sendResponse({ success: true });
          return;
        } else {
          triggerKeyboardEvent(inputElement, 'Enter');
          await delay(100);
          sendResponse({ success: true });
          return;
        }

      } catch (error) {
        lastError = error;
        console.warn(`[Multi AI] 发送消息尝试 ${attempt + 1} 失败:`, error.message);
      }
    }

    console.error('[Multi AI] 发送消息失败:', lastError);
    sendResponse({ success: false, error: lastError?.message || '发送失败' });
  }

  async function handleFileUpload(files, sendResponse) {
    try {
      const fileInput = findFileInput();
      if (!fileInput) {
        throw new Error('未找到文件上传输入框');
      }

      const dataTransfer = new DataTransfer();
      files.forEach(fileInfo => {
        const file = new File([''], fileInfo.name, {
          type: fileInfo.type,
          lastModified: Date.now()
        });
        dataTransfer.items.add(file);
      });

      fileInput.files = dataTransfer.files;
      triggerEvent(fileInput, 'change');

      sendResponse({ success: true });

    } catch (error) {
      console.error('[Multi AI] 文件上传失败:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  async function handlePasteImage(imageData, imageType, sendResponse) {
    try {
      const uint8Array = new Uint8Array(imageData);
      const blob = new Blob([uint8Array], { type: imageType });

      const clipboardItem = new ClipboardItem({
        [imageType]: blob
      });

      await navigator.clipboard.write([clipboardItem]);

      const inputEl = findInputElement();
      if (!inputEl) {
        sendResponse({ success: false, error: '未找到输入框' });
        return;
      }

      inputEl.focus();
      inputEl.click();
      await delay(100);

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

      sendResponse({ success: true, method: pasted ? 'execCommand' : 'keydown' });
    } catch (error) {
      console.error('[Multi AI] 图片粘贴失败:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  async function handleDropFile(fileData, fileType, fileName, sendResponse) {
    try {
      const byteString = atob(fileData);
      const byteArray = new Uint8Array(byteString.length);
      for (let i = 0; i < byteString.length; i++) {
        byteArray[i] = byteString.charCodeAt(i);
      }

      const file = new File([byteArray], fileName, { type: fileType });

      const dropZone = findDropZone();
      const fileInput = findFileInput();

      if (dropZone) {
        await simulateFileDrop(dropZone, [file]);
        sendResponse({ success: true, method: 'drop' });
      } else if (fileInput) {
        await simulateFileInput(fileInput, [file]);
        sendResponse({ success: true, method: 'fileInput' });
      } else {
        sendResponse({ success: false, error: '未找到文件上传区域' });
      }
    } catch (error) {
      console.error('[Multi AI] 文件上传失败:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  function findInputElement() {
    if (currentSite?.inputSelector) {
      const selectors = Array.isArray(currentSite.inputSelector)
        ? currentSite.inputSelector
        : currentSite.inputSelector.split(', ');
      for (const selector of selectors) {
        try {
          const element = document.querySelector(selector);
          if (element && isElementVisible(element)) return element;
        } catch (e) {
          // 选择器无效，忽略
        }
      }
    }

    const genericSelectors = [
      'textarea[placeholder*="输入"]',
      'textarea[placeholder*="消息"]',
      'textarea[placeholder*="ask"]',
      'textarea[placeholder*="Ask"]',
      'textarea[placeholder*="Message"]',
      'div[contenteditable="true"]',
      'textarea'
    ];

    for (const selector of genericSelectors) {
      try {
        const element = document.querySelector(selector);
        if (element && isElementVisible(element)) return element;
      } catch (e) {
        // 忽略
      }
    }

    return null;
  }

  function isElementVisible(element) {
    if (!element) return false;
    const style = window.getComputedStyle(element);
    return style.display !== 'none' &&
           style.visibility !== 'hidden' &&
           style.opacity !== '0' &&
           element.offsetParent !== null;
  }

  function findSendButton() {
    if (currentSite?.sendButtonSelector) {
      const selectors = Array.isArray(currentSite.sendButtonSelector)
        ? currentSite.sendButtonSelector
        : currentSite.sendButtonSelector.split(', ');
      for (const selector of selectors) {
        try {
          const element = document.querySelector(selector);
          if (element && isElementVisible(element)) return element;
        } catch (e) {
          // 选择器无效，忽略
        }
      }
    }

    const genericSelectors = [
      'button[type="submit"]',
      'button[aria-label*="发送"]',
      'button[aria-label*="Send"]',
      'button[data-testid*="send"]'
    ];

    for (const selector of genericSelectors) {
      try {
        const element = document.querySelector(selector);
        if (element && isElementVisible(element)) return element;
      } catch (e) {
        // 某些选择器可能无效，忽略
      }
    }

    return null;
  }

  function findFileInput() {
    if (currentSite?.fileInputSelector) {
      const selector = currentSite.fileInputSelector;
      const el = document.querySelector(selector);
      if (el) return el;
    }
    return document.querySelector('input[type="file"]');
  }

  function findDropZone() {
    const selectors = [
      '[data-testid*="drop"]',
      '[class*="drop-zone"]',
      '[class*="upload-zone"]',
      '[class*="file-upload"]',
      '[class*="chat-input"]',
      'textarea',
      'div[contenteditable="true"]'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && isElementVisible(el)) return el;
    }
    return null;
  }

  function setInputValue(element, value) {
    element.focus();

    if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
      element.value = value;
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
        'value'
      )?.set;

      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(element, value);
      }
    } else if (element.contentEditable === 'true') {
      element.innerHTML = '';
      element.textContent = value;
      try {
        element.innerText = value;
      } catch (e) {
        // 忽略
      }
    }

    triggerInputEvents(element);
  }

  function triggerInputEvents(element) {
    const events = ['input', 'change', 'keyup', 'keydown'];
    events.forEach(eventType => {
      triggerEvent(element, eventType);
    });

    const inputEvent = new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
    });
    element.dispatchEvent(inputEvent);
  }

  function triggerEvent(element, eventType) {
    const event = new Event(eventType, { bubbles: true, cancelable: true });
    element.dispatchEvent(event);
  }

  function triggerKeyboardEvent(element, key) {
    const keydownEvent = new KeyboardEvent('keydown', {
      key: key,
      code: key === 'Enter' ? 'Enter' : key,
      keyCode: key === 'Enter' ? 13 : 0,
      which: key === 'Enter' ? 13 : 0,
      bubbles: true,
      cancelable: true
    });
    element.dispatchEvent(keydownEvent);

    const keyupEvent = new KeyboardEvent('keyup', {
      key: key,
      code: key === 'Enter' ? 'Enter' : key,
      keyCode: key === 'Enter' ? 13 : 0,
      which: key === 'Enter' ? 13 : 0,
      bubbles: true,
      cancelable: true
    });
    element.dispatchEvent(keyupEvent);
  }

  function clickElement(element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });

    setTimeout(() => {
      const rect = element.getBoundingClientRect();
      const mousedownEvent = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2
      });
      const mouseupEvent = new MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2
      });
      const clickEvent = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2
      });

      element.dispatchEvent(mousedownEvent);
      element.dispatchEvent(mouseupEvent);
      element.dispatchEvent(clickEvent);
      element.click();
    }, 100);
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function simulateFileDrop(element, files) {
    const dataTransfer = new DataTransfer();
    files.forEach(file => dataTransfer.items.add(file));

    const events = ['dragenter', 'dragover', 'drop'];
    for (const eventType of events) {
      const event = new DragEvent(eventType, {
        bubbles: true,
        cancelable: true,
        dataTransfer: dataTransfer
      });
      element.dispatchEvent(event);
      await delay(50);
    }
  }

  async function simulateFileInput(input, files) {
    const dataTransfer = new DataTransfer();
    files.forEach(file => dataTransfer.items.add(file));

    input.files = dataTransfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setupGenericAdapter() {
    const chatSelectors = [
      '.chat-input', '.message-input', '.prompt-input',
      '[data-testid*="input"]', '[data-testid*="chat"]'
    ];

    for (const selector of chatSelectors) {
      const chatInput = document.querySelector(selector);
      if (chatInput) {
        console.log('[Multi AI] 检测到通用聊天输入界面');
        return true;
      }
    }

    return false;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  let lastUrl = location.href;
  new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
      lastUrl = url;
      setTimeout(init, 1000);
    }
  }).observe(document, { subtree: true, childList: true });

})();
