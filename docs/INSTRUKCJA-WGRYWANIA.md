# Instrukcja wgrywania firmware i odzyskiwania bramki

## 0. Przygotowanie komputera

Możesz wgrać pliki `*-FULL-FLASH-0x0.bin` na dwa sposoby:

- **Prostsza droga bez instalacji (Chrome lub Edge):** użyj przeglądarkowego programatora Espressif **[esptool-js](https://espressif.github.io/esptool-js/)** — podłącz płytkę, kliknij *Connect*, wybierz port COM, wpisz adres **`0x0`**, wskaż plik `*-FULL-FLASH-0x0.bin` i kliknij *Program*.
- **Z linii poleceń (`esptool`, komendy podane w krokach poniżej):**
  1. Zainstaluj **Python 3** (na Windows zaznacz *„Add python.exe to PATH”*).
  2. Zainstaluj programator w terminalu / PowerShellu:
     ```powershell
     pip install esptool
     ```
- **Numer portu COM i sterowniki (Windows):** po podpięciu płytki kablem z transmisją danych otwórz **Menedżer urządzeń → Porty (COM i LPT)** i odczytaj przypisany numer portu (np. `COM7`, `COM8`). Jeśli płytka pojawia się jako nieznane urządzenie, zainstaluj sterownik dla mostka USB-UART na płytce: **CH343** (klony YD-ESP32-S3 / C6) lub **CP210x** (oryginalne Espressif DevKit). Płytki Seeed Studio XIAO (natywne USB) nie wymagają osobnego sterownika w Windows 10/11.

---

## 1. Wymagania sprzętowe i sprawdzenie płytek

- **ESP32-S3:** wyłącznie moduł **ESP32-S3 N16R8** (`16 MB Flash` + `8 MB Octal PSRAM`). Płytki `N8R2`, `N16R2`, `N8R8` lub bez PSRAM nie wystartują lub wpadną w pętlę restartów.
- **ESP32-C6:** `4 MB` lub `8 MB Flash` (np. ESP32-C6-DevKitM-1 = `4 MB`).
- **Kabel S3 ↔ C6:** kabel **USB-C z liniami danych (D+/D-)** (zwykły kabel „tylko do ładowania” nie zadziała) albo 3 przewody (TX/RX/GND).

Sprawdzenie posiadanych płytek przed wgraniem (podłącz każdą osobno przez gniazdo **UART/COM**):

```powershell
python -m esptool --chip esp32s3 --port COM8 flash-id
python -m esptool --chip esp32c6 --port COM7 flash-id
```

Dla **ESP32-S3** wynik musi zawierać: `Detected flash size: 16MB` oraz `Embedded PSRAM 8MB`.

---

## 2. Jakie pliki są dostępne i którą wersję wybrać?

| Typ pliku | Kiedy używać | Czy kasuje ustawienia / urządzenia? |
|---|---|---|
| `*-OTA.m2s` | **Zwykła aktualizacja przez panel WWW** (*OTA i kopie*) | **Nie** — zachowuje NVS, Wi-Fi, Thread, SUPLA i urządzenia; ma automatyczny rollback |
| `*-APP.bin` | Wgranie samej aplikacji przez **USB (`esptool`)** pod adres konkretnego slotu (`ota_0` `0x4b0000`, `ota_1` `0x8b0000` lub `factory` `0x10000`) | **Nie** — nie rusza tablicy partycji ani NVS |
| `*-FULL-FLASH-0x0.bin` | **Wyłącznie na nową / czystą płytkę** (od adresu `0x0`: bootloader + tablica partycji + `otadata` + aplikacja w `factory`) | **Tak** (nadpisuje cały flash od `0x0`) |

| Status | Wydanie | Plik ESP32-S3 (`0x0` na czystą płytkę) | Plik radia (`0x0` na czystą płytkę) | Uwagi |
|---|---|---|---|---|
| **STABILNA** | **`0.3.5`** (32 urz., test ~72 h PASS) | `Matter2Supla-0.3.5-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-C6-4MB-FACTORY.bin` *(lub `8MB`)* | Zalecana do codziennej pracy. Wymaga sprawnego połączenia S3↔C6 już przy starcie. |
| **KANDYDAT STABILNY** | **`0.3.9`** (32 urz., baza `0.3.5`) | `Matter2Supla-0.3.9-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-RCP-C6-4MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` *(lub inny wariant z [tabeli radia w README](../README.md#który-obraz-radia-thread-rcp-wybrać))* | Jeden uniwersalny soft 32 urz.: Wi-Fi i panel startują bez C6, hotplug C6 bez restartu S3, wbudowane zdalne OTA radia C6/C5 z panelu WWW. |
| **BETA DO TESTÓW** | **`0.4.7`** (64 urz. + OTA C6/C5) | `Matter2Supla-0.4.7-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-RCP-C6-4MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin` *(lub inny wariant z [tabeli radia w README](../README.md#który-obraz-radia-thread-rcp-wybrać))* | Skalowanie do 64 urządzeń + wbudowane zdalne OTA radia C6/C5 + niezależny start Wi-Fi bez C6 *(w trakcie testów)*. |

---

## 3. Pierwsza instalacja na czystych płytkach (krok po kroku)

1. **Rozłącz płytki.** Podłącz do komputera **samą płytkę radiową**: DevKit ESP32-C6 przez gniazdo **UART/COM**, albo **Seeed Studio XIAO ESP32-C6 / XIAO ESP32-C5** przez **USB-C**.
2. Jeśli płytka była wcześniej używana w innym projekcie, wyczyść jej flash (reguła: `--chip` = układ na płytce radia: `esp32c6` lub `esp32c5`):
   ```powershell
   # Dla ESP32-C6 (DevKit 4 MB / 8 MB oraz XIAO ESP32-C6):
   python -m esptool --chip esp32c6 --port COM7 erase-flash

   # Dla Seeed Studio XIAO ESP32-C5:
   python -m esptool --chip esp32c5 --port COM7 erase-flash
   ```
3. Wgraj firmware radia pod adres `0x0`:
   ```powershell
   # ESP32-C6 4 MB (DevKitM-1, 2xOTA + gaszenie WS2812 + zdalne OTA z S3):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-RCP-C6-4MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin

   # ESP32-C6 N8 8 MB (DevKitM / DevKitC-1 N8, 2xOTA + gaszenie WS2812):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-RCP-C6-8MB-1.1.2-c6-ota-FULL-FLASH-0x0.bin

   # Seeed Studio XIAO ESP32-C6 (4 MB, 2xOTA, piny D6/D7, przełącznik RF GPIO3/14):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-RCP-C6-XIAO-1.1.2-c6-ota-FULL-FLASH-0x0.bin

   # Seeed Studio XIAO ESP32-C6 przez wtyk USB-C do lutowania (jak w obudowie SUPLA, RX12/TX13 + RF GPIO3/14):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-RCP-C6-XIAO-USB-1.1.2-c6-ota-FULL-FLASH-0x0.bin

   # Seeed Studio XIAO ESP32-C5 przez wtyk USB-C do lutowania (8 MB, 2xOTA, RX13/TX14, antena u.FL):
   python -m esptool --chip esp32c5 --port COM7 write-flash 0x0 Matter2Supla-RCP-C5-XIAO-USB-1.1.2-c5-xiao-FULL-FLASH-0x0.bin

   # Seeed Studio XIAO ESP32-C5 po goldpinach D6/D7 (8 MB, 2xOTA, antena u.FL):
   python -m esptool --chip esp32c5 --port COM7 write-flash 0x0 Matter2Supla-RCP-C5-XIAO-1.1.2-c5-xiao-FULL-FLASH-0x0.bin

   # Klasyczne ESP32-C6 (tylko 0.3.5 / bez OTA z panelu S3):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-C6-4MB-FACTORY.bin
   ```
4. **Odłącz radio.** Podłącz do komputera **samą płytkę ESP32-S3 N16R8** przez jej gniazdo **UART/COM**. Jeśli była używana wcześniej, wyczyść flash (`erase-flash`), a następnie wgraj pełny obraz S3 pod `0x0`:
   ```powershell
   python -m esptool --chip esp32s3 --port COM8 erase-flash
   python -m esptool --chip esp32s3 --port COM8 write-flash 0x0 Matter2Supla-<wersja>-S3-N16R8-FULL-FLASH-0x0.bin
   ```
5. **Gdy programator nie widzi płytki / ponowne wgrywanie XIAO (`*-XIAO-USB-*`):**
   - **DevKity ESP32-S3 / ESP32-C6:** po wgraniu firmware natywne gniazdo `USB` przestaje być portem COM dla komputera (obsługuje `UART1` między płytkami) — do ponownego wgrywania i podglądu logów używaj zawsze gniazda **`UART/COM`**. Jeśli programator nie łapie płytki: przytrzymaj **BOOT**, naciśnij i puść **RST/EN**, puść **BOOT** i ponów `esptool`.
   - **Seeed Studio XIAO (`*-XIAO-USB-*`):** po wgraniu obrazu z dopiskiem `-USB` gniazdo USB-C na XIAO zostaje przełączone na komunikację UART z S3 (USB PHY wyłączone), więc po podpięciu do komputera port COM **nie pojawi się sam** — to normalne zachowanie, płytka nie jest uszkodzona. Aby ponownie wgrać XIAO po USB-C: **odłącz XIAO od S3, przytrzymaj przycisk BOOT, podepnij kabel USB-C do komputera, puść BOOT** (tryb pobierania z ROM działa zawsze) i uruchom `esptool … write-flash 0x0 …`. Zwykłe aktualizacje radia po pierwszym wgraniu wykonuj już z panelu S3 (`*-OTA.m2s`), bez podpinania XIAO do komputera.
6. **Połącz płytki S3 ↔ radio (wybierz odpowiedni schemat dla swoich płytek):**

   #### Wariant 1 — Zwykłe DevKity: ESP32-S3 N16R8 + ESP32-C6 DevKit (M-1 / C-1, 4 MB lub N8 8 MB)
   Kabel **USB-C ↔ USB-C z liniami danych (D+/D-)** wpięty w **natywne gniazda USB** obu płytek (nie w `UART/COM`), w trybie **Single-USB** (1 zasilacz, zwarta zworka `USB-OTG`) lub **2 osobne zasilania** (bez lutowania). Schemat dotyczy zarówno **ESP32-C6-DevKitM-1**, jak i **ESP32-C6-DevKitC-1** (oba modele mają ten sam układ gniazd `UART` i `USB`):

![Schemat podłączenia ESP32-S3 N16R8 z ESP32-C6 DevKit M-1 / C-1 (Single-USB i 2 zasilacze)](images/schemat-s3-devkit-c6.png)

   #### Wariant 2 — Seeed Studio XIAO ESP32-C6 / XIAO ESP32-C5 przez wtyk USB-C do lutowania (obudowa SUPLA)
   Zalecane dla XIAO — bez lutowania na bocznych pinach XIAO (obrazy `*-XIAO-USB-*`):

![Schemat podłączenia ESP32-S3 N16R8 z Seeed Studio XIAO ESP32-C6 / ESP32-C5 przez wtyk USB-C](images/schemat-s3-xiao.png)

| Pad wtyku USB-C (XIAO) | Pin ESP32-S3 N16R8 | XIAO ESP32-C6 | XIAO ESP32-C5 | Uwagi |
|---|---|---|---|---|
| **`V` (czerwony)** | **`5Vin`** | zasilanie 5 V | zasilanie 5 V | Zewrzyj zworki **`IN-OUT`** oraz **`USB-OTG`** na S3. **Nie łącz przy dwóch osobnych kablach USB.** |
| **`G` (czarny)** | **`GND`** | masa | masa | Wspólna masa. |
| **`D-` (niebieski)** | **`19`** (`GPIO19` TX) | `GPIO12` (RX) | `GPIO13` (RX) | Linia danych S3 → XIAO (`UART1 2 Mb/s`, obrazy `*-XIAO-USB-*`). |
| **`D+` (zielony)** | **`20`** (`GPIO20` RX) | `GPIO13` (TX) | `GPIO14` (TX) | Linia danych XIAO → S3 (`UART1 2 Mb/s`). |

   #### Wariant 3 — Seeed Studio XIAO ESP32-C6 / XIAO ESP32-C5 po bocznych pinach `D6`/`D7` (bez wtyku USB-C)
   Dla osób, które wolą przylutować przewody bezpośrednio do bocznych pinów XIAO (obrazy `*-XIAO-*` bez `-USB`):

![Schemat podłączenia ESP32-S3 N16R8 z Seeed Studio XIAO ESP32-C6 / ESP32-C5 po pinach D6/D7](images/schemat-s3-xiao-piny.png)

   - **Anteny XIAO:**
     - **XIAO ESP32-C6** ma wbudowaną antenę ceramiczną (aktywną domyślnie przez `GPIO3=LOW`, `GPIO14=LOW`) oraz złącze u.FL.
     - **XIAO ESP32-C5** **nie ma anteny na płytce** — przed uruchomieniem zawsze wepnij antenę FPC / zewnętrzną w złącze **u.FL**!
   - **Uwaga na zworki `IN-OUT`, `USB-OTG`, port zasilania i inne płytki S3 N16R8:**
     - **Jakiej płytki dotyczą zdjęcia i zworki:** schematy i opis zworek `IN-OUT` (z przodu obok diody RGB) oraz `USB-OTG` (na spodzie) dotyczą popularnego klona **YD-ESP32-S3 N16R8 (VCC-GND Studio)** z dwoma gniazdami USB-C (lewe `USB`, prawe `COM`).
     - **Port zasilania S3 przy XIAO:** przy połączeniu S3 z XIAO ESP32-C6 lub XIAO ESP32-C5 **zasilacz 5 V wpinasz ZAWSZE w port `COM` (`UART`) na S3** (sprawdź nadruk na swojej płytce — nie kieruj się wyłącznie stroną lewą/prawą). Natywne gniazdo `USB` (`OTG`) jest połączone z pinami `GPIO19`/`GPIO20` i musi pozostać wolne!
     - **Zworki na YD-ESP32-S3:** przy połączeniu kablem USB-C ↔ USB-C (Single-USB) zewrzyj `USB-OTG`; przy zasilaniu XIAO z pinu `5Vin` na listwie S3 zewrzyj `IN-OUT` (oraz opcjonalnie `USB-OTG`). Zworka `RGB` dotyczy tylko diody WS2812 na S3 i nie musi być zwarta.
     - **Inne płytki ESP32-S3 N16R8 (np. oryginalny Espressif ESP32-S3-DevKitC-1, bez zworek `IN-OUT`/`USB-OTG`):** przed podłączeniem zasilania radia z pinu `5V`/`5Vin` (przy S3 zasilanym z `UART/COM`) **sprawdź multimetrem, czy na tym pinie pojawia się 5 V**. Jeśli nie ma tam napięcia (lub wolisz niczego nie lutować), zasil radio osobnym zasilaczem/kablem USB, a między płytkami połącz wyłącznie **wspólną masę (`GND`) oraz dwie linie danych (`GPIO19`/`GPIO20`)**.
     - **Zasada bezpieczeństwa:** **nigdy nie łącz przewodu `5V` między płytkami, gdy obie mają podpięte własne kable USB.**
   - **Kolejność w stabilnej `0.3.5`:** najpierw zepnij S3↔C6, potem zasil C6 (lub obie płytki naraz), na końcu S3. W `0.3.9` i `0.4.7` kolejność nie ma znaczenia.

---

## 4. Pierwsze uruchomienie

1. Po starcie S3 wystawia otwartą sieć konfiguracyjną **`Matter-GW-XXXX`** (4 ostatnie znaki MAC).
2. **Uwaga na czas:** AP konfiguracyjny wyłącza się automatycznie po **15 minutach od startu** (ze względów bezpieczeństwa). Jeśli przegapisz okno, naciśnij **RST** na S3, aby uruchomić je ponownie na 15 min.
3. Połącz się z `Matter-GW-XXXX` (na telefonie wyłącz na chwilę dane komórkowe LTE/5G albo wybierz „Pozostań połączony”) i otwórz ręcznie dokładnie: **`https://192.168.4.1`** (z `https://`).
4. Ostrzeżenie przeglądarki o samopodpisanym certyfikacie jest normalne (własny certyfikat bramki; jego odcisk SHA-256 wypisuje się w logu UART) — zaakceptuj (*Zaawansowane → Kontynuuj*).
5. Zaloguj się hasłem **`admin`** i ustaw własne hasło panelu (8–64 znaki ASCII bez spacji).
6. Wejdź w **Ustawienia → Sieć Wi-Fi**, wybierz/wpisz swoją domową sieć **2,4 GHz** i kliknij **Połącz**.
7. Po przejściu bramki na domowe Wi-Fi otwórz panel pod jej nowym adresem IP z routera (lub w aplikacji **Matter2Supla Finder**). W zakładce **Diagnostyka** sprawdź wersję S3 oraz status **Połączenie S3 ↔ C6**.

---

## 5. Gdy S3 „nic nie sieje” (brak sieci `Matter-GW-XXXX`)

1. Podłącz komputer **wyłącznie do gniazda UART/COM na S3** (natywne gniazdo USB S3 jest przełączone na UART1 do C6 i nie wysyła logów), otwórz monitor portu szeregowego na **`115200 8N1`** i naciśnij **RST**.
2. **`Failed to reset co-processor` / `Wait for response timeout` (w `0.3.5`):** radio nie odpowiada — sprawdź, czy na radiu jest wgrany właściwy plik dla danej płytki, czy kabel USB-C ma linie danych (D+/D-), czy nie są zamienione TX/RX oraz czy radio ma zasilanie. W **`0.3.9` i `0.4.7`** sieć `Matter-GW-XXXX` i panel HTTPS startują mimo braku radia, a po jego podłączeniu Thread rusza automatycznie bez restartu S3.
3. **Błędy PSRAM lub ciągły restart przed logami aplikacji:** użyta płytka S3 to nie `N16R8` (brak 8 MB Octal PSRAM lub inny flash niż 16 MB).
4. **Brak jakichkolwiek logów na UART:** sprawdź, czy na płytkę wgrano `*-FULL-FLASH-0x0.bin` pod `0x0` (a nie `*-APP.bin` pod `0x0`).
5. **Komputer nie widzi XIAO po wgraniu `*-XIAO-USB-*`:** to normalne — w profilu `-USB` gniazdo USB-C jest przełączone na UART do S3. Aby wejść w tryb ponownego wgrywania, odłącz XIAO od S3, **przytrzymaj BOOT, podłącz kabel USB-C do komputera i puść BOOT** (tryb ROM bootloader). Na co dzień radio aktualizujesz już z panelu WWW S3 (`*-OTA.m2s`).

---

## 6. Aktualizacja przez panel WWW (OTA — zalecana)

### 6.1. Aktualizacja bramki ESP32-S3
1. Zaloguj się do panelu bramki (`https://<IP-bramki>`), wejdź w **OTA i kopie** i najpierw pobierz **szyfrowaną kopię zapasową NVS**.
2. Wskaż podpisany plik `Matter2Supla-<wersja>-S3-N16R8-OTA.m2s` i kliknij **Aktualizuj S3**.
3. Po restarcie bramka uruchomi się z drugiego slotu OTA (`ota_0` ↔ `ota_1`) i automatycznie zatwierdzi nową wersję jako `VALID` po **90 s** (gdy działa Wi-Fi, SUPLA/Matter i radio) albo po **180 s** (gdy S3 i sieć są zdrowe, a radio nie odpowiada). Bez zatwierdzenia następuje automatyczny rollback po **600 s**.
4. **Blokada downgrade:** bramka odrzuca paczki `.m2s` z tym samym lub niższym numerem `FW_BUILD` niż obecnie działający (dotyczy również przebudowanych wydań z tym samym numerem buildu — wtedy wymagana jest aktualizacja kablem lub wyższy numer wersji).
5. **Przejście `0.4.x → 0.3.x`:** jeśli na `0.4.x` przekroczono 32 urządzenia, rejestr `registry_v2` nie zostanie odczytany przez `0.3.x`. Zawsze wykonaj kopię zapasową przed powrotem.
6. Po aktualizacji odśwież panel przeglądarki skrótem **`Ctrl+F5`**.

### 6.2. Zdalna aktualizacja radia Thread (C6 / XIAO) przez S3 (od `0.3.9` / `0.4.7`)
1. Wymaga jednorazowego wgrania po USB obrazu radia z układem **`2×OTA`** (`*-FULL-FLASH-0x0.bin` dla Twojej płytki).
2. W panelu bramki wejdź w **OTA i kopie**, wybierz podpisany plik `Matter2Supla-RCP-...-OTA.m2s` odpowiadający **Twojemu modelowi płytki i sposobowi podłączenia** i kliknij **Aktualizuj radio C6**.
3. S3 zapisze pakiet w buforze `rcp_fw`, zrestartuje się, prześle obraz do drugiego slotu radia po `UART1` (~2–3 s) i uruchomi radio z nowego slotu. Po 30 s poprawnej pracy Threada w zakładce **Diagnostyka** (oraz na **Pulpicie**) pojawi się potwierdzona wersja **`m2s-rcp:<build>:<slot>:v`** (np. `m2s-rcp:10102:1:v`). W razie błędu radio samoczynnie wraca do poprzedniego slotu.

---

## 7. Powrót do poprzedniej wersji (Rollback / `factory`)

- **Z panelu WWW:** zakładka *OTA i kopie* → przycisk **Powrót do poprzedniej wersji** (wymaga potwierdzenia `ROLLBACK`). Bramka przełączy się na drugi potwierdzony slot `ota_0`/`ota_1`, a jeśli ten nie jest `VALID` — na partycję `factory` (`0x10000`).
- **Uwaga o `factory`:** na nowej płytce wgranej z `*-FULL-FLASH-0x0.bin` w partycji `factory` znajduje się ta sama wersja co wgrana aplikacja (powrót do historycznej `0.3.2-beta4` dotyczy wyłącznie pierwotnej bramki autora).
- **Po kablu USB (`esptool`):** wgranie `*-APP.bin` pod adres aktywnego slotu (`0x4b0000` dla `ota_0`, `0x8b0000` dla `ota_1`, `0x10000` dla `factory`) nie rusza NVS (`0x9000`).

---

## 8. Samodzielna kompilacja ze źródeł (Windows + ESP-IDF 6.0)

```powershell
# Wydanie ESP32-S3 (wymaga własnego klucza prywatnego ECDSA P-256 przez -SigningKey)
.\scripts\Build-Release.ps1 -SigningKey .\private\update-signing-key.pem

# Sama weryfikacja kompilacji (bez klucza, bez tworzenia paczki i bez zużycia FW_BUILD)
.\scripts\Build-Release.ps1 -CompileOnly

# Radio Thread RCP (2xOTA) — wybierz profil płytki:
.\scripts\Build-C6-RcpOta.ps1 -Board c6-4mb       # ESP32-C6 DevKitM-1 (4 MB)
.\scripts\Build-C6-RcpOta.ps1 -Board c6-8mb       # ESP32-C6 N8 (8 MB)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c6-usb  # Seeed Studio XIAO ESP32-C6 (wtyk USB-C)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c6      # Seeed Studio XIAO ESP32-C6 (piny D6/D7)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c5-usb  # Seeed Studio XIAO ESP32-C5 (wtyk USB-C)
.\scripts\Build-C6-RcpOta.ps1 -Board xiao-c5      # Seeed Studio XIAO ESP32-C5 (piny D6/D7)
```

- Parametr `-SigningKey` domyślnie wskazuje `private/update-signing-key.pem` (plik lokalny, wykluczony z Git).
- **Własny klucz podpisujący:** pakiety `.m2s` podpisane własnym kluczem nie przejdą weryfikacji OTA na bramce z wbudowanym kluczem publicznym autora (`firmware/controller/main/update_public_key.pem`). Aby używać własnego klucza, podmień `update_public_key.pem` na odpowiadający klucz publiczny i wgraj pierwszą wersję kablem USB.
- Gotowe paczki trafiają do `build-artifacts/<wersja>-b<build>/` (poza Git).
