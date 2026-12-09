# Matter2Supla

Mostek **Matter (Thread / Wi-Fi / LAN) → SUPLA Cloud + MQTT (Home Assistant Discovery)** dla tandemu **ESP32-S3 N16R8 + radio Thread RCP (ESP32-C6 / Seeed Studio XIAO ESP32-C6 / XIAO ESP32-C5)** oraz natywna aplikacja Android **Matter2Supla Finder**.

---

## Szybki start w 5 krokach

1. **Przygotuj komputer i sprawdź płytkę S3:** zainstaluj `esptool` (lub użyj przeglądarkowego [esptool-js](https://espressif.github.io/esptool-js/)) i sprawdź `flash-id` — wymagane `16MB Flash` + `8MB PSRAM` ([sekcja 0 i 1](docs/INSTRUKCJA-WGRYWANIA.md#0-przygotowanie-komputera)).
2. **Pobierz 2 pliki z [Releases](../../releases):** `*-FULL-FLASH-0x0.bin` dla **ESP32-S3** (`v0.3.19`) oraz `*-FULL-FLASH-0x0.bin` dla **Twojej płytki radiowej** z tabeli poniżej.
3. **Wgraj najpierw radio, potem S3** pod adres **`0x0`** (każdą płytkę osobno; [sekcja 3](docs/INSTRUKCJA-WGRYWANIA.md#3-pierwsza-instalacja-na-czystych-płytkach-krok-po-kroku)).
4. **Połącz płytki** według jednego z 3 schematów obrazkowych dla swojego wariantu ([sekcja 3 pkt 6](docs/INSTRUKCJA-WGRYWANIA.md#3-pierwsza-instalacja-na-czystych-płytkach-krok-po-kroku)).
5. **Skonfiguruj bramkę:** połącz się z Wi-Fi **`Matter-GW-XXXX`** (w ciągu 15 min od startu) → otwórz **`https://192.168.4.1`** → zaloguj się hasłem **`admin`** → ustaw własne hasło i połącz z domowym Wi-Fi 2,4 GHz ([sekcja 4](docs/INSTRUKCJA-WGRYWANIA.md#4-pierwsze-uruchomienie)).

---

## Najważniejsze możliwości

- **Obsługa urządzeń Matter:** Matter over Thread, Matter over Wi-Fi oraz urządzeń już obecnych w LAN (Multi-Admin) — przekaźniki, gniazdka z pomiarem energii, czujniki temperatury/wilgotności, kontaktrony, czujniki ruchu i baterii.
- **Integracja z SUPLA Cloud + opcjonalne MQTT / Home Assistant Discovery:** natywne kanały SUPLA, lokalny panel HTTPS z logowaniem i szyfrowaną kopią zapasową NVS.
- **Niezależny start Wi-Fi bez radia (od `0.3.9` / `0.4.7`):** bramka uruchamia sieć konfiguracyjną `Matter-GW-XXXX` i panel WWW nawet wtedy, gdy radio C6/C5 nie jest jeszcze podpięte; po podłączeniu radia OpenThread wstaje automatycznie bez restartu S3.
- **Wbudowane zdalne OTA radia (od `0.3.9` / `0.4.7`):** jeden uniwersalny obraz S3 obsługuje zarówno aktualizacje po USB, jak i zdalne aktualizacje radia Thread (`2×OTA`, z automatycznym rollbackiem) jednym kliknięciem z panelu WWW.
- **Aktualizacje firmware urządzeń Matter z CSA DCL (od `0.3.10` / `0.4.8`):** bezpośredni przycisk **Firmware OTA** przy urządzeniu (bez skanowania klastrów), natychmiastowe wykrywanie aktualnego firmware oraz podgląd postępu przesyłania na żywo (zweryfikowane sprzętowo na IKEA GRILLPLATS `1.4.6 → 1.4.12`).
- **Odświeżony panel urządzeń, Lokalizuj, Podmiana i Mapa sieci Thread (od `0.3.11` / `0.4.9`):** pasek podsumowania i filtry, podgląd statusu i telemetrii na zwiniętych kafelkach, przycisk **Lokalizuj** (mruganie LED 10 s), **Podmiana urządzenia** w te same kanały SUPLA (bez utraty historii i harmonogramów) oraz interaktywna **Mapa sieci Thread** w Diagnostyce (na żądanie).

---

## Którą wersję ESP32-S3 wgrać?

> **Nowa instalacja (rekomendacja):** wgraj **S3 `v0.3.19`** + odpowiedni obraz radia `2×OTA` z tabeli poniżej (działa nawet bez podłączonego radia na starcie, obsługuje zdalne OTA radia, OTA urządzeń Matter, panel kart urządzeń v4 Bento, pełny opcjonalny układ **Bento v6** w Ustawieniach — kafelki KPI z paskami w Diagnostyce, 3 karty trybu parowania, kafelki wersji S3/C6 w OTA, 2-kolumnowe MQTT/HA — nowoczesny wybór plików, pasek postępu OTA, Lokalizuj, podmianę urządzeń i mapę Thread). **`v0.3.5`** zostaw tylko wtedy, gdy już ją masz i działa — wymaga podłączonego radia przy każdym starcie. **`v0.4.17`** wybierz wyłącznie, jeśli planujesz powyżej 32 urządzeń Matter.

| Status | Wersja | Plik ESP32-S3 (`0x0` na czystą płytkę) | Dla kogo? |
|---|---|---|---|
| **STABILNA (Latest)** | **`v0.3.5`** (32 urz., test ciągły ~72 h PASS) | `Matter2Supla-0.3.5-S3-N16R8-FULL-FLASH-0x0.bin` | Codzienna, długotrwale sprawdzona praca. Wymaga sprawnego radia C6 już przy starcie. |
| **KANDYDAT STABILNY (32 urz.)** | **`v0.3.19`** *(Pre-release)* | `Matter2Supla-0.3.19-S3-N16R8-FULL-FLASH-0x0.bin` | **Zalecana do nowych instalacji testowych (do 32 urządzeń):** baza `0.3.5` + start bez radia + OTA radia C6/C5 + OTA urządzeń Matter (CSA DCL) + panel kart urządzeń v4 Bento + pełny opcjonalny układ **Bento v6** w Ustawieniach (kafelki KPI z paskami w Diagnostyce, 3 karty trybu parowania, kafelki wersji S3/C6 w OTA, 2-kolumnowe MQTT/HA) + `Lokalizuj` i Mapa sieci Thread. |
| **BETA (64 urz.)** | **`v0.4.17`** *(Pre-release)* | `Matter2Supla-0.4.17-S3-N16R8-FULL-FLASH-0x0.bin` | Wyłącznie do testów dużych instalacji (**33–64 urządzenia**, `registry_v2`). Zawiera wszystkie funkcje `0.3.19` (+ osobny build eksperymentalny dla płytki **ESP-Thread-BR / WRL-25497** `N8R2 + H2`). |

## Który obraz radia Thread (RCP) wybrać?

Wszystkie poniższe obrazy radia `2×OTA` są dołączone do wydań **`v0.3.19`** i **`v0.4.17`** (w `v0.3.5` użyj `Matter2Supla-C6-4MB-FACTORY.bin` lub `8MB`).
- **`RCP-C6-4MB-...`** = **ESP32-C6 4 MB**; **`RCP-C6-8MB-...`** = **ESP32-C6 N8 8 MB**.
- **Nazwa z `XIAO-USB`** = podłączenie przez **wtyk USB-C wpięty w XIAO** (jak w obudowie SUPLA, bez lutowania pinów XIAO).
- **Nazwa `XIAO` (bez `-USB`)** = podłączenie przewodami bezpośrednio do **bocznych goldpinów `D6`/`D7`** na XIAO.

| Płytka radiowa | Sposób podłączenia do S3 (`GPIO19`/`20`) | Plik na czystą płytkę (`0x0`) | Aktualizacja z panelu S3 | Status testu |
|---|---|---|---|---|
| **ESP32-C6 DevKitM-1 (4 MB)** | Kabel USB-C ↔ USB-C lub piny `12`/`13` | `Matter2Supla-RCP-C6-4MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` | `*-RCP-C6-4MB-1.1.2-c6-ota-OTA.m2s` | **PASS na sprzęcie** (`m2s-rcp:10102:1:v`) |
| **ESP32-C6 N8 (8 MB)** | Kabel USB-C ↔ USB-C lub piny `12`/`13` | `Matter2Supla-RCP-C6-8MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` | `*-RCP-C6-8MB-1.1.2-c6-ota-OTA.m2s` | Do testu na sprzęcie |
| **Seeed Studio XIAO ESP32-C6** *(zalecane)* | **Wtyk USB-C do lutowania** (`D-`/`D+`, obudowa SUPLA) | `Matter2Supla-RCP-C6-XIAO-USB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` | `*-RCP-C6-XIAO-USB-1.1.2-c6-ota-OTA.m2s` | Do testu na sprzęcie |
| **Seeed Studio XIAO ESP32-C6** | Goldpiny krawędziowe `D6` (TX) / `D7` (RX) | `Matter2Supla-RCP-C6-XIAO-1.1.2-c6-ota-FULL-FLASH-0x0.bin` | `*-RCP-C6-XIAO-1.1.2-c6-ota-OTA.m2s` | Do testu na sprzęcie |
| **Seeed Studio XIAO ESP32-C5** *(8 MB, u.FL)* | **Wtyk USB-C do lutowania** (`D-`/`D+`) | `Matter2Supla-RCP-C5-XIAO-USB-1.1.2-c5-xiao-FULL-FLASH-0x0.bin` | `*-RCP-C5-XIAO-USB-1.1.2-c5-xiao-OTA.m2s` | Do testu na sprzęcie |
| **Seeed Studio XIAO ESP32-C5** *(8 MB, u.FL)* | Goldpiny krawędziowe `D6` (TX) / `D7` (RX) | `Matter2Supla-RCP-C5-XIAO-1.1.2-c5-xiao-FULL-FLASH-0x0.bin` | `*-RCP-C5-XIAO-1.1.2-c5-xiao-OTA.m2s` | Do testu na sprzęcie |

> **Wymagania sprzętowe:** wyłącznie **ESP32-S3 N16R8** (`16 MB Flash` + `8 MB Octal PSRAM`). Na czystą płytkę wgrywa się zawsze plik `*-FULL-FLASH-0x0.bin` pod adres **`0x0`**. Szczegółowy schemat podłączenia (w tym zworki `IN-OUT` / `USB-OTG`) i instrukcja krok po kroku znajdują się w [docs/INSTRUKCJA-WGRYWANIA.md](docs/INSTRUKCJA-WGRYWANIA.md).

---

## Instrukcje (zacznij tutaj)

- **[Gotowe pliki do pobrania (GitHub Releases)](../../releases)** — stabilna `v0.3.5` (Latest) + aplikacja Android Finder oraz najnowsze wydania testowe `v0.3.15` i `v0.4.13`
- **[Instrukcja wgrywania firmware, schematy podłączeń i odzyskiwanie (OTA / USB / Rollback)](docs/INSTRUKCJA-WGRYWANIA.md)**
- **[Instrukcja dodawania i obsługi urządzeń Matter (parowanie, Firmware OTA, podmiana, mapa Thread)](docs/INSTRUKCJA-DODAWANIA-URZADZEN.md)**
- **[Architektura zdalnego OTA radia RCP po UART1](docs/SINGLE-USB-OTA.md)**

---

## Układ repozytorium

| Ścieżka / gałąź | Zawartość |
|---|---|
| **[`firmware/controller/`](firmware/controller/)** (gałąź `main`) | **Firmware ESP32-S3 (`0.4.13`, 64 urządzenia).** Uniwersalny obraz z włączonym zdalnym OTA radia C6/C5 (`CONFIG_M2S_SINGLE_USB_RCP_OTA=y`), niezależnym startem Wi-Fi bez radia, OTA urządzeń Matter (CSA DCL), panelem kart urządzeń v4 Bento, `Lokalizuj`, podmianą urządzeń i mapą sieci Thread. |
| Gałęzie **`release/0.3.5`** / **`release/0.3.15`** | **Gałąź konserwatywna ESP32-S3 (32 urządzenia):** `v0.3.5` (Latest, test ciągły ~72 h) oraz `v0.3.15` (Pre-release: pełny zestaw funkcji z `0.4.13` na lekkiej bazie 32-urządzeniowej). |
| **[`firmware/c6-rcp-ota/`](firmware/c6-rcp-ota/)** | **Firmware radia Thread RCP (`2×OTA`)** dla 6 profili płytkowych (`c6-4mb`, `c6-8mb`, `xiao-c6-usb`, `xiao-c6`, `xiao-c5-usb`, `xiao-c5`), z weryfikacją Spinel (`m2s-rcp:<build>:<slot>:<health>`), gaszeniem WS2812 na DevKitM i sterowaniem przełącznikiem anteny RF na XIAO C6. |
| **[`android-app/`](android-app/)** | **Aplikacja Android (`Matter2Supla Finder`)** — skaner QR na żywo (CameraX + ZXing), wykrywanie bramki w LAN, sterowanie przekaźnikami i telemetria. |
| **[`scripts/`](scripts/)** | Skrypty budowania i podpisywania (`Build-Release.ps1`, `Build-Update.py`, `Build-C6-RcpOta.ps1`, `Build-RcpUpdate.py`) oraz testy panelu WWW (`Test-WebUI.cjs`, `Test-GatewayPanel.cjs`). |
| **[`docs/`](docs/)** | Instrukcje wgrywania, schematy podłączeń (`docs/images/schemat-s3-xiao.png`), parowanie urządzeń i opis OTA radia. |

---

## Samodzielna kompilacja i testy (Windows + ESP-IDF 6.0)

```powershell
# Wydanie ESP32-S3 (build → podpis ECDSA → SHA-256 → manifest.json → RELEASE-NOTES.md)
.\scripts\Build-Release.ps1 -SigningKey .\private\update-signing-key.pem
.\scripts\Build-Release.ps1 -CompileOnly   # sama weryfikacja kompilacji

# Wydanie radia Thread RCP (2xOTA) — wybierz profil przez -Board:
.\scripts\Build-C6-RcpOta.ps1 -Board c6-4mb       # ESP32-C6 DevKitM-1 (4 MB)
.\scripts\Build-C6-RcpOta.ps1 -Board c6-8mb       # ESP32-C6 N8 (8 MB)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c6-usb  # Seeed Studio XIAO ESP32-C6 (wtyk USB-C)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c6      # Seeed Studio XIAO ESP32-C6 (piny D6/D7)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c5-usb  # Seeed Studio XIAO ESP32-C5 (wtyk USB-C)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c5      # Seeed Studio XIAO ESP32-C5 (piny D6/D7)

# Testy panelu WWW na hoście
node .\scripts\Test-WebUI.cjs
node .\scripts\Test-GatewayPanel.cjs
```
