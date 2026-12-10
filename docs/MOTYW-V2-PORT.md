# Matter2Supla Gateway · port Motywu v2

Gałąź `handoff/motyw-v2` opiera się na 0.4.17. Obejmuje wybrane zasoby WebUI i pola statusu, które zasilają panel. Punkty odniesienia to pełny układ v6 i trzy podzakładki urządzeń v4.

## Zmiany w panelu

- Pulpit pokazuje sparowane urządzenia i limit rejestru, osobny licznik online i subskrypcji, SSID z IP oraz kanał i liczbę sąsiadów Thread.
- UI pokazuje krótką wersję radia, np. `1.1.2`, a pełny identyfikator pozostaje w podpowiedzi i danych diagnostycznych.
- Mapa nazywa urządzenia według potwierdzonej topologii. Log zachowuje końce linii i zawija długie wpisy.
- Po ponownym rozwinięciu urządzenia otwiera się podzakładka **Łącze, SUPLA i nazwa**. Odpowiedzi z odczytu klastrów są izolowane według węzła.
- W Ustawieniach pozostaje wybór motywu całego panelu. Usunięcie starego napisu „Siatka Bento 16 px” z dolnego paska jest odłożone.

## Integracja i testy

Port zachowuje istniejący klucz OTA, profile radia, pliki partycji i konfiguracje kompilacji Gateway. Wersja źródłowa gałęzi pozostaje oznaczona identyfikatorem bazy. Przed przygotowaniem binarki Gateway trzeba nadać kolejny wolny numer wersji i build, skompilować dla właściwego profilu oraz podpisać pakiet kluczem tej instalacji. Potem sprawdzić aktualizację na sprzęcie, odczyty obu urządzeń Matter i zachowanie kanałów SUPLA.

Pakiety innej instalacji mogą mieć odmienny klucz podpisu. Pakiet OTA musi być podpisany kluczem odpowiadającym kluczowi publicznemu już zapisanemu w aktualizowanej bramce.
