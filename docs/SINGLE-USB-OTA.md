# Matter2Supla — Zdalna aktualizacja radia Thread (C6 / XIAO) przez S3 (UART1 2×OTA)

> Aktualne wersje i gotowe pliki: [README.md](../README.md) oraz [GitHub Releases](../../releases). Od wersji **`0.3.9`** (32 urz.) i **`0.4.7`** (64 urz.) zdalne OTA radia jest **włączone domyślnie** w każdym wydaniu S3 (nie ma już osobnego wariantu `-singleusb`).

**Pełna zdalna aktualizacja obu płytek (ESP32-S3 oraz radia ESP32-C6 / XIAO ESP32-C6 / XIAO ESP32-C5) z panelu WWW bramki po samych liniach UART1 — bez dodatkowych przewodów `EN`/`BOOT`!**

---

## 1. Połączenie sprzętowe

Obsługiwane są oba warianty montażu (szczegóły i schemat graficzny: [INSTRUKCJA-WGRYWANIA.md](INSTRUKCJA-WGRYWANIA.md#3-pierwsza-instalacja-na-czystych-płytkach-krok-po-kroku)):
1. **ESP32-C6 DevKitM (4 MB / N8 8 MB) kablem USB-C ↔ USB-C:** krótki kabel danych (D+/D-) między gniazdami natywnymi obu płytek; przy jednym zasilaczu (podpiętym do portu `COM`/`UART` na S3) wymagana jest zwarta zworka **`USB-OTG`** na spodzie S3.
2. **Seeed Studio XIAO ESP32-C6 / XIAO ESP32-C5 przez wtyk USB-C do lutowania (lub piny `D6`/`D7`):** 4 przewody (`5Vin`, `GND`, `GPIO19`, `GPIO20`); przy jednym zasilaczu wymagana jest zwarta zworka **`IN-OUT`** na S3.
3. **Zasada bezpieczeństwa:** **nigdy nie łącz linii `5V` między płytkami, jeśli obie mają podpięte własne kable USB.** Przy podpięciu przewodami do `GPIO19`/`GPIO20` pozostaw natywne gniazdo `USB-OTG` na S3 wolne.

---

## 2. Jak działa zdalna aktualizacja radia po UART1 (`2×OTA` + Rollback)

### Tablica partycji radia (`firmware/c6-rcp-ota/partitions.csv`, działa na 4 MB i 8 MB Flash)
| Partycja | Offset | Rozmiar | Rola |
|---|---|---|---|
| `nvs` | `0x9000` | `24 KB` | Pamięć nieulotna |
| `phy_init` | `0xf000` | `4 KB` | Kalibracja RF |
| `otadata` | `0x10000` | `8 KB` | Wybór aktywnego slotu OTA + stan `PENDING_VERIFY` |
| `ota_0` | `0x20000` | `1536 KB` | Pierwszy slot aplikacji RCP (~260–280 KB zajęte) |
| `ota_1` | `0x1A0000` | `1536 KB` | Drugi slot aplikacji RCP (dla zdalnego OTA i rollbacku) |

### Przebieg zdalnej aktualizacji radia z panelu WWW S3
1. W zakładce **OTA i kopie** w panelu WWW wybierasz podpisany pakiet **`Matter2Supla-RCP-*-OTA.m2s`** dopasowany do Twojej płytki i klikasz przycisk **Aktualizuj radio C6** (`POST /api/gateway/update-rcp`).
2. **S3 weryfikuje podpis ECDSA P-256, nagłówek `M2SRCP1` (`chip=13` dla ESP32-C6 lub `chip=23` dla ESP32-C5) i sumę SHA-256**, zapisuje obraz w partycji buforowej **`rcp_fw` (600 KB)** ze stanem `PENDING` i wykonuje restart S3.
3. **Na starcie S3 (przed uruchomieniem OpenThread/Matter):**
   - `gateway::apply_pending_rcp_update()` otwiera `UART1 (TX19/RX20 @ 2 Mb/s)` (limit transferu 45 s).
   - S3 wysyła ramkę HDLC **Spinel `CMD_RESET(SPINEL_RESET_PLATFORM)`** → działające radio wykonuje `esp_restart()`.
   - Po restarcie radio wchodzi w **750 ms okno startowe OTA** (`rcp_uart_ota_boot_window()`, przy zwykłym starcie zamykane natychmiast po pierwszym bajcie Spinel `0x7E`).
   - S3 puka ramką `M2SO / RCP_PKT_KNOCK`, radio odpowiada `RCP_PKT_READY` (z numerem aktualnego `build` i slotu — odrzucając downgrade `<= current_build`), a S3 przesyła obraz blokami po `1024 B` z kontrolą **CRC32** (~**2,3 s** dla ~267 KB, potwierdzone na sprzęcie).
   - Radio zapisuje obraz do nieaktywnego slotu `ota_0`/`ota_1`, sprawdza pełne **SHA-256** oraz zgodność chipa w `esp_ota_end()`, ustawia nowy slot startowy i restartuje się.
4. **Automatyczna weryfikacja i Rollback (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y`):**
   - S3 zapisuje stan `verifying` **przed** wysłaniem `COMMIT`, a po starcie OpenThread odczytuje rzeczywisty string wersji z radia po Spinelu (`m2s-rcp:<build>:<slot>:<health>`, np. `m2s-rcp:10102:1:v`).
   - Radio zatwierdza nowy slot (`esp_ota_mark_app_valid_cancel_rollback() == ESP_OK`) dopiero po **30 sekundach** ciągłej aktywnej pracy łącza `otLinkRawIsEnabled()`.
   - Jeśli nowy obraz się zawiesi lub nie uruchomi łącza — bootloader radia **samoczynnie wraca do poprzedniego slotu**, a S3 raportuje w `/api/gateway/diagnostics` (`s3_c6.rcp_ota_status`): `confirmed:<build>:ota_<slot>`, `rolled_back:<build>` albo `failed...`.

---

## 3. Jednorazowe przygotowanie przed montażem

1. **Jednorazowo po USB z komputera wgraj na radio pełny obraz `2×OTA` pod `0x0`** (właściwy plik dla Twojej płytki z [INSTRUKCJA-WGRYWANIA.md](INSTRUKCJA-WGRYWANIA.md#3-pierwsza-instalacja-na-czystych-płytkach-krok-po-kroku), np. `Matter2Supla-RCP-C6-4MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` lub `Matter2Supla-RCP-C6-XIAO-USB-1.1.2-c6-ota-FULL-FLASH-0x0.bin`).
2. **Wgraj na ESP32-S3 firmware `0.3.9` lub `0.4.7`** (po USB `*-FULL-FLASH-0x0.bin` na czystą płytkę albo przez OTA `*-OTA.m2s` na działającą bramkę).
3. **Od tej chwili każdą kolejną aktualizację S3 (`M2SOTA3`) i radia (`M2SRCP1`) wykonujesz zdalnie z panelu WWW.**

---

## 4. Pliki źródłowe w repozytorium
- `firmware/c6-rcp-ota/` — źródła radia Thread RCP `2×OTA` (6 profili płytkowych: `c6-4mb`, `c6-8mb`, `xiao-c6-usb`, `xiao-c6`, `xiao-c5-usb`, `xiao-c5`).
- `firmware/rcp-ota-common/rcp_uart_ota_proto.h` — wspólny nagłówek protokołu UART1 OTA dla S3 i radia.
- `firmware/controller/main/rcp_uart_ota_host.cpp` — host OTA po stronie S3 (`CONFIG_M2S_SINGLE_USB_RCP_OTA=y`, zawsze włączone).
- `scripts/Build-C6-RcpOta.ps1`, `scripts/Build-RcpUpdate.py` (radio) oraz `scripts/Build-Release.ps1` (S3).
