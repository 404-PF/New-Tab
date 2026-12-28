<div align="center">

![New Tab icon](icons/icon.svg)

# New Tab

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/new-tab/maifjidpfffffeapgephnpdhomkocncd)
[![Microsoft Edge Add-ons](https://img.shields.io/badge/Microsoft%20Edge-Add--ons-0A7CFF?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/new-tab/mcbemnamenhelofgaclcanfcdjnjnhmi)
[![Download ZIP](https://img.shields.io/badge/Download-ZIP-111827?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/404-PF/New-Tab/releases/latest/download/new-tab.zip)

**Available Languages**:  
[![English](https://img.shields.io/badge/English-blue?style=for-the-badge)](docs/README.en-US.md)
[![简体中文](https://img.shields.io/badge/简体中文-blue?style=for-the-badge)](docs/README.zh-CN.md)

Chrome Web Store copy: [en-US](docs/CHROME-WEB-STORE.en-US.md) | [zh-CN](docs/CHROME-WEB-STORE.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

A personalized new tab extension for Chromium-based browsers. It replaces the default new tab page with a customizable dashboard for shortcuts, backgrounds, todos, onboarding, and AI assistance, plus an optional search box that uses your browser's default search provider.

</div>

## ✨ Highlights
- Clock, date, and daily motto on a clean dashboard
- Optional search box that uses your browser's default search provider
- App grid with built-in actions, custom shortcuts, and drag-and-drop ordering; tiles can be moved and resized on a 12-column grid, and Alt+1…9 opens the first nine app or folder tiles in reading order (left to right, top to bottom)
- Static and live backgrounds, including uploaded images and videos
- Todo list with due dates, overdue state, filters, and progress tracking; it is a resizable grid tile, and its enable and stats settings are in Settings → General
- Simple mode plus settings for themes, colors, fonts, icon size, and icon shape
- Weather widget with auto-geolocation, manual city input, and Celsius/Fahrenheit toggle
- English and Simplified Chinese interface support
- Built-in onboarding tour, update checks, and AI chat with offline fallback

## 🎯 Scope

Who New Tab is for, the top three jobs the dashboard must do best, what the optional Games hub is for, and what is out of scope are written down in [docs/SCOPE.md](docs/SCOPE.md). Check any proposed feature against that note before prioritizing it.

## 🎮 Games

The optional Games hub includes Snake, 2048, Memory Match, Flappy Bird, and Pac-Man. Each game shares the same modal shell, ready/continue flow, pause handling, local high scores, and cross-session save/restore.

## 🚀 Installation
Recommended install methods:
1. Chrome users: install from [Chrome Web Store](https://chromewebstore.google.com/detail/new-tab/maifjidpfffffeapgephnpdhomkocncd).
2. Microsoft Edge users: install from [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/new-tab/mcbemnamenhelofgaclcanfcdjnjnhmi).
3. Other Chromium browser users: follow the manual installation instructions below. The latest package is also available as [new-tab.zip](https://github.com/404-PF/New-Tab/releases/latest/download/new-tab.zip) — extract and Load unpacked from [Releases](https://github.com/404-PF/New-Tab/releases/latest).

Manual or development install:
1. Download or clone this repository.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable Developer mode.
4. Click **Load unpacked** and select the project root folder.
5. Open a new tab to start using the extension.

## 🖼️ Screenshots
| Screen | Preview |
|------|------|
| Dashboard | ![](screenshots/New-Tab_1.png) |
| Background picker | ![](screenshots/New-Tab_2.png) |

## 📁 Project Structure
```text
New-Tab.html         # main extension page
css/                  # stylesheets (linked from New-Tab.html)
src/
	ai/                # AI assistant, network detection, offline handling
	core/              # startup, language, version, utilities, update checks
	data/              # built-in backgrounds, custom backgrounds, motto data
	features/          # todo list, onboarding, simple mode, drag/drop helpers
	ui/                # settings, app manager, add-app flow, search bar handling
_locales/            # extension translations
backgrounds/tools/   # background thumbnail and video preview generators
```

## 👥 Contributing
Contributions are welcome. See our [Contributing Guide](CONTRIBUTING.md) for workflow and branch conventions.

Development notes:
- No build step is required. The extension is written in vanilla JavaScript and loaded directly by the browser.
- Main entry point: `New-Tab.html`
- Styles: `css/`
- Source code: `src/`
- Localization files: `_locales/`
- Background asset helper scripts: `backgrounds/tools/`
- There is no automated test suite in the repository yet. Manual verification is done by reloading the unpacked extension and testing the new tab page in the browser.

## 📄 License
This project is licensed under the [MIT License](LICENSE).
