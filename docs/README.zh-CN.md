![New Tab icon](../icons/icon.svg)

# New Tab
[![Chrome 网上应用店](https://img.shields.io/badge/Chrome%20Web%20Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/new-tab/maifjidpfffffeapgephnpdhomkocncd)
[![Edge 插件商店](https://img.shields.io/badge/Edge-插件商店-0A7CFF?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/new-tab/mcbemnamenhelofgaclcanfcdjnjnhmi)
[![下载 ZIP](https://img.shields.io/badge/下载-ZIP-111827?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/404-PF/New-Tab/releases/latest/download/new-tab.zip)
[![许可证: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](../LICENSE)

Chrome Web Store 文案：[en-US](CHROME-WEB-STORE.en-US.md) | [zh-CN](CHROME-WEB-STORE.zh-CN.md)

这是一个面向 Chromium 浏览器的个性化新标签页扩展。它会用一个可自定义的仪表盘替换默认新标签页，并提供快捷方式、背景、待办、引导和 AI 助手等能力，同时附带一个使用浏览器默认搜索提供程序的可选搜索框。

## ✨ 主要功能
- 在简洁界面中显示时钟、日期和每日格言
- 一个使用浏览器默认搜索提供程序的可选搜索框
- 应用快捷方式网格，支持内置入口、自定义网站和拖拽排序；图块可在 12 列网格上移动和调整大小，Alt+1…9 按阅读顺序（从左到右、从上到下）打开前九个应用或文件夹图块
- 支持静态背景、动态视频背景，以及自定义上传图片和视频
- 待办清单支持截止日期、逾期状态、筛选和进度统计；它是可调整大小的网格图块，启用开关和统计设置位于“设置”的“通用”部分
- 提供简洁模式，以及主题、颜色、字体、图标大小和图标形状设置
- 支持英文和简体中文界面
- 内置新手引导、更新检查，以及带离线兜底的 AI 聊天

## 🎯 产品范围

New Tab 面向的用户、仪表盘必须做好的三项核心工作、可选游戏中心的定位，以及明确不在范围内的内容，都写在 [产品范围说明](SCOPE.md) 中。评估任何功能提案时，请先对照该说明确定优先级。

## 🎮 游戏

可选的游戏中心包含 Snake、2048、记忆配对、Flappy Bird 和 Pac-Man。每款游戏共用相同的弹窗外壳、准备/继续流程、暂停处理、本地最高分以及跨会话保存/恢复功能。

## 🚀 安装方式
推荐安装方式：
1. Chrome 用户：通过 [Chrome 网上应用店](https://chromewebstore.google.com/detail/new-tab/maifjidpfffffeapgephnpdhomkocncd) 安装。
2. Microsoft Edge 用户：优先通过 [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/new-tab/mcbemnamenhelofgaclcanfcdjnjnhmi) 安装。
3. 其他 Chromium 浏览器用户：请按照下方手动安装说明进行安装；最新安装包也可从 [Releases](https://github.com/404-PF/New-Tab/releases/latest) 下载为 [new-tab.zip](https://github.com/404-PF/New-Tab/releases/latest/download/new-tab.zip) — 解压后通过 Load unpacked 加载。

手动安装或本地开发：
1. 下载或克隆本仓库。
2. 打开 `chrome://extensions` 或 `edge://extensions`。
3. 启用开发者模式。
4. 点击 **Load unpacked**，选择项目根目录。
5. 打开一个新标签页即可开始使用。

## 🖼️ 截图
| 页面 | 预览 |
|------|------|
| 主界面 | ![](../screenshots/New-Tab_1.png) |
| 背景选择器 | ![](../screenshots/New-Tab_2.png) |

## 📁 项目结构
```text
New-Tab.html         # 扩展主页面
css/                  # 样式文件（由 New-Tab.html 引入）
src/
	ai/                # AI 助手、联网检测与离线处理
	core/              # 启动逻辑、语言、版本、工具函数、更新检查
	data/              # 内置背景、自定义背景、格言数据
	features/          # 待办、引导、简洁模式、拖拽等功能
	ui/                # 设置、应用管理、添加应用、搜索栏处理
_locales/            # 扩展国际化文案
backgrounds/tools/   # 背景缩略图与视频预览生成脚本
```

## 👥 贡献指南
欢迎贡献代码。请先阅读我们的 [贡献指南](CONTRIBUTING.zh-CN.md)，了解工作流和分支约定。

本地开发说明：
- 项目无需构建步骤，全部采用原生 JavaScript，浏览器会直接加载源码。
- 主入口页面：`New-Tab.html`
- 样式文件：`css/`
- 源码目录：`src/`
- 国际化文案：`_locales/`
- 背景资源辅助脚本：`backgrounds/tools/`
- 仓库当前没有自动化测试。日常验证方式是重新加载已解压扩展，并在浏览器中新开标签页进行手动测试。

## 📄 许可协议
本项目基于 [MIT 许可协议](../LICENSE)。
