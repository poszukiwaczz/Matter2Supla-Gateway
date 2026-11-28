# Matter2Supla

Mostek **Matter (Thread / Wi-Fi / LAN) → SUPLA Cloud + MQTT (Home Assistant Discovery)** dla tandemu
**ESP32-S3 N16R8 + ESP32-C6 RCP (UART1 2 Mb/s)** oraz natywna aplikacja Android **Matter2Supla Finder**.

---

## Którą wersję wgrać? (Stabilna vs Beta)

| Status | Wersja | Plik ESP32-S3 (`0x0` na czystą płytkę) | Plik radia (`0x0` na czystą płytkę) | Dla kogo? |
|---|---|---|---|---|
| **STABILNA (zalecana)** | **`v0.3.5`** (32 urz., test ciągły ~72 h PASS) | `Matter2Supla-0.3.5-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-C6-4MB-FACTORY.bin` *(lub `8MB`)* | Codzienna, sprawdzona praca. Wymaga podłączonego C6 przy starcie. |
| **KANDYDAT STABILNY (32 urz.)** | **`v0.3.9`** (baza `0.3.5` + start bez C6 + OTA C6/C5) | `Matter2Supla-0.3.9-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-RCP-C6-1.1.2-c6-ota-FULL-FLASH-0x0.bin` *(lub XIAO C5 `1.1.2-c5-xiao` / klasyczne `FACTORY.bin`)* | Jeden uniwersalny soft 32 urz.: Wi-Fi i panel startują bez C6, hotplug C6 bez restartu S3, wbudowane zdalne OTA radia C6/C5 z panelu WWW. |
| **BETA DO TESTÓW (64 urz.)** | **`v0.4.7`** (64 urz. + start bez C6 + OTA C6/C5) | `Matter2Supla-0.4.7-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-RCP-C6-1.1.2-c6-ota-FULL-FLASH-0x0.bin` *(lub XIAO C5 `1.1.2-c5-xiao`)* | Testy skali 33–64 urządzeń, wbudowane zdalne OTA radia C6/C5 + niezależny start Wi-Fi bez C6 *(w trakcie testów)*. |

> **Ważne przy pierwszym uruchomieniu (`0.3.5` vs `0.3.9`/`0.4.7`):** wymagane jest wyłącznie **ESP32-S3 N16R8** (`16 MB Flash` + `8 MB Octal PSRAM`). Płytki S3 i C6 łączy się kablem **USB-C z transmisją danych (D+/D-)** wpiętym w **natywne gniazda USB** obu płytek (S3 `GPIO19`/`GPIO20` ↔ C6 `GPIO12`/`GPIO13`, `UART1 2 Mb/s`) lub przewodami (dla **Seeed Studio XIAO ESP32-C5**: S3 `GPIO19` → XIAO `D7`/`GPIO12`, S3 `GPIO20` → XIAO `D6`/`GPIO11`, wspólne `GND`; nie używać jednocześnie natywnego gniazda USB-OTG na S3, a linię `5V` łączyć tylko przy jednym zasilaczu). Na czystą płytkę wgrywa się zawsze plik `*-FULL-FLASH-0x0.bin` pod adres **`0x0`** (nie `*-APP.bin`). AP konfiguracyjny `Matter-GW-XXXX` wyłącza się po 15 min (po przegapieniu: reset S3).
> - **W `0.3.5`:** najpierw zepnij kablem danych natywne gniazda USB S3↔C6, potem zasil C6 (jeśli zworka `USB-OTG` nie jest zlutowana, C6 potrzebuje własnego zasilania), a na końcu S3 — albo zasil obie płytki naraz. Jeśli w `0.3.5` C6 nie jest zasilone/odpowiadające przy starcie S3, S3 zrestartuje się przed uruchomieniem Wi-Fi (`Matter-GW-XXXX` pojawi się dopiero po wykryciu C6).
> - **W `0.3.9` i `0.4.7`:** kolejność nie ma znaczenia — Wi-Fi i panel WWW startują nawet bez C6, a po podłączeniu C6 Thread wstaje automatycznie bez restartu S3 (zweryfikowane w ciągłej sesji `COM20` na `0.3.8`, `reboots=0`).
> - **Szczegółowa instrukcja krok po kroku i diagnoza:** [Wymagania sprzętowe](docs/INSTRUKCJA-WGRYWANIA.md#1-wymagania-sprzętowe-i-sprawdzenie-płytek) · [Pierwsza instalacja](docs/INSTRUKCJA-WGRYWANIA.md#3-pierwsza-instalacja-na-czystych-płytkach-krok-po-kroku) · [Pierwsze uruchomienie](docs/INSTRUKCJA-WGRYWANIA.md#4-pierwsze-uruchomienie) · [Gdy S3 nic nie sieje](docs/INSTRUKCJA-WGRYWANIA.md#5-gdy-s3-nic-nie-sieje-brak-sieci-matter-gw-xxxx).

---

## Instrukcje (zacznij tutaj)

- **[Gotowe pliki do pobrania (GitHub Releases)](../../releases)** — stabilna `v0.3.5` (Latest) + aplikacja Android Finder oraz najnowsze wersje testowe `v0.3.9` i `v0.4.7`
- **[Instrukcja wgrywania firmware (OTA / USB / Rollback)](docs/INSTRUKCJA-WGRYWANIA.md)**
- **[Instrukcja dodawania urządzeń Matter (Thread / Wi-Fi / LAN Multi-Admin)](docs/INSTRUKCJA-DODAWANIA-URZADZEN.md)**
- **[Zdalna aktualizacja C6 po jednym kablu USB-C (Single-USB OTA)](docs/SINGLE-USB-OTA.md)**

---

## Układ repozytorium

| Ścieżka / gałąź | Zawartość |
|---|---|
| **[`firmware/controller/`](firmware/controller/)** (gałąź `main`) | **Firmware ESP32-S3 (`0.4.7`, 64 urządzenia).** Jeden uniwersalny obraz z domyślnie włączonym zdalnym OTA radia C6/C5 po UART1 (`CONFIG_M2S_SINGLE_USB_RCP_OTA=y`) oraz niezależnym startem Wi-Fi i panelu WWW bez podłączonego radia. |
| Gałąź **`release/0.3.5`** / **`release/0.3.9`** → `firmware/controller/` | **Gałąź konserwatywna ESP32-S3 (32 urządzenia):** `v0.3.5` (Latest, test ciągły ~72 h) oraz `v0.3.9` (Pre-release: niezależny start bez C6, hotplug C6 bez restartu, wbudowane OTA radia C6/C5). |
| **[`firmware/c6-rcp-ota/`](firmware/c6-rcp-ota/)** | **Firmware radia Thread RCP (`1.1.2-c6-ota` dla ESP32-C6 oraz `1.1.2-c5-xiao` dla Seeed Studio XIAO ESP32-C5)** z partycjami 2×OTA, weryfikacją Spinel (`m2s-rcp:<build>:<slot>:<health>`) i odbiornikiem OTA po UART1. |
| **[`android-app/`](android-app/)** | **Aplikacja Android (`Matter2Supla Finder`)** — skaner QR na żywo (CameraX + ZXing), wykrywanie bramki w LAN, sterowanie przekaźnikami i telemetria. |
| **[`scripts/`](scripts/)** | Skrypty budowania i podpisywania (`Build-Release.ps1`, `Build-Update.py`, `Build-C6-RcpOta.ps1`, `Build-RcpUpdate.py`) oraz testy panelu WWW (`Test-WebUI.cjs`, `Test-GatewayPanel.cjs`). |
| **[`docs/`](docs/)** | Instrukcje wgrywania, parowania urządzeń i konfiguracji zdalnego OTA radia. |

---

## Samodzielna kompilacja i testy (Windows + ESP-IDF 6.0)

```powershell
# Wydanie ESP32-S3 (build → podpis ECDSA → SHA-256 → manifest.json → RELEASE-NOTES.md)
.\scripts\Build-Release.ps1 -SigningKey .\private\update-signing-key.pem
.\scripts\Build-Release.ps1 -CompileOnly   # sama weryfikacja kompilacji

# Wydanie radia Thread RCP (2xOTA)
.\scripts\Build-C6-RcpOta.ps1 -Target esp32c6   # ESP32-C6 DevKitM
.\scripts\Build-C6-RcpOta.ps1 -Target esp32c5   # Seeed Studio XIAO ESP32-C5

# Testy panelu WWW na hoście
node .\scripts\Test-WebUI.cjs
node .\scripts\Test-GatewayPanel.cjs
```
