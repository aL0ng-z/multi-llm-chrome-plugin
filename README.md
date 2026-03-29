# Multi AI Split Screen

<p align="center">
  <strong>🤖 多模型分屏对比插件 | Multi-AI Chat Comparison Tool</strong>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#supported-models">Supported Models</a> •
  <a href="#installation">Installation</a> •
  <a href="#usage">Usage</a> •
  <a href="#changelog">Changelog</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.1.2-blue" alt="Version">
  <img src="https://img.shields.io/badge/platform-Chrome%20%7C%20Edge-blue" alt="Platform">
  <img src="https://img.shields.io/badge/manifest-v3-green" alt="Manifest V3">
  <img src="https://img.shields.io/badge/license-MIT-orange" alt="License">
</p>

---

一个浏览器扩展，让你在同一窗口中同时使用多个 AI 聊天模型，输入一次问题，同步发送到所有模型，轻松对比不同 AI 的回答质量。

A browser extension that allows you to use multiple AI chat models simultaneously in the same window. Type once, send to all, and easily compare responses from different AIs.

## ✨ Features

- 🖥️ **分屏显示** - 2/3/4/6 分屏布局，在同一窗口内同时查看多个 AI
- 🚀 **一键发送** - 输入一次，同步发送到所有 AI 模型
- 🔄 **实时对比** - 并排查看不同 AI 的回答，快速对比质量
- 📎 **文件上传** - 支持图片和文档统一发送到各 AI（图片通过剪贴板，文档通过拖拽）
- ⌨️ **智能输入** - 多行输入框，支持 `Shift+Enter` 换行，`Ctrl+Enter` 发送
- ⚙️ **灵活配置** - 自由选择每个分屏显示的 AI 模型
- 💾 **状态保持** - 自动保存配置，下次打开自动恢复
- 🎨 **现代 UI** - 简洁美观的深色主题界面

## 🤖 Supported Models

| 模型 | Model | 官网 | 状态 |
|------|-------|------|------|
| 豆包 | Doubao | https://www.doubao.com/chat/ | ✅ |
| 智谱清言 | ChatGLM | https://chatglm.cn/ | ✅ |
| DeepSeek | DeepSeek | https://chat.deepseek.com/ | ✅ |
| Gemini | Gemini | https://gemini.google.com/app | ✅ |
| 通义千问 | Qwen | https://chat.qwen.ai/ | ✅ |
| ChatGPT | ChatGPT | https://chatgpt.com/ | ✅ |
| Grok | Grok | https://grok.com/ | ✅ |
| Claude | Claude | https://claude.ai/new | ✅ |
| Kimi | Kimi | https://www.kimi.com/ | ✅ |

## 📦 Installation

### 从源码安装 (开发者模式)

1. **下载源码**
   ```bash
   git clone https://github.com/your-username/multi-ai-split-plugin.git
   cd multi-ai-split-plugin
   ```

2. **生成图标**（可选，已有预生成图标可跳过）
   ```bash
   cd resources
   python create_icons.py
   cd ..
   ```

3. **打开浏览器扩展管理页**
   - Chrome: 访问 `chrome://extensions/`
   - Edge: 访问 `edge://extensions/`

4. **开启开发者模式**
   - 点击右上角的「开发者模式」开关

5. **加载扩展**
   - 点击「加载已解压的扩展程序」
   - 选择项目文件夹

6. **完成**
   - 扩展图标将出现在浏览器工具栏

## 🚀 Usage

### 基本使用

1. **打开插件** - 点击浏览器工具栏的扩展图标
2. **选择布局** - 在顶部选择分屏数量（2/3/4/6）
3. **配置模型** - 点击分屏标题可更换 AI 模型
4. **输入问题** - 在底部输入框输入你的问题
5. **发送** - 点击「发送全部」或按 `Ctrl + Enter`

### 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl + Enter` | 发送消息到所有分屏 |
| `Shift + Enter` | 在输入框中换行 |
| `Enter` | 直接发送（当输入框只有一行时） |

### 输入框特性

- **自动高度** - 输入框会根据内容自动调整高度（最多显示 3 行）
- **智能滚动** - 内容超出时自动滚动到最新位置
- **多行支持** - 支持长文本换行输入

### 文件上传

1. 点击输入框旁的 📎 按钮选择文件
2. 支持图片（PNG、JPG、GIF、WebP 等）和文档（PDF、Word、TXT 等）
3. 选中文件会显示在下方列表，点击 × 可删除
4. 点击「发送全部」同时发送文本和文件

> ⚠️ **注意**：文件上传功能需要各 AI 网站支持。图片通过剪贴板 API 发送，文档通过模拟拖拽上传，成功率取决于各网站的实现。

### 分屏操作

| 操作 | 说明 |
|------|------|
| 🔄 刷新 | 点击分屏右上角刷新按钮重新加载该 AI |
| ↗️ 新窗口 | 点击新窗口按钮在独立标签页打开 |
| ⚙️ 更换模型 | 点击分屏标题更换该位置显示的 AI 模型 |

### 设置说明

点击底部「⚙️ 设置」按钮打开设置面板：

- **发送间隔** - 设置各分屏间发送消息的延迟（毫秒）
- **默认布局** - 设置打开插件时的默认分屏数量
- **默认模型** - 为每个分屏位置设置默认 AI 模型

## 🛠️ Development

### 项目结构

```
multi-ai-split-plugin/
├── manifest.json          # 扩展配置文件
├── background.js          # Service Worker 后台脚本
├── popup.html             # 主界面 HTML
├── popup.js               # 主界面逻辑
├── popup.css              # 样式表
├── content.js             # 内容脚本（备用方案）
├── rules.json             # declarativeNetRequest 规则
├── resources/
│   ├── icon.svg           # 图标源文件
│   ├── create_icons.py    # 图标生成脚本
│   ├── icon16.png         # 16x16 图标
│   ├── icon48.png         # 48x48 图标
│   └── icon128.png        # 128x128 图标
└── README.md
```

### 技术栈

- **Manifest V3** - 使用最新的 Chrome 扩展 API
- **declarativeNetRequest** - 移除安全响应头以支持 iframe 嵌入
- **chrome.scripting** - 动态注入脚本实现消息发送
- **Clipboard API** - 实现图片复制粘贴上传
- **Drag & Drop API** - 模拟文件拖拽上传
- **chrome.storage** - 保存用户配置

### 工作原理

1. **iframe 嵌入** - 将各 AI 网站嵌入 iframe 中显示
2. **安全头移除** - 通过 `declarativeNetRequest` 移除 `X-Frame-Options` 和 CSP 响应头
3. **消息注入** - 使用 `chrome.scripting.executeScript` 在 iframe 中执行脚本，模拟用户输入
4. **智能选择器** - 针对每个 AI 网站维护专门的输入框和发送按钮选择器
5. **文件上传** -
   - 图片：通过剪贴板 API 复制粘贴
   - 文档：通过模拟拖拽事件上传

### 打包为 .crx

1. 打开 Chrome 扩展管理页 `chrome://extensions/`
2. 开启「开发者模式」
3. 点击「打包扩展程序」
4. 选择项目文件夹
5. 首次打包会生成 `.pem` 私钥文件，请妥善保存用于后续更新

## ⚠️ Known Issues

| 问题 | 状态 | 说明 |
|------|------|------|
| 豆包发送失败 | ✅ 已修复 | v1.1.2 已更新选择器支持新版豆包界面 |
| Kimi 自动发送 | ⚠️ 部分支持 | 某些情况下需要手动点击发送 |
| 文件上传限制 | ⚠️ 依赖网站 | 各 AI 网站对文件类型和大小限制不同 |
| 登录状态 | ⚠️ 正常 | 各 AI 需要单独登录，建议使用「记住我」功能 |

## 📋 Changelog

### v1.1.2 (2025-03-29)
- ✨ 新增多行输入框，支持 Shift+Enter 换行
- ✨ 新增文件上传功能（图片 + 文档）
- ✨ 输入框自动高度调整
- 🔧 修复豆包发送失败问题
- 🔧 优化各网站选择器配置
- 🔧 添加发送后内容验证，避免假成功

### v1.1.1 (2024-XX-XX)
- 🔧 修复豆包单独写作窗口兼容性问题

### v1.1.0 (2024-XX-XX)
- ✨ 初始版本发布
- ✨ 支持 9 个 AI 模型
- ✨ 支持 2/3/4/6 分屏布局
- ✨ 统一输入同步发送

## 🤝 Contributing

欢迎贡献代码！请遵循以下步骤：

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

### 贡献方向

- 🐛 修复网站选择器失效问题
- ✨ 添加新的 AI 模型支持
- 🌐 国际化支持
- 🎨 UI/UX 改进
- 📖 完善文档

## 📄 License

本项目采用 MIT 许可证 - 查看 [LICENSE](LICENSE) 文件了解详情。

## 🙏 Acknowledgments

- 感谢所有 AI 模型提供商
- 感谢开源社区的支持

---

<p align="center">
  如果这个项目对你有帮助，欢迎 ⭐ Star 支持！
</p>
