/**
 * Multi AI Split Screen - Popup Controller
 * 纯 iframe 嵌入方案 (配合 declarativeNetRequest 移除安全头)
 */

// ===== 模型目录 (按推荐顺序排列，前4个为默认显示) =====
const MODEL_CATALOG = [
  { id: 'doubao',   name: '豆包',     url: 'https://www.doubao.com/chat/',      color: '#1a73e8' },
  { id: 'chatglm',  name: 'ChatGLM',  url: 'https://chatglm.cn/',               color: '#8b5cf6' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/',        color: '#10b981' },
  { id: 'gemini',   name: 'Gemini',   url: 'https://gemini.google.com/app',     color: '#4285f4' },
  { id: 'qwen',     name: '通义千问',  url: 'https://chat.qwen.ai/',            color: '#f59e0b' },
  { id: 'chatgpt',  name: 'ChatGPT',  url: 'https://chatgpt.com/',              color: '#10a37f' },
  { id: 'grok',     name: 'Grok',     url: 'https://grok.com/',                 color: '#1da1f2' },
  { id: 'claude',   name: 'Claude',   url: 'https://claude.ai/new',             color: '#d97706' },
  { id: 'kimi',     name: 'Kimi',     url: 'https://www.kimi.com/',             color: '#6366f1' }
];

// ===== 默认分屏配置 =====
const DEFAULT_LAYOUT = 4;
const DEFAULT_MODELS = ['doubao', 'chatglm', 'kimi', 'qwen'];
const ATTACHMENT_SPLIT_START_DELAY_MS = 50;
const IMAGE_UPLOAD_COOLDOWN_MS = 80;
const NETWORK_HINT_RELS = ['dns-prefetch', 'preconnect'];
const MODEL_ATTACHMENT_STARTUP_DELAYS = {
  kimi: 300
};

// ===== 全局状态 =====
let splitConfig = [];
let currentLayout = DEFAULT_LAYOUT;
let settings = {
  autoSendDelay: 300,
  defaultLayout: DEFAULT_LAYOUT,
  defaultModels: [...DEFAULT_MODELS]
};
let splitStates = {};
let selectedFiles = [];
let splitUploadStates = {};
let splitUploadErrors = {};
let splitUploadResetTimers = {};

// ===== DOM 元素缓存 =====
let domCache = {};

function $(id) {
  if (!domCache[id]) {
    domCache[id] = document.getElementById(id);
  }
  return domCache[id];
}

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', init);

async function init() {
  // 预缓存常用 DOM 元素
  domCache = {
    splitContainer: document.getElementById('splitContainer'),
    layoutSelect: document.getElementById('layoutSelect'),
    globalInput: document.getElementById('globalInput'),
    sendAllBtn: document.getElementById('sendAllBtn'),
    refreshAllBtn: document.getElementById('refreshAllBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    statusText: document.getElementById('statusText'),
    splitConfigModal: document.getElementById('splitConfigModal'),
    settingsModal: document.getElementById('settingsModal'),
    splitModelSelect: document.getElementById('splitModelSelect'),
    splitIndex: document.getElementById('splitIndex'),
    autoSendDelay: document.getElementById('autoSendDelay'),
    fileInput: document.getElementById('fileInput'),
    attachBtn: document.getElementById('attachBtn'),
    fileList: document.getElementById('fileList')
  };

  await loadConfig();
  renderSplits();
  bindEvents();
  setStatus('就绪 - 点击分屏标题可更换模型');
}

// ===== 配置管理 =====
async function loadConfig() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(['splitConfig', 'currentLayout', 'settings'], (result) => {
      // 加载设置
      settings = {
        autoSendDelay: 300,
        defaultLayout: DEFAULT_LAYOUT,
        defaultModels: [...DEFAULT_MODELS],
        ...result.settings
      };

      // 使用用户设置的默认布局和模型
      const defaultModelConfigs = settings.defaultModels.map(id => ({ modelId: id }));
      splitConfig = result.splitConfig || defaultModelConfigs;
      currentLayout = result.currentLayout || settings.defaultLayout;

      // 更新布局选择器
      if (domCache.layoutSelect) {
        domCache.layoutSelect.value = currentLayout.toString();
      }

      resolve();
    });
  });
}

async function saveConfig() {
  return new Promise((resolve) => {
    chrome.storage.sync.set({ splitConfig, currentLayout, settings }, resolve);
  });
}

// ===== 分屏渲染 =====
function renderSplits() {
  const container = domCache.splitContainer;
  if (!container) return;

  // 使用 DocumentFragment 批量添加，减少重排
  const fragment = document.createDocumentFragment();

  // 初始化状态
  splitStates = {};
  Object.values(splitUploadResetTimers).forEach(timerId => clearTimeout(timerId));
  splitUploadStates = {};
  splitUploadErrors = {};
  splitUploadResetTimers = {};

  // 创建分屏
  for (let i = 0; i < currentLayout; i++) {
    const config = splitConfig[i] || { modelId: MODEL_CATALOG[i % MODEL_CATALOG.length].id };
    const model = MODEL_CATALOG.find(m => m.id === config.modelId) || MODEL_CATALOG[0];

    splitStates[i] = 'loading';
    splitUploadStates[i] = 'idle';
    fragment.appendChild(createSplitUnit(i, model));
  }

  // 一次性更新 DOM
  container.innerHTML = '';
  container.className = `split-container layout-${currentLayout}`;
  container.appendChild(fragment);
  refreshNetworkHints();
}

function createSplitUnit(index, model) {
  const unit = document.createElement('div');
  unit.className = 'split-unit loading';
  unit.id = `split-${index}`;
  unit.dataset.index = index;
  unit.dataset.modelId = model.id;

  unit.innerHTML = `
    <div class="split-header">
      <div class="split-title" data-action="config">
        <span class="status-dot loading"></span>
        <span class="model-name">${model.name}</span>
        <span style="font-size: 10px; color: #666;">▼</span>
      </div>
      <div class="split-header-meta">
        <div class="upload-status idle" data-role="upload-status" title="暂无上传任务">
          <span class="upload-status-indicator" aria-hidden="true"></span>
          <span class="upload-status-text">待上传</span>
        </div>
        <div class="split-actions">
          <button class="split-action-btn" data-action="refresh" title="刷新">🔄</button>
          <button class="split-action-btn" data-action="open" title="新窗口打开">↗️</button>
        </div>
      </div>
    </div>
    <div class="split-content">
      <div class="split-placeholder">
        <div class="loading-spinner"></div>
        <div class="message">正在加载 ${model.name}...</div>
        <div class="sub-message">如长时间无响应，点击刷新按钮重试</div>
      </div>
      <iframe src="${model.url}" name="multi-ai-split-${index}" sandbox="allow-same-origin allow-scripts allow-popups allow-forms allow-modals allow-downloads"></iframe>
    </div>
  `;

  // iframe 加载事件 - 使用 once 优化
  const iframe = unit.querySelector('iframe');
  const placeholder = unit.querySelector('.split-placeholder');

  const handleLoad = () => {
    updateSplitState(unit, 'ready');
    placeholder.classList.add('hidden');
  };

  const handleError = () => {
    updateSplitState(unit, 'error');
    placeholder.innerHTML = `
      <div class="error-icon">⚠️</div>
      <div class="message">${model.name} 加载失败</div>
      <div class="sub-message">该网站可能不支持嵌入显示</div>
      <button class="retry-btn" data-action="refresh">重试</button>
    `;
  };

  iframe.addEventListener('load', handleLoad);
  iframe.addEventListener('error', handleError);

  return unit;
}

function updateSplitState(unit, state) {
  const index = unit.dataset.index;
  splitStates[index] = state;

  unit.classList.remove('loading', 'error', 'ready');
  unit.classList.add(state);

  const statusDot = unit.querySelector('.status-dot');
  if (statusDot) {
    statusDot.classList.remove('loading', 'error', 'ready');
    statusDot.classList.add(state);
  }
}

function updateSplitUploadState(index, state, error = '') {
  splitUploadStates[index] = state;

  if (error) {
    splitUploadErrors[index] = error;
  } else {
    delete splitUploadErrors[index];
  }

  if (splitUploadResetTimers[index]) {
    clearTimeout(splitUploadResetTimers[index]);
    delete splitUploadResetTimers[index];
  }

  const unit = document.getElementById(`split-${index}`);
  if (!unit) return;

  const statusEl = unit.querySelector('[data-role="upload-status"]');
  if (!statusEl) return;

  const textEl = statusEl.querySelector('.upload-status-text');
  const labelMap = {
    idle: '待上传',
    uploading: '上传中',
    success: '已完成',
    error: '失败'
  };
  const label = labelMap[state] || labelMap.idle;

  statusEl.className = `upload-status ${state}`;
  statusEl.title = error || (state === 'idle' ? '暂无上传任务' : label);

  if (textEl) {
    textEl.textContent = label;
  }

  if (state === 'success' || state === 'error') {
    splitUploadResetTimers[index] = setTimeout(() => {
      if (splitUploadStates[index] === state) {
        updateSplitUploadState(index, 'idle');
      }
    }, 3000);
  }
}

function updateSingleSplit(index) {
  const config = splitConfig[index];
  if (!config) return;

  const model = MODEL_CATALOG.find(m => m.id === config.modelId) || MODEL_CATALOG[0];
  const unit = document.getElementById(`split-${index}`);
  if (!unit) return;

  // 更新数据属性
  unit.dataset.modelId = model.id;

  // 更新标题
  const modelName = unit.querySelector('.model-name');
  if (modelName) modelName.textContent = model.name;

  // 更新状态
  updateSplitState(unit, 'loading');
  updateSplitUploadState(index, 'idle');

  // 更新 placeholder
  const placeholder = unit.querySelector('.split-placeholder');
  if (placeholder) {
    placeholder.classList.remove('hidden');
    placeholder.innerHTML = `
      <div class="loading-spinner"></div>
      <div class="message">正在加载 ${model.name}...</div>
      <div class="sub-message">如长时间无响应，点击刷新按钮重试</div>
    `;
  }

  // 更新 iframe
  const iframe = unit.querySelector('iframe');
  if (iframe) {
    iframe.src = model.url;
  }

  refreshNetworkHints();

  setStatus(`正在加载 ${model.name}...`);
}

// ===== 事件绑定 =====
function bindEvents() {
  const { layoutSelect, sendAllBtn, refreshAllBtn, settingsBtn,
          globalInput, splitContainer, splitConfigModal, settingsModal } = domCache;

  // 布局切换
  layoutSelect?.addEventListener('change', handleLayoutChange);

  // 发送全部
  sendAllBtn?.addEventListener('click', sendToAllSplits);

  // 刷新全部
  refreshAllBtn?.addEventListener('click', refreshAllSplits);

  // 设置按钮
  settingsBtn?.addEventListener('click', () => {
    openSettingsModal();
  });

  // 关闭设置弹窗
  $('closeSettings')?.addEventListener('click', () => {
    settingsModal.classList.add('hidden');
  });

  // 保存设置
  $('saveSettings')?.addEventListener('click', () => {
    saveSettingsFromModal();
  });

  // 应用默认布局到当前会话
  $('applyDefaultLayout')?.addEventListener('click', () => {
    applyDefaultLayoutToCurrent();
  });

  // 默认布局改变时更新模型选择器数量
  $('defaultLayoutSelect')?.addEventListener('change', (e) => {
    updateDefaultModelSelectors(parseInt(e.target.value));
  });

  // 分屏配置弹窗
  $('closeSplitConfig')?.addEventListener('click', () => {
    splitConfigModal.classList.add('hidden');
  });

  $('saveSplitConfig')?.addEventListener('click', handleSaveSplitConfig);

  // 文件附件按钮
  const fileInput = $('fileInput');
  const attachBtn = $('attachBtn');

  attachBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  fileInput?.addEventListener('change', (e) => {
    handleFileSelect(e.target.files);
    fileInput.value = '';
  });

  // 全局输入框快捷键 - Shift+Enter 换行，Ctrl+Enter 发送，单行时 Enter 也发送
  globalInput?.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      sendToAllSplits();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      // 只有在单行输入时（没有换行符）才直接发送
      const hasMultipleLines = globalInput.value.includes('\n');
      if (!hasMultipleLines) {
        e.preventDefault();
        sendToAllSplits();
      }
      // 多行时 Enter 正常换行，不阻止默认行为
    }
  });

  // 自动调整输入框高度
  globalInput?.addEventListener('input', (e) => {
    autoResizeTextarea(e.target);
  });

  globalInput?.addEventListener('paste', handlePaste);

  // 分屏容器事件代理
  splitContainer?.addEventListener('click', handleSplitAction);

  // 点击弹窗外部关闭
  splitConfigModal?.addEventListener('click', (e) => {
    if (e.target === splitConfigModal) {
      splitConfigModal.classList.add('hidden');
    }
  });

  settingsModal?.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      settingsModal.classList.add('hidden');
    }
  });
}

// ===== 事件处理 =====
function handleLayoutChange(e) {
  const newLayout = parseInt(e.target.value);
  if (newLayout === currentLayout) return;

  currentLayout = newLayout;
  saveConfig();
  renderSplits();
  setStatus(`已切换到 ${currentLayout} 分屏布局`);
}

function handleSplitAction(e) {
  const action = e.target.dataset.action || e.target.closest('[data-action]')?.dataset.action;
  const unit = e.target.closest('.split-unit');

  if (!action || !unit) return;

  const index = parseInt(unit.dataset.index);
  const modelId = unit.dataset.modelId;
  const model = MODEL_CATALOG.find(m => m.id === modelId);

  switch (action) {
    case 'config':
      openSplitConfigModal(index);
      break;
    case 'refresh':
      refreshSplit(index, true);
      break;
    case 'open':
      if (model) {
        chrome.tabs.create({ url: model.url });
      }
      break;
  }
}

function openSplitConfigModal(index) {
  const { splitConfigModal, splitModelSelect, splitIndex } = domCache;

  splitConfigModal.dataset.index = index;
  splitIndex.textContent = `#${index + 1}`;

  const currentModelId = splitConfig[index]?.modelId || MODEL_CATALOG[0].id;
  splitModelSelect.innerHTML = MODEL_CATALOG.map(m =>
    `<option value="${m.id}" ${m.id === currentModelId ? 'selected' : ''}>${m.name}</option>`
  ).join('');

  splitConfigModal.classList.remove('hidden');
}

function handleSaveSplitConfig() {
  const { splitConfigModal, splitModelSelect } = domCache;
  const index = parseInt(splitConfigModal.dataset.index);
  const modelId = splitModelSelect.value;

  if (splitConfig[index]?.modelId === modelId) {
    splitConfigModal.classList.add('hidden');
    return;
  }

  if (!splitConfig[index]) {
    splitConfig[index] = {};
  }
  splitConfig[index].modelId = modelId;

  saveConfig();
  updateSingleSplit(index);

  splitConfigModal.classList.add('hidden');
}

function refreshSplit(index, forceReload = false) {
  const unit = document.getElementById(`split-${index}`);
  if (!unit) return;
  const iframe = unit.querySelector('iframe');
  const model = MODEL_CATALOG.find(m => m.id === unit.dataset.modelId);
  if (iframe && model) {
    updateSplitState(unit, 'loading');
    updateSplitUploadState(index, 'idle');
    const placeholder = unit.querySelector('.split-placeholder');
    if (placeholder) {
      placeholder.classList.remove('hidden');
      placeholder.innerHTML = `
        <div class="loading-spinner"></div>
        <div class="message">正在加载 ${model.name}...</div>
        <div class="sub-message">如长时间无响应，点击刷新按钮重试</div>
      `;
    }
    if (forceReload) {
      iframe.src = iframe.src;
    } else {
      iframe.src = model.url;
    }
    setStatus(`正在刷新 ${model.name}...`);
  }
}

function refreshAllSplits() {
  for (let i = 0; i < currentLayout; i++) {
    refreshSplit(i, true);
  }
  setStatus('正在刷新所有分屏...');
}

// ===== 文件处理 =====
const SUPPORTED_FILE_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'txt', 'md']);
const SUPPORTED_FILE_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown'
]);

function addFilesToSelection(files, source = 'picker') {
  const stats = {
    added: 0,
    duplicates: 0,
    unsupported: 0
  };

  for (const originalFile of Array.from(files || [])) {
    if (!originalFile) continue;

    const file = normalizeSelectedFile(originalFile, source);
    if (!isSupportedFile(file)) {
      stats.unsupported += 1;
      continue;
    }

    const exists = selectedFiles.some(existing =>
      existing.name === file.name &&
      existing.size === file.size &&
      existing.type === file.type
    );

    if (exists) {
      stats.duplicates += 1;
      continue;
    }

    selectedFiles.push(file);
    stats.added += 1;
  }

  if (stats.added > 0) {
    renderFileList();
  }

  return stats;
}

function isSupportedFile(file) {
  if (!file) return false;

  const mimeType = file.type || '';
  if (mimeType.startsWith('image/') || mimeType.startsWith('text/')) {
    return true;
  }

  if (SUPPORTED_FILE_MIME_TYPES.has(mimeType)) {
    return true;
  }

  const extension = file.name.split('.').pop()?.toLowerCase();
  return extension ? SUPPORTED_FILE_EXTENSIONS.has(extension) : false;
}

function normalizeSelectedFile(file, source = 'picker') {
  if (file.name && file.name.trim()) {
    return file;
  }

  const extension = getFileExtensionByType(file.type);
  const timestamp = Date.now();
  const generatedName = `${source}-${timestamp}${extension ? `.${extension}` : ''}`;

  return new File([file], generatedName, {
    type: file.type || 'application/octet-stream',
    lastModified: file.lastModified || timestamp
  });
}

function getFileExtensionByType(mimeType) {
  const extensionMap = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'text/plain': 'txt',
    'text/markdown': 'md'
  };

  if (!mimeType) return '';
  if (extensionMap[mimeType]) return extensionMap[mimeType];

  const [type, subtype] = mimeType.split('/');
  if (type === 'image' && subtype) return subtype.replace('jpeg', 'jpg');
  return subtype || '';
}

function collectClipboardFiles(clipboardData) {
  const itemFiles = Array.from(clipboardData?.items || [])
    .filter(item => item.kind === 'file')
    .map(item => item.getAsFile())
    .filter(Boolean);

  if (itemFiles.length > 0) {
    return itemFiles;
  }

  return Array.from(clipboardData?.files || []);
}

function handleFileSelect(files) {
  if (!files || files.length === 0) return;

  const stats = addFilesToSelection(files, 'picker');
  if (stats.unsupported > 0 && stats.added === 0) {
    setStatus('所选文件类型不受支持');
  } else if (stats.added > 0) {
    setStatus(`已添加 ${stats.added} 个附件`);
  }
}

function handlePaste(event) {
  const clipboardData = event.clipboardData || event.originalEvent?.clipboardData;
  if (!clipboardData) return;

  const files = collectClipboardFiles(clipboardData);
  if (files.length === 0) {
    return;
  }

  event.preventDefault();

  const stats = addFilesToSelection(files, 'clipboard');

  if (stats.added > 0) {
    const skippedText = stats.duplicates > 0 ? `，跳过 ${stats.duplicates} 个重复文件` : '';
    const unsupportedText = stats.unsupported > 0 ? `，忽略 ${stats.unsupported} 个不支持的文件` : '';
    setStatus(`已从剪贴板添加 ${stats.added} 个附件${skippedText}${unsupportedText}`);
    return;
  }

  if (stats.duplicates > 0) {
    setStatus('剪贴板中的附件已在列表中');
    return;
  }

  setStatus('剪贴板中的文件类型不受支持');
}

function renderFileList() {
  const fileListEl = domCache.fileList;
  if (!fileListEl) return;

  fileListEl.innerHTML = selectedFiles.map((file, index) => {
    const icon = getFileIcon(file.type);
    return `
      <div class="file-item" data-index="${index}">
        <span class="file-icon">${icon}</span>
        <span class="file-name">${escapeHtml(file.name)}</span>
        <span class="file-remove" data-action="remove-file" data-index="${index}">×</span>
      </div>
    `;
  }).join('');

  fileListEl.querySelectorAll('.file-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const index = parseInt(e.target.dataset.index);
      selectedFiles.splice(index, 1);
      renderFileList();
    });
  });
}

function getFileIcon(mimeType) {
  if (mimeType?.startsWith('image/')) return '🖼️';
  if (mimeType?.includes('pdf')) return '📄';
  if (mimeType?.includes('word') || mimeType?.includes('doc')) return '📝';
  if (mimeType?.includes('text') || mimeType?.includes('markdown')) return '📃';
  return '📎';
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function getActiveModelOrigins() {
  const origins = new Set();

  for (let i = 0; i < currentLayout; i++) {
    const config = splitConfig[i] || { modelId: MODEL_CATALOG[i % MODEL_CATALOG.length].id };
    const model = MODEL_CATALOG.find(item => item.id === config.modelId) || MODEL_CATALOG[0];

    try {
      origins.add(new URL(model.url).origin);
    } catch {
      // Ignore invalid model URLs.
    }
  }

  return origins;
}

function refreshNetworkHints() {
  const head = document.head;
  if (!head) return;

  const activeOrigins = getActiveModelOrigins();
  const existingHints = Array.from(head.querySelectorAll('link[data-multi-ai-network-hint="true"]'));

  for (const hint of existingHints) {
    const origin = hint.dataset.origin;
    if (!origin || !activeOrigins.has(origin) || !NETWORK_HINT_RELS.includes(hint.rel)) {
      hint.remove();
    }
  }

  const activeHintKeys = new Set(
    Array.from(head.querySelectorAll('link[data-multi-ai-network-hint="true"]'))
      .map(link => `${link.rel}|${link.dataset.origin || ''}`)
  );

  for (const origin of activeOrigins) {
    for (const rel of NETWORK_HINT_RELS) {
      const key = `${rel}|${origin}`;
      if (activeHintKeys.has(key)) continue;

      const link = document.createElement('link');
      link.rel = rel;
      link.href = origin;
      link.dataset.multiAiNetworkHint = 'true';
      link.dataset.origin = origin;
      if (rel === 'preconnect') {
        link.crossOrigin = 'anonymous';
      }
      head.appendChild(link);
    }
  }
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      const base64 = typeof dataUrl === 'string' ? dataUrl.split(',')[1] : '';

      if (!base64) {
        reject(new Error(`Failed to encode ${file.name}`));
        return;
      }

      resolve(base64);
    };

    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function prepareAttachmentPayloads(files) {
  return Promise.all(
    files.map(async (file) => ({
      name: file.name,
      type: file.type,
      kind: file.type.startsWith('image/') ? 'image' : 'file',
      base64: await readFileAsBase64(file)
    }))
  );
}

async function sendFilesToAllSplitsInternal() {
  if (selectedFiles.length === 0) {
    return {
      success: true,
      results: [],
      totalSplits: 0,
      successSplits: 0,
      failureSplits: 0
    };
  }

  const currentTabId = await getCurrentTabId();
  if (!currentTabId) {
    const error = '无法获取当前标签页ID';
    setStatus(error);
    return {
      success: false,
      error,
      results: [],
      totalSplits: 0,
      successSplits: 0,
      failureSplits: 0
    };
  }

  const filesToSend = [...selectedFiles];
  const totalFiles = filesToSend.length;
  let attachmentPayloads = [];

  try {
    setStatus(`Preparing ${totalFiles} attachments...`);
    attachmentPayloads = await prepareAttachmentPayloads(filesToSend);
  } catch (error) {
    const message = error?.message || 'Failed to prepare attachments';
    setStatus(message);
    return {
      success: false,
      error: message,
      results: [],
      totalSplits: 0,
      successSplits: 0,
      failureSplits: 0,
      totalFiles
    };
  }

  const imageFiles = attachmentPayloads.filter(file => file.kind === 'image');
  const otherFiles = attachmentPayloads.filter(file => file.kind !== 'image');

  selectedFiles = [];
  renderFileList();

  setStatus(`正在向 ${currentLayout} 个分屏上传 ${totalFiles} 个文件...`);

  let imageUploadQueue = Promise.resolve();
  const splitTasks = [];

  for (let i = 0; i < currentLayout; i++) {
    const unit = $(`split-${i}`);
    if (!unit) continue;

    const modelId = unit.dataset.modelId;
    const model = MODEL_CATALOG.find(m => m.id === modelId);
    if (!model) continue;

    const iframe = unit.querySelector('iframe');
    const actualUrl = iframe?.src || model.url;
    const targetOrigin = new URL(actualUrl).origin;
    const frameName = `multi-ai-split-${i}`;

    splitTasks.push((async () => {
      const splitStartDelay =
        i * ATTACHMENT_SPLIT_START_DELAY_MS +
        (MODEL_ATTACHMENT_STARTUP_DELAYS[modelId] || 0);
      await sleep(splitStartDelay);
      updateSplitUploadState(i, 'uploading', `${model.name} 正在上传文件`);
      setStatus(`正在向 ${model.name} 上传 ${totalFiles} 个文件...`);

      const fileResults = [];

      for (const file of imageFiles) {
        const imageTask = imageUploadQueue.then(() =>
          sendImageToFrame(currentTabId, targetOrigin, frameName, i, file)
        );
        imageUploadQueue = imageTask.then(
          () => sleep(IMAGE_UPLOAD_COOLDOWN_MS),
          () => sleep(IMAGE_UPLOAD_COOLDOWN_MS)
        );

        const result = await imageTask;
        fileResults.push({
          name: file.name,
          kind: 'image',
          success: !!result?.success,
          error: result?.error
        });
      }

      for (const file of otherFiles) {
        const result = await sendFileToFrame(currentTabId, targetOrigin, frameName, i, file);
        fileResults.push({
          name: file.name,
          kind: 'file',
          success: !!result?.success,
          error: result?.error
        });
      }

      const failedFiles = fileResults.filter(result => !result.success);
      const success = failedFiles.length === 0;

      if (success) {
        updateSplitUploadState(i, 'success');
        setStatus(`${model.name} 上传完成`);
      } else {
        const errorText = failedFiles
          .slice(0, 2)
          .map(result => `${result.name}: ${result.error || '上传失败'}`)
          .join('；');
        updateSplitUploadState(i, 'error', errorText);
        setStatus(`${model.name} 上传失败: ${errorText}`);
      }

      return {
        splitIndex: i,
        modelName: model.name,
        success,
        files: fileResults
      };
    })());
  }

  const results = await Promise.all(splitTasks);
  const successSplits = results.filter(result => result.success).length;
  const failureSplits = results.length - successSplits;

  if (failureSplits === 0) {
    setStatus(`✅ 文件上传完成：${successSplits}/${results.length} 个分屏成功`);
  } else if (successSplits === 0) {
    setStatus('❌ 文件上传失败，请查看各分屏状态提示');
  } else {
    setStatus(`⚠️ 文件部分上传成功：${successSplits}/${results.length} 个分屏成功`);
  }

  return {
    success: failureSplits === 0,
    results,
    totalSplits: results.length,
    successSplits,
    failureSplits,
    totalFiles
  };
}

async function sendImageToFrameLegacy(tabId, targetOrigin, frameName, splitIndex, file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      const base64 = typeof dataUrl === 'string' ? dataUrl.split(',')[1] : '';

      if (!base64) {
        resolve({ success: false, error: '图片编码失败' });
        return;
      }

      chrome.runtime.sendMessage({
        action: 'sendImageToFrame',
        tabId: tabId,
        targetOrigin: targetOrigin,
        frameName: frameName,
        splitIndex: splitIndex,
        imageData: base64,
        imageType: file.type,
        imageName: file.name
      }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve({
          success: response?.success || false,
          error: response?.error
        });
      });
    };
    reader.onerror = () => resolve({ success: false, error: '读取文件失败' });
    reader.readAsDataURL(file);
  });
}

async function sendFileToFrameLegacy(tabId, targetOrigin, frameName, splitIndex, file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      const base64 = typeof dataUrl === 'string' ? dataUrl.split(',')[1] : '';

      if (!base64) {
        resolve({ success: false, error: '文件编码失败' });
        return;
      }

      chrome.runtime.sendMessage({
        action: 'sendFileToFrame',
        tabId: tabId,
        targetOrigin: targetOrigin,
        frameName: frameName,
        splitIndex: splitIndex,
        fileData: base64,
        fileType: file.type,
        fileName: file.name
      }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve({
          success: response?.success || false,
          error: response?.error
        });
      });
    };
    reader.onerror = () => resolve({ success: false, error: '读取文件失败' });
    reader.readAsDataURL(file);
  });
}

// ===== 发送消息 =====
function sendAttachmentToFrame(action, tabId, targetOrigin, frameName, splitIndex, attachment) {
  return new Promise((resolve) => {
    const payload = {
      action,
      tabId,
      targetOrigin,
      frameName,
      splitIndex
    };

    if (action === 'sendImageToFrame') {
      payload.imageData = attachment.base64;
      payload.imageType = attachment.type;
      payload.imageName = attachment.name;
    } else {
      payload.fileData = attachment.base64;
      payload.fileType = attachment.type;
      payload.fileName = attachment.name;
    }

    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ success: false, error: chrome.runtime.lastError.message });
        return;
      }

      resolve({
        success: response?.success || false,
        error: response?.error
      });
    });
  });
}

async function sendImageToFrame(tabId, targetOrigin, frameName, splitIndex, file) {
  return sendAttachmentToFrame('sendImageToFrame', tabId, targetOrigin, frameName, splitIndex, file);
}

async function sendFileToFrame(tabId, targetOrigin, frameName, splitIndex, file) {
  return sendAttachmentToFrame('sendFileToFrame', tabId, targetOrigin, frameName, splitIndex, file);
}

async function sendToAllSplits() {
  const { globalInput, sendAllBtn } = domCache;
  const message = globalInput?.value.trim();
  const hasFiles = selectedFiles.length > 0;

  if (!message && !hasFiles) {
    setStatus('请输入要发送的内容或选择文件');
    return;
  }

  sendAllBtn.disabled = true;
  sendAllBtn.textContent = hasFiles && !message ? '上传中...' : '发送中...';

  let uploadSummary = null;
  if (hasFiles) {
    uploadSummary = await sendFilesToAllSplitsInternal();
  }

  if (!message) {
    sendAllBtn.disabled = false;
    sendAllBtn.textContent = '发送全部';
    return;
  }

  setStatus(hasFiles ? '文件处理完成，正在发送消息...' : '正在发送到所有分屏...');

  const currentTabId = await getCurrentTabId();
  if (!currentTabId) {
    setStatus('无法获取当前标签页ID');
    sendAllBtn.disabled = false;
    sendAllBtn.textContent = '发送全部';
    return;
  }

  const tasks = [];
  for (let i = 0; i < currentLayout; i++) {
    const unit = $(`split-${i}`);
    if (!unit) continue;

    const modelId = unit.dataset.modelId;
    const model = MODEL_CATALOG.find(m => m.id === modelId);
    if (!model) continue;

    const iframe = unit.querySelector('iframe');
    const actualUrl = iframe?.src || model.url;

    const delay = i * settings.autoSendDelay;
    const splitIndex = i;
    tasks.push(
      sleep(delay).then(() => sendMessageToFrame(currentTabId, model, message, splitIndex, actualUrl))
        .then(result => ({ model, ...result }))
        .catch(err => ({ model, success: false, error: err.message || String(err) }))
    );
  }

  const results = await Promise.all(tasks);

  const successResults = results.filter(r => r.success);
  const failResults = results.filter(r => !r.success);

  console.log('=== 发送结果详情 ===');
  results.forEach(r => {
    const status = r.success ? '✅' : '❌';
    console.log(`${status} ${r.model.name}: ${r.success ? (`成功 (${r.method || 'unknown'})`) : (`失败 - ${r.error || '未知错误'}`)}`);
  });

  sendAllBtn.disabled = false;
  sendAllBtn.textContent = '发送全部';

  const uploadPrefix = uploadSummary && uploadSummary.totalSplits > 0
    ? `附件 ${uploadSummary.successSplits}/${uploadSummary.totalSplits} 分屏成功 | `
    : '';

  if (failResults.length === 0) {
    setStatus(`✅ ${uploadPrefix}消息发送成功: ${successResults.map(r => r.model.name).join(', ')}`);
    globalInput.value = '';
    autoResizeTextarea(globalInput);
  } else if (successResults.length === 0) {
    const failDetails = failResults.map(r => `${r.model.name}(${r.error || '未知'})`).join(', ');
    setStatus(`❌ ${uploadPrefix}消息发送失败: ${failDetails}`);
  } else {
    const successNames = successResults.map(r => r.model.name).join(', ');
    const failDetails = failResults.map(r => `${r.model.name}(${r.error || '未知'})`).join(', ');
    setStatus(`✅ ${uploadPrefix}${successNames} | ❌ ${failDetails}`);
    globalInput.value = '';
    autoResizeTextarea(globalInput);
  }
}

async function getCurrentTabId() {
  return new Promise((resolve) => {
    chrome.tabs.getCurrent((tab) => {
      resolve(tab?.id);
    });
  });
}

async function sendMessageToFrame(tabId, model, message, splitIndex, actualUrl) {
  return new Promise((resolve) => {
    const targetOrigin = new URL(actualUrl || model.url).origin;
    const frameName = `multi-ai-split-${splitIndex}`;

    chrome.runtime.sendMessage({
      action: 'sendMessageToFrame',
      tabId: tabId,
      targetOrigin: targetOrigin,
      frameName: frameName,
      splitIndex: splitIndex,
      message: message
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Send message error:', chrome.runtime.lastError);
        resolve({ success: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve({
        success: response?.success || false,
        error: response?.error,
        method: response?.method,
        hostname: response?.hostname
      });
    });
  });
}

// ===== 工具函数 =====
function setStatus(text) {
  if (domCache.statusText) {
    domCache.statusText.textContent = text;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function autoResizeTextarea(textarea) {
  if (!textarea) return;
  textarea.style.height = 'auto';

  const lineHeight = 1.5 * 14;
  const padding = 20;
  const minHeight = lineHeight + padding;
  const maxHeight = lineHeight * 3 + padding;

  const newHeight = Math.min(Math.max(textarea.scrollHeight, minHeight), maxHeight);
  textarea.style.height = newHeight + 'px';

  textarea.scrollTop = textarea.scrollHeight;
}

// ===== 设置弹窗相关 =====
function openSettingsModal() {
  const { settingsModal } = domCache;
  settingsModal.classList.remove('hidden');

  $('autoSendDelay').value = settings.autoSendDelay;
  $('defaultLayoutSelect').value = settings.defaultLayout.toString();

  updateDefaultModelSelectors(settings.defaultLayout);
}

function updateDefaultModelSelectors(layoutCount) {
  const container = $('defaultModelsContainer');
  if (!container) return;

  container.innerHTML = '';

  for (let i = 0; i < layoutCount; i++) {
    const currentModelId = settings.defaultModels[i] || MODEL_CATALOG[i % MODEL_CATALOG.length].id;

    const div = document.createElement('div');
    div.className = 'model-select-row';
    div.innerHTML = `
      <span class="model-index">分屏 ${i + 1}:</span>
      <select class="default-model-select" data-index="${i}">
        ${MODEL_CATALOG.map(m =>
          `<option value="${m.id}" ${m.id === currentModelId ? 'selected' : ''}>${m.name}</option>`
        ).join('')}
      </select>
    `;
    container.appendChild(div);
  }
}

function saveSettingsFromModal() {
  const { settingsModal } = domCache;

  settings.autoSendDelay = parseInt($('autoSendDelay').value) || 300;
  settings.defaultLayout = parseInt($('defaultLayoutSelect').value) || 4;

  const modelSelects = document.querySelectorAll('.default-model-select');
  settings.defaultModels = Array.from(modelSelects).map(select => select.value);

  while (settings.defaultModels.length < 6) {
    const nextModel = MODEL_CATALOG[settings.defaultModels.length % MODEL_CATALOG.length];
    settings.defaultModels.push(nextModel.id);
  }

  saveConfig();
  settingsModal.classList.add('hidden');
  setStatus('✅ 默认设置已保存，下次打开插件时生效');
}

function applyDefaultLayoutToCurrent() {
  const { settingsModal } = domCache;

  const newLayout = parseInt($('defaultLayoutSelect').value) || 4;
  const modelSelects = document.querySelectorAll('.default-model-select');
  const newModels = Array.from(modelSelects).map(select => select.value);

  currentLayout = newLayout;
  splitConfig = newModels.slice(0, newLayout).map(id => ({ modelId: id }));

  domCache.layoutSelect.value = currentLayout.toString();

  saveConfig();
  renderSplits();

  settingsModal.classList.add('hidden');
  setStatus('✅ 已应用默认布局到当前会话');
}
