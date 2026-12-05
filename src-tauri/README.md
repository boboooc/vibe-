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
2. **Visual Studio Build Tools 2022** с workload **«Desktop development with C++»**
   (компоненты: MSVC v143 + Windows 11 SDK; иначе `linker link.exe not found` или `LNK1181: cannot open input file kernel32.lib`).
3. **WebView2 Runtime** — на Windows 10/11 уже установлен.
4. **Tauri CLI v2**:

```powershell
cargo install tauri-cli --version "^2" --locked
```

## Сборка

```powershell
# из корня репозитория (там, где лежат noxpad/ и src-tauri/)
cargo tauri dev                  # запуск с горячей перезагрузкой Rust
cargo tauri build --bundles nsis # релиз + установщик NSIS
cargo tauri build                # то же (в конфиге targets = ["nsis"])
```

Артефакты:

```
src-tauri/target/release/noxpad.exe
src-tauri/target/release/bundle/nsis/NoxPad_0.1.0_x64-setup.exe
```

> **Про MSI.** Пакет `msi` собирает WiX, и CLI скачивает `wix314-binaries.zip` (~41 МБ) с GitHub
> при первой сборке. В некоторых сетях этот шаг зависает, поэтому в конфиге оставлен только `nsis`.
> Нужен MSI — поменяй `bundle.targets` на `["msi"]` или `"all"` и дай CLI скачать WiX один раз.

## Иконки

`bundle.icon` ссылается на иконки из `../noxpad/` (`noxpad.ico`, `icon-512.png`, `icon-192.png`) — они уже в репозитории, поэтому чистая копия собирается сразу.

Полный набор (включая `32x32.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`, Store-логотипы) генерируется из PNG за одну команду:

```powershell
cargo tauri icon ../noxpad/icon-512.png
# или из корня репозитория: cargo tauri icon noxpad/icon-512.png
```

Результат пишется в `src-tauri/icons/` (в репозитории этой папки нет — генерируется локально; при желании закоммить).

## Структура

```
src-tauri/
├─ Cargo.toml            # tauri, dialog, global-shortcut, shell, reqwest, scraper
├─ build.rs              # tauri_build::build()
├─ tauri.conf.json       # окно, frontendDist=../noxpad, bundle icons, targets=nsis
├─ capabilities/default.json
└─ src/
   ├─ main.rs            # точка входа
   └─ lib.rs             # команды + трей + обработка закрытия окна
```

`frontendDist` указывает на `../noxpad`, поэтому фронтенд не пересобирается: правишь `app.js` — перезапускаешь `cargo tauri dev`.

## Как фронтенд узнаёт, что он в Tauri

`app.js` определяет окружение:

```js
window.isTauri = () => Boolean(window.__TAURI_INTERNALS__);
```

Дальше:

- `sw.js` **не регистрируется** (и снимается, если был) — в Tauri файлы локальные, кэш только мешал бы обновлениям;
- `browse.js` вызывает `invoke('search_sounds', …)` и `invoke('fetch_audio_proxy', …)` вместо HTTP;
- `tauri-native.js` добавляет в «Настройки» блок **«Десктопная версия»**: тумблер поверх всех окон, тумблер глобальных хоткеев, статус VB-Cable.

## Проверено

Сборка выполнена на Windows: Rust 1.100.1, tauri-cli 2.13.0, VS Build Tools 17.14 (MSVC 14.44 + Windows SDK 10.0.26100).

- `cargo check` — без ошибок и предупреждений (4м13с).
- `cargo tauri build --bundles nsis` — релиз за 12м01с, `noxpad.exe` 6.8 МБ, установщик 2.4 МБ.
- Запуск `noxpad.exe`: окно «NoxPad» создаётся, WebView2 стартует (6 процессов), ошибок нет.

## Траблшутинг

- **`linker link.exe not found`** — нет C++ Build Tools; **`LNK1181: kernel32.lib` / `dbghelp.lib`** — нет Windows SDK. Ставятся одним workload'ом «Desktop development with C++».
- **`Failed to find any channel feed`** при `vs_installer modify` — битые метаданные установки; помогает переустановка через официальный `vs_BuildTools.exe` с `--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended`.
- **Сборка «висит» на `Downloading ... wix314-binaries.zip`** — используй `--bundles nsis`.
- **Окно закрывается в трей** — так задумано; выход через меню иконки в трее.
- **Хоткеи не срабатывают** — проверь назначенную клавишу и тумблер «Глобальные хоткеи (в фоне)»; занятые системой сочетания не регистрируются.
- **VB-Cable не виден** — после установки нужна перезагрузка; отказ запоминается в `localStorage` (`noxpad.vbcableChoice`), сброс — кнопкой «Проверить».