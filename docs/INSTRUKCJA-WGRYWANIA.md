# Instrukcja wgrywania firmware i odzyskiwania bramki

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

| Status | Wydanie | Plik ESP32-S3 (`0x0` na czystą płytkę) | Plik ESP32-C6 (`0x0` na czystą płytkę) | Uwagi |
|---|---|---|---|---|
| **STABILNA** | **`0.3.5`** (32 urz., test ~72 h PASS) | `Matter2Supla-0.3.5-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-C6-4MB-FACTORY.bin` *(lub `8MB`)* | Zalecana do codziennej pracy. Wymaga sprawnego połączenia S3↔C6 już przy starcie. |
| **KANDYDAT STABILNY** | **`0.3.6`** (32 urz., baza `0.3.5`) | `Matter2Supla-0.3.6-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-C6-4MB-FACTORY.bin` *(lub `8MB`)* | Wszystko ze stabilnej `0.3.5` + Wi-Fi (`Matter-GW-XXXX`) i panel HTTPS startują nawet bez podłączonego C6; automatyczny powrót Thread po podłączeniu C6 bez restartu S3 *(w trakcie testów)*. |
| **BETA DO TESTÓW** | **`0.4.5` standard** (64 urz.) | `Matter2Supla-0.4.5-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-C6-4MB-FACTORY.bin` *(lub `1.1.1-c6-ota`)* | Skalowanie do 64 urządzeń + niezależny start Wi-Fi/panelu bez C6 *(w trakcie testów)*. |
| **BETA DO TESTÓW** | **`0.4.5-singleusb`** (64 urz. + OTA C6) | `Matter2Supla-0.4.5-singleusb-S3-N16R8-FULL-FLASH-0x0.bin` | `Matter2Supla-RCP-C6-1.1.1-c6-ota-FULL-FLASH-0x0.bin` *(później `*-OTA.m2s`)* | Zdalne OTA radia C6 po jednym kablu USB-C ↔ USB-C ([SINGLE-USB-OTA.md](SINGLE-USB-OTA.md)) + niezależny start Wi-Fi/panelu bez C6 *(w trakcie testów)*. |

---

## 3. Pierwsza instalacja na czystych płytkach (krok po kroku)

1. **Rozłącz płytki.** Podłącz do komputera **samą płytkę ESP32-C6** przez jej gniazdo **UART/COM**.
2. Jeśli płytka C6 była wcześniej używana w innym projekcie, wyczyść jej flash:
   ```powershell
   python -m esptool --chip esp32c6 --port COM7 erase-flash
   ```
3. Wgraj firmware radia C6 pod adres `0x0`:
   ```powershell
   # Dla 0.3.5 / 0.3.6 / 0.4.5 standard (4 MB):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-C6-4MB-FACTORY.bin

   # Dla 0.4.5-singleusb (2xOTA):
   python -m esptool --chip esp32c6 --port COM7 write-flash 0x0 Matter2Supla-RCP-C6-1.1.1-c6-ota-FULL-FLASH-0x0.bin
   ```
4. **Odłącz C6.** Podłącz do komputera **samą płytkę ESP32-S3 N16R8** przez jej gniazdo **UART/COM**. Jeśli była używana wcześniej, wyczyść flash (`erase-flash`), a następnie wgraj pełny obraz S3 pod `0x0`:
   ```powershell
   python -m esptool --chip esp32s3 --port COM8 erase-flash
   python -m esptool --chip esp32s3 --port COM8 write-flash 0x0 Matter2Supla-<wersja>-S3-N16R8-FULL-FLASH-0x0.bin
   ```
5. **Gdy programator nie widzi płytki:** przytrzymaj przycisk **BOOT**, naciśnij i puść **RST/EN**, puść **BOOT** i ponów polecenie `esptool`.
6. **Połącz płytki S3 ↔ C6:**
   - **Kablem USB-C z liniami danych (D+/D-)** wpiętym w **natywne gniazda USB** obu płytek (nie w UART/COM), **albo**
   - **3 przewodami:** `S3 GPIO19 → C6 GPIO12`, `C6 GPIO13 → S3 GPIO20`, `GND ↔ GND` (`UART1 2 Mb/s`).
   - **Zasilanie:** zasilanie C6 przez kabel USB-C z S3 działa wyłącznie przy zwartej zworce **`USB-OTG`** na spodzie S3. Bez zlutowanej zworki C6 wymaga osobnego zasilania. **Nigdy nie podłączaj dwóch źródeł zasilania naraz do tej samej szyny 5 V.**
   - **Kolejność w stabilnej `0.3.5`:** najpierw zepnij S3↔C6, potem zasil C6 (lub obie płytki naraz), na końcu S3. Jeśli w `0.3.5` S3 wystartuje bez odpowiadającego C6, zrestartuje się na Spinelu przed uruchomieniem Wi-Fi. W `0.3.6` i `0.4.5` kolejność nie ma znaczenia.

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
2. **`Failed to reset co-processor` / `Wait for response timeout` (w `0.3.5`):** radio C6 nie odpowiada — sprawdź, czy na C6 jest wgrany właściwy plik, czy kabel USB-C ma linie danych (D+/D-), czy nie są zamienione TX/RX oraz czy C6 ma zasilanie. W `0.3.6` i `0.4.5` AP `Matter-GW-XXXX` startuje mimo braku C6.
3. **Błędy PSRAM lub ciągły restart przed logami aplikacji:** użyta płytka S3 to nie `N16R8` (brak 8 MB Octal PSRAM lub inny flash niż 16 MB).
4. **Brak jakichkolwiek logów na UART:** sprawdź, czy na płytkę wgrano `*-FULL-FLASH-0x0.bin` pod `0x0` (a nie `*-APP.bin` pod `0x0`).

---

## 6. Aktualizacja ESP32-S3 przez panel WWW (OTA — zalecana)

1. Zaloguj się do panelu bramki (`https://<IP-bramki>`), wejdź w **OTA i kopie** i najpierw pobierz **szyfrowaną kopię zapasową NVS**.
2. Wskaż podpisany plik `Matter2Supla-<wersja>-S3-N16R8-OTA.m2s` i kliknij **Aktualizuj S3**.
3. Po restarcie bramka uruchomi się z drugiego slotu OTA (`ota_0` ↔ `ota_1`) i automatycznie zatwierdzi nową wersję jako `VALID` po **90 s** (gdy działa Wi-Fi, SUPLA/Matter i C6) albo po **180 s** (gdy S3 i sieć są zdrowe, a C6 nie odpowiada). Bez zatwierdzenia następuje automatyczny rollback po **600 s**.
4. **Blokada downgrade:** bramka odrzuca paczki `.m2s` z tym samym lub niższym numerem `FW_BUILD` niż obecnie działający (dotyczy również przebudowanych wydań z tym samym numerem buildu — wtedy wymagana jest aktualizacja kablem lub wyższy numer wersji).
5. **Przejście `0.4.x → 0.3.x`:** jeśli na `0.4.x` przekroczono 32 urządzenia, rejestr `registry_v2` nie zostanie odczytany przez `0.3.x`. Zawsze wykonaj kopię zapasową przed powrotem.
6. Po aktualizacji odśwież panel przeglądarki skrótem **`Ctrl+F5`**.

---

## 7. Powrót do poprzedniej wersji (Rollback / `factory`)

- **Z panelu WWW:** zakładka *OTA i kopie* → przycisk **Powrót do poprzedniej wersji** (wymaga potwierdzenia `ROLLBACK`). Bramka przełączy się na drugi potwierdzony slot `ota_0`/`ota_1`, a jeśli ten nie jest `VALID` — na partycję `factory` (`0x10000`).
- **Uwaga o `factory`:** na nowej płytce wgranej z `*-FULL-FLASH-0x0.bin` w partycji `factory` znajduje się ta sama wersja co wgrana aplikacja (powrót do historycznej `0.3.2-beta4` dotyczy wyłącznie pierwotnej bramki autora).
- **Po kablu USB (`esptool`):** wgranie `*-APP.bin` pod adres aktywnego slotu (`0x4b0000` dla `ota_0`, `0x8b0000` dla `ota_1`, `0x10000` dla `factory`) nie rusza NVS (`0x9000`).

---

## 8. Samodzielna kompilacja ze źródeł (Windows + ESP-IDF 6.0)

```powershell
# Wydanie ESP32-S3 (wymaga własnego klucza prywatnego ECDSA P-256 przez -SigningKey)
.\scripts\Build-Release.ps1 -Variant standard -SigningKey .\private\update-signing-key.pem
.\scripts\Build-Release.ps1 -Variant singleusb -SigningKey .\private\update-signing-key.pem

# Sama weryfikacja kompilacji (bez klucza, bez tworzenia paczki i bez zużycia FW_BUILD)
.\scripts\Build-Release.ps1 -Variant standard -CompileOnly

# ESP32-C6 RCP (wariant 2xOTA)
.\scripts\Build-C6-RcpOta.ps1
```

- Parametr `-SigningKey` domyślnie wskazuje `private/update-signing-key.pem` (plik lokalny, wykluczony z Git).
- **Własny klucz podpisujący:** pakiety `.m2s` podpisane własnym kluczem nie przejdą weryfikacji OTA na bramce z wbudowanym kluczem publicznym autora (`firmware/controller/main/update_public_key.pem`). Aby używać własnego klucza, podmień `update_public_key.pem` na odpowiadający klucz publiczny i wgraj pierwszą wersję kablem USB.
- Gotowe paczki trafiają do `build-artifacts/<wersja>-b<build>/` (poza Git).
