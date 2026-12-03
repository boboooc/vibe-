# vibe- / noxpad

Репозиторий проекта **noxpad** — тёмно-фиолетовый саундпад для ПК и телефона.

## Структура
- `index.html` — сайт-лендинг со скачиванием и ссылкой на саундпад.
- `noxpad-app.zip` — архив для скачивания ПК-версии.
- `Launch Noxpad.bat` — ярлык/запуск саундпада локально (открывает `http://localhost:8765/`).
- `noxpad/` — сам саундпад (PWA).

## Быстрый старт (ПК)
1. Скачайте `noxpad-app.zip` или клонируйте репозиторий.
2. Запустите `Launch Noxpad.bat`.
3. Откроется саундпад на `http://localhost:8765/`.

> Нужен Python (`python -m http.server`). На Windows часто уже есть `python`.

## Веб-версия
Откройте `noxpad/index.html` через локальный сервер или GitHub Pages.

## GitHub Pages
В настройках репозитория: **Settings → Pages → Deploy from branch → main / (root)**.  
После этого сайт будет доступен по ссылке GitHub Pages, а саундпад — по `/noxpad/`.

## Ограничение overlay
Настоящий режим «поверх всех приложений/окон» браузер не даёт. Для этого нужен нативный десктоп/Android-каркас (Electron/Tauri/Kotlin).