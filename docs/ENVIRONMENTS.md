> **Decyzja właściciela z 23.12.2026 — wiążąca:** istniejący, opłacany Render PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a` (`glos_uczniow`, PostgreSQL 16, Frankfurt, `My Workspace`) jest główną, trwałą bazą Głosu Uczniów. Nie tworzyć ani nie kupować osobnej płatnej instancji stagingowej. Wymóg zapewnienia trwałego głównego PostgreSQL jest **ZAMKNIĘTY**; osobna trwała baza STAGING jest **NIE WYMAGANA** w przyjętym modelu. Testy mają pozostać odizolowane i syntetyczne. Szczegóły: [ADR-001](decisions/ADR-001-PRIMARY-RENDER-POSTGRES.md) oraz [kanoniczny rejestr](PROJECT_STATUS.md).

> **Aktualny stan usług Render:** [docs/PROJECT_STATUS.md](PROJECT_STATUS.md), sekcja 1. Ten rejestr jest nadrzędny wobec wcześniejszych snapshotów w tym dokumencie. Aktualizacja 20.12.2026: PR #7 ma osobną, tymczasową usługę Free + PostgreSQL 16 dla danych syntetycznych; nie jest to produkcja ani trwały STAGING. Samodzielny test HTTP/HTTPS domeny produkcyjnej nadal należy wykonać i zapisać.

# Środowiska Render — Głos Uczniów SLO7

**Stan audytu: 20.12.2026 po przygotowaniu tymczasowego środowiska PR #7.** Role usług poniżej wynikają z jednoznacznego przypisania Service ID przez właściciela. Nazwa, slug ani adres `onrender.com` nie nadpisują tego przypisania.

## Role docelowe

| Rola | Render Service ID | Adres kanoniczny zadeklarowany przez właściciela |
|---|---|---|
| PRODUCTION — główna strona | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl` |
| Legacy/demo STAGING — usługa SQLite | `srv-dbdn91mq1p3s739708u0` | `https://glos-uczniow-slo7-demo.onrender.com` |
| Tymczasowe środowisko PR #7 — test PostgreSQL | `srv-dcjtboeq1p3s738aio1g` | `https://glos-uczniow-pr7-staging-app-5fzp.onrender.com` |

## PRODUCTION — usługa wskazana przez właściciela jako główna

- Service ID: `srv-dbrj47t6e07s73bsl96g`.
- Workspace: `My Workspace`; region Frankfurt.
- Nazwa/slug zwrócony przez Render: `glos-uczniow` / `glos-uczniow-staging`.
- Adres techniczny Render: `https://glos-uczniow-staging.onrender.com`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Gałąź: `feat/manual-pin-recovery`.
- Auto-deploy: wyłączony.
- Plan usługi: `0.5c-512mb`.
- Health check: `/api/health`.
- Ostatni potwierdzony live deployment: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Nazwy kluczy środowiskowych obejmują `DATABASE_URL`, `APP_BASE_URL`, `APP_SECRET` oraz ustawienia SMTP. Wartości sekretów nie były odczytywane.
- Log z 19.12.2026: `[smtp] verify failed: SMTP_AUTH_FAILED responseCode=535`. Dostawa wiadomości nie jest potwierdzona.
- Log ostatniego wdrożenia Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako primary URL głównej usługi (`+ 2 more domains`). Nie wykonano jednak niezależnego testu HTTP/HTTPS z przeglądarki ani ręcznej kontroli certyfikatu. Nie zmieniano domen ani DNS.

**Ocena:** usługa jest `live`, ale nie ma odbioru wydaniowego. Nie zmieniaj gałęzi, sluga, domen, sekretów ani bazy bez osobnego planu i zgody właściciela.

## STAGING — usługa wskazana przez właściciela jako testowa

- Service ID: `srv-dbdn91mq1p3s739708u0`.
- Nazwa/slug: `glos-uczniow-slo7-demo`.
- Adres techniczny: `https://glos-uczniow-slo7-demo.onrender.com`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Gałąź: `main`.
- Auto-deploy: włączony po commicie.
- Plan: `free`, jedna instancja, Frankfurt.
- Health check: brak skonfigurowanej ścieżki.
- Klucze środowiskowe obejmują `DB_PATH`, `NODE_ENV`, `APP_SECRET` oraz `BOOTSTRAP_ADMIN_CODE`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PIN` i `BOOTSTRAP_ADMIN_PIN_HASH`; nie ma `DATABASE_URL` ani skonfigurowanego transportu SMTP. Odczytano wyłącznie nazwy kluczy, nie ich wartości.
- Log startowy po wdrożeniu #21 potwierdził utworzenie początkowego konta administratora z konfiguracji usługi. Przed testami należy potwierdzić w panelu Render, że dane bootstrap administratora STAGING są odrębne od produkcyjnych; nie kopiować ani nie publikować ich wartości.
- Ostatni potwierdzony live deployment: `dep-dcjbnhbl550s73aa7e30`, commit `075c1e11c4b4fc81f461e49dc0fde2db65d117ac` (merge PR #21).

**Ocena:** wdrożenie techniczne po merge #21 jest `live`, ale stara usługa nadal używa SQLite i nie jest odbiorem migracji PostgreSQL.

## Tymczasowe środowisko PR #7 — odbiór techniczny

- Service ID: `srv-dcjtboeq1p3s738aio1g`; URL: `https://glos-uczniow-pr7-staging-app-5fzp.onrender.com`.
- Branch `feat/postgres-backend-migration`; plan Free; Frankfurt; auto-deploy OFF; health path `/api/health`.
- Live deploy: `dep-dcjtbove40os73ethu6g`, commit `56b2221f1542ebc0fd29a1692e5987224c83fa26`.
- Połączenie `DATABASE_URL` wskazuje na oddzielną testową bazę PR #7. Logi potwierdzają inicjalizację aplikacji i utworzenie jednego syntetycznego administratora; recovery mail nie jest skonfigurowany.
- Konta i treści na tej usłudze muszą być fikcyjne. Nie dodawaj prawdziwych danych uczniów.
- To środowisko tymczasowe, nie trwały STAGING: używa darmowej bazy bez backupów, która wygasa `2027-01-19`.
- Render oznaczył deployment jako `live`, a health path jest ustawiony; bezpośredni ręczny GET `/api/health` i logowanie w przeglądarce nie zostały niezależnie wykonane. Odczyt SQL przez zewnętrzny Render MCP został zablokowany pustą allowlistą, której celowo nie otwierano.

## PostgreSQL

W workspace znaleziono dwie instancje:

- **GŁÓWNA / PRODUCTION (opłacana przez właściciela):** ID `dpg-dbrj0mtbedkc73dopnk0-a`, DB `glos_uczniow`; PostgreSQL 16, `My Workspace`, Frankfurt, `available`, plan `0.1c-256mb`, dysk 1 GB. To główna i trwała baza projektu — nie staging ani zasób tymczasowy.
- **Tymczasowy PR #7:** ID `dpg-dcjsv3dbedkc738pgnvg-a`, DB `glos_uczniow_pr7_staging_test`; PostgreSQL 16, Frankfurt, `available`, plan Free, expires `2027-01-19`; brak backupów.
- Zewnętrzne allowlisty pozostają puste; brak read replicas i High Availability.

Oddzielna baza do syntetycznych testów PR #7 istnieje, ale nie jest trwałym STAGING ani zasobem odpowiednim dla danych uczniów. Odczyt SQL przez Render MCP został zablokowany pustą allowlistą; nie dodano żadnych adresów IP ani nie otwarto dostępu publicznego. Wartości `DATABASE_URL` nie odczytywano.

## Kontrole, których nie zaliczono

- Dla usługi testowej PR #7 ustawiono `/api/health`, a deploy ma status `live`; ręczny zewnętrzny GET nie został niezależnie wykonany w tej turze. Dla domeny PRODUCTION nadal wymagany jest test z przeglądarki.
- Nie wykonano świeżego eksportu logicznego z Render Recovery w tym audycie.
- Nie wykonano nowego odtworzenia świeżej kopii na odizolowanej bazie testowej.
- Nie potwierdzono dostarczenia wiadomości SMTP do kontrolowanej skrzynki.
- Nie wykonano manualnego testu Android/iPhone/PWA na aktualnym kandydacie.
- Nie wykonano pełnego ręcznego odbioru aplikacji i ról na dodatkowej, trwałej bazie STAGING. Właściciel zdecydował jednak, że taka osobna baza nie jest wymagana; etap wyboru i zapewnienia głównego, trwałego PostgreSQL jest zamknięty (ADR-001). Ręczny odbiór na syntetycznym środowisku testowym pozostaje osobnym zadaniem.

Historyczny lokalny test odtworzenia archiwum z 21.11.2026, zakończony 19/19 tabelami, nie jest dowodem wykonania świeżej kopii ani aktualnego testu odtworzenia.

## Warunki przed dalszą konfiguracją

1. Wykonać zewnętrzny test HTTPS domeny `xn--gos-uczniw-obb35g.pl` oraz `GET /api/health`; log Render wskazuje tę domenę jako primary URL, ale to nie zastępuje niezależnego testu hosta i certyfikatu.
2. Nie tworzyć nowej płatnej bazy STAGING: istniejący PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a` jest główną, opłacaną bazą projektu (ADR-001). Tymczasową bazę Free PR #7 zachować wyłącznie do syntetycznych testów do czasu jej wygaśnięcia `2027-01-19`; nie przechowywać w niej danych uczniów.
3. Potwierdzić mapowanie produkcyjnego `DATABASE_URL` bez odczytywania ani publikowania jego wartości.
4. Skonfigurować i zweryfikować odizolowane, testowe `DATABASE_URL` na starej usłudze STAGING (bez podłączania bazy produkcyjnej), a następnie przełączyć ją na zaakceptowaną gałąź PostgreSQL dopiero po niezależnym review, smoke testach i zatwierdzeniu ścieżki wycofania.
5. Naprawić SMTP i przetestować odzyskiwanie PIN-u na fikcyjnym koncie oraz kontrolowanej skrzynce.
6. Wykonać świeży backup i test odtworzenia na oddzielnej bazie.

## Operacje zabronione bez odrębnej zgody

Nie zmieniać DNS ani domen, nie przełączać produkcji na inną gałąź, nie zmieniać sekretów, nie usuwać usług lub baz, nie wykonywać migracji destrukcyjnych i nie kopiować prawdziwych danych na STAGING.


## Dodatkowa usługa preview PR #23

- Service ID: `srv-dcjd2v8u01pc73c26ck0`; nazwa: `glos-uczniow-pr23-preview`.
- URL techniczny: `https://glos-uczniow-pr23-preview.onrender.com`.
- Gałąź: `integrate/council-permissions-pin-recovery-2026-12-19`; ostatni sprawdzony commit: `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`.
- Plan: Free; runtime Docker; region Frankfurt; health check `/api/health`; deploy status: `live`.
- Konfiguracja wskazuje `DB_PATH` (SQLite); nie ma `DATABASE_URL`, SMTP ani sekretów produkcyjnych.
- Jest to krótkotrwałe preview do testów interfejsu i syntetycznych kont. Nie zastępuje formalnego STAGING PostgreSQL; dane na Free/SQLite są nietrwałe i nie wolno wprowadzać tu prawdziwych danych uczniów.

## Aktualizacja PRODUCTION — kontrola 19.12.2026

- Gałąź GitHub `feat/manual-pin-recovery` ma obecnie HEAD `87945fa2e0e1187afb3c13518db1908abfdb3c29`.
- Usługa PRODUCTION nadal obsługuje ostatni deploy `dep-dcj8o53l550s73c29vpg` z commitem `00c78bfdeb11525ea1d02a1462d2543523c56e5a`; auto-deploy jest wyłączony.
- Porównanie HEAD gałęzi z live commitem: 6 commitów ahead, ale jedyna różnica w plikach to 4 dodatnie linie w `.github/workflows/postgres-integration.yml`. Nie zmieniono kodu runtime — brak potrzeby wymuszonego deployu wyłącznie dla tej zmiany CI.
- Ostatni start aplikacji potwierdził `[recovery.mail] configured: yes`, ale SMTP verification i kolejka nadal raportują `SMTP_AUTH_FAILED` / odpowiedź 535. Dostawa e-maila jest niepotwierdzona.
- Log ostatniego deployu Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako primary URL (`+ 2 more domains`). Nadal brak niezależnego testu HTTP/HTTPS i potwierdzenia certyfikatu z przeglądarki; nie zmieniano ustawień domeny.
