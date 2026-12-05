# NoxPad Desktop (Tauri 2)

Нативная обёртка для Windows: то же приложение из `../noxpad`, но без браузера, без Python-сервера и с доступом к системным функциям.

## Что даёт десктопная версия

| Возможность | Как реализовано |
| --- | --- |
| Окно 1100×760 (мин. 380×600), тёмная тема | `tauri.conf.json` → `app.windows[0]` |
| Поиск звуков без CORS | команда `search_sounds` (reqwest + scraper), кэш 300 с |
| Скачивание в пад | команда `fetch_audio_proxy` → base64 → Blob → IndexedDB |
| «Поверх всех окон» | `set_always_on_top` (`Window::set_always_on_top`) |
| Хоткеи в фоне (игра/Discord) | `tauri-plugin-global-shortcut` + событие `noxpad-global-hotkey` |
| VB-Cable | `check_vbcable` / `ask_install_vbcable` / `install_vbcable` (PowerShell + UAC) |
| Трей | иконка с «Открыть NoxPad» и «Выход»; закрытие окна прячет в трей |

Python (`noxpad-server.py`) и `Launch NoxPad.bat` остаются только для веб-версии — десктопу они не нужны.

## Требования

1. **Rust** (stable, 1.77+) — https://rustup.rs
2. **Visual Studio Build Tools** с компонентом *Desktop development with C++* (нужен `link.exe`).
   Без него сборка падает с `linker link.exe not found`.
3. **WebView2 Runtime** — на Windows 10/11 уже установлен.
4. **Tauri CLI v2**:

```powershell
cargo install tauri-cli --version "^2" --locked
```

## Сборка

```powershell
# из корня репозитория (там, где лежат noxpad/ и src-tauri/)
cargo tauri dev          # запуск с горячей перезагрузкой Rust
cargo tauri build        # релизный билд + установщики
```

Готовые файлы после `build`:

- `src-tauri/target/release/noxpad.exe` — портативный запуск;
- `src-tauri/target/release/bundle/msi/*.msi` и `bundle/nsis/*-setup.exe` — установщики.

## Структура

```
src-tauri/
├─ Cargo.toml            # зависимости: tauri, dialog, global-shortcut, shell, reqwest, scraper
├─ build.rs              # tauri_build::build()
├─ tauri.conf.json       # окно, frontendDist=../noxpad, bundle icons
├─ capabilities/default.json
└─ src/
   ├─ main.rs            # точка входа
   └─ lib.rs             # команды + трей + обработка закрытия окна
```

`frontendDist` указывает на `../noxpad`, поэтому фронтенд не пересобирается: правишь `app.js` — просто перезапускаешь `cargo tauri dev`.

## Как фронтенд узнаёт, что он в Tauri

`app.js` определяет окружение:

```js
window.isTauri = () => Boolean(window.__TAURI_INTERNALS__);
```

Дальше:

- `sw.js` **не регистрируется** (и снимается, если был) — в Tauri файлы локальные, кэш только мешал бы обновлениям;
- `browse.js` вызывает `invoke('search_sounds', …)` и `invoke('fetch_audio_proxy', …)` вместо HTTP;
- `tauri-native.js` добавляет в «Настройки» блок **«Десктопная версия»**: тумблер поверх всех окон, тумблер глобальных хоткеев, статус VB-Cable.

## Траблшутинг

- **`linker link.exe not found`** — не установлены C++ Build Tools (см. п. 2).
- **Окно закрывается в трей** — так задумано; выход через меню иконки в трее.
- **Хоткеи не срабатывают** — проверь, что паду назначена клавиша и тумблер «Глобальные хоткеи (в фоне)» включён; занятые системой сочетания не регистрируются.
- **VB-Cable не виден** — после установки нужна перезагрузка; выбор «Нет» запоминается в `localStorage` (`noxpad.vbcableChoice`), сбросить можно кнопкой «Проверить».
- **Микрофон** — WebView2 показывает системный запрос доступа при первом включении обработки.