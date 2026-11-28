# Status zabezpieczenia danych — 26 listopada 2026

**Projekt:** Głos Uczniów SLO7  
**Repozytorium:** `koksik-gf/Glos-Uczniow`  
**Gałąź:** `feat/postgres-backend-migration`  
**Zakres:** decyzja o starym SQLite, stan PostgreSQL, potwierdzone testy kopii i warunki przed dopuszczeniem prawdziwych danych szkolnych.

## 1. Decyzja dotycząca starej bazy SQLite

Właściciel projektu potwierdził 26.11.2026, że na starej usłudze `glos-uczniow-slo7-demo` **nigdy nie przechowywano prawdziwych danych uczniów**. Zawartość tej usługi należy traktować wyłącznie jako dane testowe/demo.

W związku z tym:
- nie ma wymagania migracji tych rekordów do PostgreSQL;
- nie ma potrzeby ryzykownego odzyskiwania pliku SQLite wyłącznie w celu zachowania danych uczniów;
- stara usługa nie jest źródłem prawdziwych danych szkolnych;
- można pozostawić usługę bez zmian do zakończenia przełączenia na właściwe środowisko; jej późniejsze wyłączenie/usunięcie wymaga osobnej decyzji i nie jest częścią tego etapu;
- ze względu na plan Free i brak Persistent Disk nie należy używać starej usługi jako trwałego magazynu ani ponownie wprowadzać do niej prawdziwych danych.

Konfiguracja historycznej gałęzi `main` ustawia `DB_PATH=/data/glos.sqlite`. Usługa demo działa na planie Free, ma włączone automatyczne wdrożenia i nie ma potwierdzonego dysku trwałego.

**Status starego SQLite: ZAMKNIĘTE — tylko dane testowe; migracja niewymagana.**

## 2. PostgreSQL — stan potwierdzony

Baza Render `glos-uczniow`:
- PostgreSQL 16;
- region Frankfurt;
- plan `0.1c-256mb` (płatny plan, nie Free);
- status instancji podczas kontroli 26.11.2026: `available`;
- przestrzeń dyskowa: 1 GB;
- brak skonfigurowanego publicznego IP allowlist.

Ostatnia kontrola metryk 26.11 wykazała działające połączenie aplikacji z bazą (liczba aktywnych połączeń zmieniła się z 0 na 1 po starcie stagingu). Odczyt SQL przez hosted Render MCP nie był możliwy, ponieważ baza ma pustą listę dozwolonych zewnętrznych adresów IP. Nie należy otwierać dostępu przez `0.0.0.0/0` w celu obejścia tego ograniczenia.

## 3. Potwierdzony test kopii i odtworzenia

Dokumentacja technicznego audytu projektu odnotowuje wykonany 22.11.2026 test:
- rzeczywiste archiwum `pg_dump`;
- poprawna suma SHA-256;
- `pg_restore` zakończył się kodem 0;
- odtworzono 19/19 oczekiwanych tabel w pustej, lokalnej bazie PostgreSQL 16;
- test nie używał `DROP` ani `--clean`;
- raport podawał wyłącznie liczniki kont, bez danych osobowych i danych logowania.

Skrypty `npm run backup:postgres` oraz `npm run verify:postgres-backup` są dostępne na tej gałęzi. Pierwszy tworzy archiwum custom-format i sumę SHA-256; drugi odtwarza je wyłącznie do pustej lokalnej bazy testowej i sprawdza schemat.

**Status procedury odtworzenia: ZALICZONE — 22.11.2026.**

Uwaga: historyczny sukces testu nie potwierdza sam w sobie, że konkretny plik kopii nadal znajduje się na komputerze ani że istnieje świeży eksport z 26.11. Przed przełączeniem na środowisko produkcyjne należy wykonać i zachować nową kopię aktualnego PostgreSQL.

## 4. Warunki przed pierwszymi prawdziwymi danymi uczniów

Przed dopuszczeniem danych szkolnych wymagane jest:
1. Wykonanie świeżego eksportu PostgreSQL przez Render Recovery → Create export albo lokalny `pg_dump`.
2. Pobranie eksportu poza Render do lokalizacji zatwierdzonej przez szkołę i sprawdzenie sumy kontrolnej.
3. Wykonanie testu odtworzenia kopii na oddzielnej, pustej bazie testowej PostgreSQL 16; oczekiwany wynik `ODTWORZENIE ZALICZONE`, 19/19 tabel.
4. Potwierdzenie dostępnego okna PITR w zakładce Recovery.
5. Zatwierdzenie przez szkołę lokalizacji kopii zapasowych, osób uprawnionych do dostępu do kopii i okresu retencji kopii zapasowych — **POTWIERDZONE przez użytkownika 26.11.2026**. Szczegółowe wartości i zakres uprawnień należy stosować zgodnie z ustaleniami szkoły; nie wpisano ich do repozytorium, ponieważ nie zostały tu podane.
6. Wykonywanie kopii przed migracją, zmianą schematu i wdrożeniem niosącym ryzyko dla danych.

Kopie mogą zawierać dane identyfikujące uczniów. Nie wolno przesyłać ich przez czat, umieszczać w repozytorium Git ani przechowywać w prywatnym, niezatwierdzonym miejscu.

## 5. Decyzja etapu

| Zakres | Status na 26.11.2026 |
|---|---|
| Ustalenie, czy stary SQLite zawierał dane uczniów | ZAMKNIĘTE — użytkownik potwierdził, że nie |
| Potrzeba migracji starego SQLite | BRAK — dane testowe |
| Stan instancji PostgreSQL | POTWIERDZONY — available |
| Historyczny test odtworzenia kopii PostgreSQL | ZALICZONY — 19/19 tabel, 22.11 |
| Skrypty i runbook backup/restore | GOTOWE |
| Świeży eksport przed produkcyjnym cutover | WYMAGANY PRZED CUTOVER |
| Zatwierdzenie miejsca, dostępu i retencji kopii zapasowych przez szkołę | ZATWIERDZONE — potwierdzenie użytkownika 26.11.2026 |

**Wniosek:** etap decyzji o legacy SQLite, testu odtwarzania i zatwierdzenia przez szkołę zasad przechowywania kopii, dostępu oraz retencji jest zamknięty. Przed produkcyjnym cutover nadal trzeba wykonać świeży eksport aktualnej bazy, zachować go zgodnie z zatwierdzonymi przez szkołę zasadami i sprawdzić jego odtworzenie. Sama zgoda na zasady backupu nie zastępuje pozostałych wymagań bezpieczeństwa i akceptacji uruchomienia aplikacji.
