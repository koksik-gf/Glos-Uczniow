# Głos Uczniów SLO7 — kanoniczny rejestr stanu projektu

**Ostatnia weryfikacja:** 26.12.2026 (CET)  
**Repozytorium:** `koksik-gf/Glos-Uczniow`  
**Ten dokument jest nadrzędnym, aktualnym rejestrem wykonanych prac, dowodów i otwartych blokad.** Starsze snapshoty w dokumentach operacyjnych należy traktować jako historię; przy rozbieżności pierwszeństwo ma ten plik i najnowszy stan odczytany w GitHub/Render.

## Aktualizacja odbioru PR #7 — 26.12.2026

- Runtime commit po audycie: `7dfacd164379dbba88872aae478100d58774e0e2`. Dodatkowy guard blokuje skrypt tworzenia testowego ucznia w `NODE_ENV=production` oraz na PostgreSQL bez członu `test` w nazwie; sprawdzenie odbywa się przed inicjalizacją bazy. Dodano 5 testów regresyjnych.
- CI dla runtime commit: PostgreSQL backend run `51935639116` — **36/36 testów, 0 błędów, 0 skipped**, `npm audit` — **0 podatności**, podstawowe kontrole i Docker build — success; admin bootstrap `51935639156` — 1/1 success; HTTP smoke `51935639130` — success (testowa usługa: `/api/health` HTTP 200, `ok=true`, `database=ok`; `/` HTTP 200).
- Render test deploy `dep-dcnpim59fdbs73eni75g` jest **LIVE** na runtime commit `7dfacd1…`; build, `npm run check` i start procesu zakończone powodzeniem. Auto-deploy testowej usługi pozostaje OFF.
- Właściciel potwierdził zakończenie ręcznych testów aplikacji po wdrożeniu testowym oraz uzyskanie akceptacji szkoły i IOD.
- PR #7 pozostaje Open / Draft / Unmerged. Formalne GitHub reviews: 0; review threads: 0. Wewnętrzny audyt autora nie jest niezależnym formalnym APPROVE.
- Świeży eksport głównej bazy i rzeczywisty restore nadal nie zostały wykonane. Użytkownik nie ma obecnie dostępu do komputera z PostgreSQL Client Tools; operacja pozostaje zaplanowana na moment, gdy będzie przy komputerze.
- Produkcyjna usługa i główna baza nie zostały zmienione; nie wykonano produkcyjnego deployu, migracji, resetu ani zapisu do produkcyjnej bazy.

## Decyzja właściciela: płatny PostgreSQL jest główną bazą projektu (23.12.2026)

**Status: ACCEPTED — etap wyboru i zapewnienia głównej bazy zamknięty.**

Właściciel projektu potwierdził, że istniejący, opłacany serwer Render PostgreSQL w workspace `My Workspace` jest od początku wykupionym, docelowym i głównym serwerem bazy danych Głosu Uczniów — nie jest zasobem tymczasowym ani rezerwą do zastąpienia kolejną instancją.

- Główna baza: Render Postgres `dpg-dbrj0mtbedkc73dopnk0-a`, nazwa DB `glos_uczniow`, PostgreSQL 16, Frankfurt, plan `0.1c-256mb`, dysk 1 GB, status `available`.
- Główna usługa aplikacji dla uczniów: Render Service `srv-dbrj47t6e07s73bsl96g`, domena `https://xn--gos-uczniw-obb35g.pl/`.
- **Nie tworzyć ani nie kupować drugiej płatnej, trwałej instancji PostgreSQL STAGING.** Etap „zapewnienie trwałego PostgreSQL dla głównego środowiska projektu” jest zamknięty, ponieważ wymagany serwer już istnieje i jest opłacany.
- Usługa i baza PR #7 (`srv-dcjtboeq1p3s738aio1g` oraz `dpg-dcjsv3dbedkc738pgnvg-a`) pozostają wyłącznie tymczasowym środowiskiem testowym na danych syntetycznych. Nie są główną bazą i nie uzyskują prawa do danych uczniów.
- Głównej bazy nie wolno używać do testów destrukcyjnych, resetów, eksperymentalnych migracji ani testów preview. Testy automatyczne korzystają z odizolowanego PostgreSQL CI; testy Render PR #7 korzystają z dedykowanej bazy syntetycznej.
- W tym audycie nie odczytywano wartości `DATABASE_URL` ani nie zmieniano sieci, sekretów, schematu, danych ani wdrożenia. Samo potwierdzenie roli instancji nie jest technicznym dowodem aktualnego mapowania runtime `DATABASE_URL`; to odrębna kontrola konfiguracji i nie blokuje zamknięcia etapu wyboru głównego serwera.

**Zakres zamknięcia na 26.12.2026:** wybór i zapewnienie głównego PostgreSQL, ręczny odbiór testowej aplikacji oraz akceptacja szkoły/IOD są zamknięte. **Otwarte pozostają:** formalne niezależne review PR #7 oraz świeży eksport backupu i rzeczywiste odtworzenie kopii.

Decyzja ta ma pierwszeństwo przed starszymi snapshotami w tym pliku i dokumentach środowisk, które wymagały zakupu osobnej trwałej bazy stagingowej. Szczegóły: [ADR-001](decisions/ADR-001-PRIMARY-RENDER-POSTGRES.md).

## 1. Najważniejsza decyzja o środowiskach

Główna usługa uczniowska to zawsze Render Service ID `srv-dbrj47t6e07s73bsl96g` i domena `https://xn--gos-uczniw-obb35g.pl/`. Nie utożsamiać jej z nazwą techniczną/slugiem `glos-uczniow-staging` ani z innymi usługami.

| Rola | Render Service ID | Adres / branch | Rzeczywisty status |
|---|---|---|---|
| **PRODUCTION — usługa dla uczniów** | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl/`; techniczny URL `https://glos-uczniow-staging.onrender.com`; branch `feat/manual-pin-recovery` | `LIVE`; auto-deploy OFF; paid plan `0.5c-512mb`; Frankfurt; health path `/api/health` |
| Legacy/demo STAGING | `srv-dbdn91mq1p3s739708u0` | `https://glos-uczniow-slo7-demo.onrender.com`; branch `main` | Stara usługa testowa Free + SQLite; nie jest odbiorem migracji PostgreSQL |
| Preview PR #23 | `srv-dcjd2v8u01pc73c26ck0` | `https://glos-uczniow-pr23-preview.onrender.com`; branch `integrate/council-permissions-pin-recovery-2026-12-19` | `LIVE`; Free + SQLite; wyłącznie testy syntetyczne/UI; nie jest trwałym STAGING |
| **Tymczasowa usługa testowa PR #7** | `srv-dcjtboeq1p3s738aio1g` | `https://glos-uczniow-pr7-staging-app-5fzp.onrender.com`; branch `feat/postgres-backend-migration` | `LIVE`; Free; Frankfurt; auto-deploy OFF; health path `/api/health`; wyłącznie syntetyczny odbiór |
| **GŁÓWNA / PRODUCTION PostgreSQL — opłacona baza projektu** | `dpg-dbrj0mtbedkc73dopnk0-a` | DB `glos_uczniow`; `My Workspace`; Frankfurt; PostgreSQL 16 | `available`; plan `0.1c-256mb`; dysk 1 GB; główna i trwała baza projektu wg decyzji właściciela |
| **Tymczasowy PostgreSQL PR #7** | `dpg-dcjsv3dbedkc738pgnvg-a` | DB `glos_uczniow_pr7_staging_test`; Frankfurt; PostgreSQL 16 | `available`; Free; wygasa `2027-01-19`; brak backupów; tylko dane syntetyczne |

**Twarda zasada:** nie podłączać legacy/demo STAGING ani preview PR #23 do głównej bazy PostgreSQL. Nie wykonywać migracji, resetu ani testów destrukcyjnych na głównej bazie. Nie kopiować prawdziwych danych uczniów do preview lub tymczasowego środowiska PR #7.

**Decyzja właściciela:** osobna, płatna i trwała instancja STAGING PostgreSQL nie jest wymagana i nie będzie kupowana. Istniejący opłacany PostgreSQL jest głównym zasobem projektu; testy pozostają odizolowane.

### Stan głównej usługi PRODUCTION

- Ostatni potwierdzony live deployment: `dep-dcj8o53l550s73c29vpg`.
- Wdrożony commit: `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Aktualny HEAD gałęzi `feat/manual-pin-recovery`: `87945fa2e0e1187afb3c13518db1908abfdb3c29`.
- Porównanie HEAD gałęzi do live commita: 6 commitów ahead; różnica w plikach dotyczy wyłącznie 4 linii w `.github/workflows/postgres-integration.yml` — bez zmiany kodu runtime. Nie uruchamiać produkcyjnego deployu tylko po to, aby dostarczyć zmianę workflow.
- Auto-deploy pozostaje wyłączony. Nie przełączać produkcji na gałąź integracyjną ani nie wdrażać PR #7/#23 bez pełnego odbioru.
- Konfiguracja Render zawiera klucze `DATABASE_URL`, `APP_BASE_URL` i ustawienia SMTP. Wartości sekretów/connection stringów nie były odczytywane; samo istnienie klucza nie stanowi dowodu, do której bazy wskazuje.
- Log ostatniego wdrożenia potwierdza start procesu na porcie 10000 i status Render `Your service is live`.
- Log Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako **primary URL** tej usługi (`+ 2 more domains`). To potwierdza deklarację Render dotyczącą głównego adresu. W tym audycie nie udało się wykonać samodzielnego odczytu HTTP przez przeglądarkowe narzędzie; metryki usługi zawierają odpowiedzi HTTP 200, ale zapytanie nie filtrowało hosta. Zewnętrzny test domeny należy dopisać po wykonaniu z przeglądarki.
- Health check path `/api/health` jest ustawiony. Render oznaczył deployment jako `live`; osobny ręczny GET do endpointu nie został niezależnie zapisany w tym audycie.

### Baza PostgreSQL

- W workspace są dwie instancje PostgreSQL: produkcyjna `dpg-dbrj0mtbedkc73dopnk0-a` oraz tymczasowa testowa PR #7 `dpg-dcjsv3dbedkc738pgnvg-a`.
- Produkcja: PostgreSQL 16, Frankfurt, plan `0.1c-256mb`, dysk 1 GB; traktowana jako PRODUKCJA.
- Test PR #7: PostgreSQL 16, Frankfurt, plan Free, DB `glos_uczniow_pr7_staging_test`; Render podaje datę wygaśnięcia `2027-01-19`; plan Free nie zapewnia backupów.
- Testowa usługa `srv-dcjtboeq1p3s738aio1g` korzysta z osobnej bazy PR #7 przez `DATABASE_URL`; deploy `dep-dcjtbove40os73ethu6g` ma status `live`. Logi potwierdzają inicjalizację aplikacji i utworzenie jednego syntetycznego konta administratora. Recovery mail nie jest skonfigurowany.
- Zewnętrzna allowlista obu baz pozostaje pusta. Odczyt SQL przez Render MCP był blokowany przez pustą allowlistę; nie dodano adresów IP ani nie otwarto dostępu publicznego.
- Tymczasowa baza PR #7 służy wyłącznie do testów syntetycznych. Nie jest trwałym ani szkolnym STAGING i nie wolno w niej przechowywać danych uczniów.
- Świeży eksport produkcyjnej bazy ani restore nie zostały wykonane w tej turze. Baza Free PR #7 nie ma backupów, więc nie może być celem ani źródłem procedury backupowej dla produkcji.

## 2. Prace ukończone w 100% — dowody

„100%” poniżej oznacza, że dokładnie opisana czynność została wykonana i ma wskazany dowód. **Nie oznacza 100% gotowości aplikacji do udostępnienia uczniom.**

### A. Dokumentacja operacyjna PR #20 — scalona do `staging` (20.12.2026)

Gałąź: `chore/infrastructure-governance-2026-12-19`  
PR: [#20 — porządek środowisk, branchy i procesu wydań](https://github.com/koksik-gf/Glos-Uczniow/pull/20)  
PR #20 został scalony do `staging` 20.12.2026 (merge commit `b7235c7ec3d874c46fefe4a3f7cb4f3cdb12c0b6`). Dokumenty wymienione poniżej są częścią `staging`; merge nie wdrożył ich do produkcji.

| Plik | Rola w pakiecie dokumentacji |
|---|---|
| `docs/PROJECT_STATUS.md` | Kanoniczny rejestr wykonanych prac, dowodów CI i blokad |
| `docs/ENVIRONMENTS.md` | Mapowanie produkcji, legacy/demo, preview i baz danych |
| `docs/BRANCHING_STRATEGY.md` | Strategia gałęzi, zależności PR i zasady integracji |
| `docs/DEPLOYMENT.md` | Kontrolowana procedura testów i wdrożeń |
| `docs/PULL_REQUESTS.md` | Rejestr aktywnych PR-ów i kolejności integracji |
| `CONTRIBUTING.md` | Zasady pracy kolejnych programistów i recenzentów |
| `README.md` | Odsyłacz do aktualnego rejestru i ostrzeżenie o historycznej instrukcji 1.3 |

Początkowe commity tworzące poszczególne dokumenty oraz dodające odsyłacze pozostają w historii Git. PR #20 został scalony do `staging`; bieżące poprawki rejestru wykonywane w ramach PR #7 pozostają na gałęzi migracyjnej do czasu jej osobnego review i integracji.

### B. CI pełnego zestawu PR #23 — 100% zaliczonych kontroli automatycznych dla wskazanego HEAD

PR: [#23 — integracja uprawnień Samorządu z ręcznym odzyskiwaniem PIN-u](https://github.com/koksik-gf/Glos-Uczniow/pull/23)  
HEAD: `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`.

- PR workflow `50525685441`: success.
- Push workflow `50525680897`: success.
- Testy: 38/38 zaliczonych, 0 błędów, 0 pominiętych.
- `npm audit`: 0 wykrytych podatności.
- Produkcyjny obraz Docker: build success.
- Render preview `srv-dcjd2v8u01pc73c26ck0` wdrożył ten commit i ma status `live`.

**Zakres kodu w PR #23:** centralny model uprawnień, członkostwa Samorządu, ograniczenia widoczności danych, osobne widoki PWA, integracja ograniczonej sesji tymczasowego PIN-u, odbiornik raportów CSP Report-Only, testy oraz kontrolowane zamykanie procesu. CI potwierdza automatyczne testy, nie zastępuje niezależnej recenzji ani testu manualnego.

**Ograniczenie preview:** Free + SQLite (`DB_PATH`), bez `DATABASE_URL` i SMTP. Preview jest wyłącznie do danych fikcyjnych i testów interfejsu. Nie jest stagingiem PostgreSQL.

### C. PR #7 — migracja PostgreSQL, poprawka SQLite, CI i testowe Render (20.12.2026)

PR: [#7 — migracja backendu PostgreSQL](https://github.com/koksik-gf/Glos-Uczniow/pull/7)  
Aktualny HEAD w czasie tego odświeżenia: `56b2221f1542ebc0fd29a1692e5987224c83fa26`; base `staging` jest włączony do historii gałęzi (`behind_by=0`, `mergeable=true`).

**Poprawka wykryta dodatkowym testem regresji:**
- Usunięto nieobsługiwaną przez SQLite składnię `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
- Migracja starszej bazy dodaje `recovery_mail_queue.base_url` tylko wtedy, gdy kolumny brakuje, przez `PRAGMA table_info` i bez utraty istniejących wierszy.
- Dodano `tests/sqlite-adapter.test.js`, sprawdzający migrację starej bazy i inicjalizację świeżej bazy; test jest częścią głównego `npm test`.

**CI dla dokładnego SHA `56b2221f1542ebc0fd29a1692e5987224c83fa26`:**
- PostgreSQL integration PR run `50630207696` i push run `50630200713`: oba success.
- Admin bootstrap PR run `50630207713` i push run `50630200651`: oba success.
- Zestaw PostgreSQL + SQLite: **24/24 testy, 0 błędów, 0 pominiętych**.
- Bootstrap administratora: **1/1**, 0 błędów, 0 pominiętych.
- `npm audit`: 0 podatności; `npm run check`: success; produkcyjny build Docker: success.
- Testy PostgreSQL w GitHub Actions działały na efemerycznym PostgreSQL 16, nie na bazie produkcyjnej Render.

**Testowe Render (wyłącznie dane syntetyczne):**
- Usługa: `srv-dcjtboeq1p3s738aio1g`, URL https://glos-uczniow-pr7-staging-app-5fzp.onrender.com, branch `feat/postgres-backend-migration`, Free, Frankfurt, auto-deploy OFF.
- Deploy `dep-dcjtbove40os73ethu6g`: `live`; health path `/api/health`.
- Baza: `dpg-dcjsv3dbedkc738pgnvg-a`, PostgreSQL 16, Free, Frankfurt; wygaśnięcie `2027-01-19`; brak backupów; allowlista zewnętrzna pusta.
- Logi potwierdzają start aplikacji, utworzenie jednego syntetycznego administratora i brak skonfigurowanego recovery e-mail.
- Render oznaczył deploy jako `live` z ustawionym health path; niezależnego zewnętrznego GET /api/health i ręcznego logowania w przeglądarce nie wykonano. SQL przez zewnętrzny Render MCP był zablokowany pustą allowlistą; nie otwierano dostępu publicznego.

**Pozostaje otwarte (stan historyczny sprzed ADR-001 z 23.12.2026):** formalne niezależne review, ręczny smoke test UI na koncie testowym przez właściciela, testy ról/ankiet/zapisów oraz świeży backup i odtworzenie. Wymóg osobnej, trwałej bazy STAGING został później zamknięty jako niewymagany w przyjętym modelu projektu — zob. ADR-001.

### D. Kontrola PR #20 — CI i aktualność dowodów (20.12.2026)

Pierwszy odczyt PR #20 w tej turze (przed odświeżeniem dokumentacji) wskazywał HEAD `ec6e6ea5d5d946f36405da9a0999460386f8e8a6`. Poniższe dwa runy dotyczą wyłącznie tego SHA; nie potwierdzają późniejszych commitów na gałęzi.

- Admin bootstrap PR run `50540914073`: **success**. Checkout, setup Node.js 22, instalacja zależności i polecenie `node --check server.js && node --test tests/admin-bootstrap.integration.test.js` zakończyły się powodzeniem.
- PostgreSQL PR run `50540914083`: job zakończył się **success jako kontrola warunkowa**. Utworzenie kontenera, checkout, setup Node.js i kontrola gotowości przeszły; `npm ci`, raport/audyt podatności, `npm run check`, `npm test` i Docker build zostały **skipped**, ponieważ w sprawdzanej rewizji merge PR brakowało wymaganych plików `package-lock.json` lub `tests/postgres.integration.test.js`.
- Wynik PostgreSQL workflow nie jest zaliczeniem audytu zależności, testów aplikacji ani integracji PostgreSQL. Te kontrole pozostawały niepotwierdzone dla tego snapshotu PR #20.
- Odczyt review z 20.12.2026: PR Open / Ready for review / mergeable; formalne recenzje: 0; wątki review: 0; zgłoszeni recenzenci: 0.
- Każdy kolejny commit, również dokumentacyjny, zmienia HEAD. Przed merge pobierz aktualny `head.sha` z metadanych PR #20 i dopasuj do niego wyniki GitHub Actions. Nie używaj starszych runów jako dowodu dla późniejszego commita.

### E. Komentarze audytowe w GitHub — 100% opublikowania

Komentarze zapisane w rozmowie PR:
- [PR #7 — komentarz audytowy](https://github.com/koksik-gf/Glos-Uczniow/pull/7#issuecomment-7873249802)
- [PR #20 — komentarz audytowy](https://github.com/koksik-gf/Glos-Uczniow/pull/20#issuecomment-7873246150)
- [PR #23 — komentarz audytowy](https://github.com/koksik-gf/Glos-Uczniow/pull/23#issuecomment-7873250310)

Komentarze zapisują aktualne dowody CI, ograniczenia preview, SMTP i zasady ochrony produkcji.

### F. Audyt Render — 100% wykonania odczytowego audytu

Ponownie odczytano:
- konfigurację i stan głównej usługi;
- historię deployów, ostatni live commit i logi;
- klucze nazw zmiennych środowiskowych (bez wartości);
- listę usług i instancji PostgreSQL;
- metryki HTTP i obciążenia;
- status preview PR #23.

Nie wykonano zmian w produkcyjnej usłudze, DNS, sekretach, bazie ani planie. Audyt odczytowy jest zakończony; nie jest to odbiór całej infrastruktury.

## 3. Etapy częściowo zakończone / wymagające dalszego odbioru

| Obszar | Co już jest | Co jeszcze jest wymagane |
|---|---|---|
| PR #20/#25 — governance, dokumentacja i CI | PR #20 scalony 20.12.2026; PR #25 scalony 22.12.2026 (`7cbd622`). PR #25 przeszedł techniczny przegląd jedynego maintainer-a | Brak niezależnego review i formalnego `APPROVE` jest jawny; Issue #26 i PostgreSQL `NOT VALIDATED` pozostały osobnymi blokadami wydania |
| PR #7 — PostgreSQL | Migracja backendu, transakcje, testy PostgreSQL/SQLite, backup/restore i testowa usługa Render | Niezależne review, ręczny smoke test środowiska syntetycznego, świeży backup i odtworzenie. Osobna płatna baza STAGING nie jest wymagana decyzją właściciela (ADR-001) |
| PR #23 — Samorząd/PIN/CSP/shutdown | Pełne PR i push CI 38/38; preview Render live | Niezależne review; smoke test admin/Samorząd/uczeń i test granic danych na koncie syntetycznym; bez łączenia preview z główną bazą |
| SMTP / odzyskiwanie PIN-u | Kod, kolejka i testy automatyczne; konfiguracja maila rozpoznawana przez aplikację | Log Render z 19.12 potwierdza `SMTP_AUTH_FAILED` / kod 535; potrzebne prawidłowe dane SMTP ustawione przez upoważnionego właściciela skrzynki i test wiadomości w kontrolowanej skrzynce |
| Domena i HTTPS | Log ostatniego deployu Render wskazuje domenę punycode jako primary URL; usługa ma health path | Samodzielny test strony i `/api/health` z przeglądarki; zapisany status HTTPS/certyfikatu oraz hosta |
| Backup/restore | Skrypty i testy zabezpieczeń narzędzi backup/restore są w kodzie; istnieje historyczny test lokalny z listopada | Świeży backup produkcyjny i test odtworzenia na oddzielnej, pustej bazie; weryfikacja retencji i okna odtworzenia |
| PWA/mobile | Wcześniejsze testy na urządzeniu zakończone na starszej wersji | Ponowny test bieżącego kandydata na Androidzie i iOS, instalacji PWA, logowania, formularzy i sesji |
| Prywatność/akceptacja szkolna | Wcześniej uzgodniono część modelu kont, ograniczonego powiązania i przechowywania kopii | Potwierdzić końcową politykę danych aplikacji, retencję, informację dla uczniów/rodziców, role i właściciela incydentów z administracją szkoły/IOD |

## 4. SMTP — aktualny bloker produkcyjny

- Log startowy z 19.12.2026 13:52:50 UTC: `[recovery.mail] configured: yes`.
- Ten sam start: `[smtp] verify failed: SMTP_AUTH_FAILED responseCode=535`.
- Zadanie kolejki numer 9 było ponownie planowane do wysyłki i nadal zwracało `SMTP_AUTH_FAILED` w późniejszych logach.
- Nie wolno uznać mailowego odzyskiwania PIN-u za działające tylko dlatego, że zmienne SMTP istnieją.
- Upoważniony właściciel skrzynki powinien sprawdzić dane logowania i ustawić prawidłowy sekret bezpośrednio w Render Environment. Hasła/aplikacyjnego sekretu nie wklejać do GitHub ani czatu.
- Po korekcie: wymagana kontrolowana dostawa do skrzynki testowej oraz pełny test jednorazowego PIN-u i limitu 72 godzin. Nie testować na danych prawdziwych uczniów.

## 5. Historyczny snapshot otwartych PR-ów — 19.12.2026

Snapshot z GitHub z 19.12.2026, sprzed późniejszego zamknięcia części PR-ów zastąpionych. Nie traktować jako bieżącej listy:

| PR | Zakres | Base ← head | Status GitHub |
|---|---|---|---|
| [#4](https://github.com/koksik-gf/Glos-Uczniow/pull/4) | Profile agentów Programista/Recenzent QA | `main ← agents/programista-recenzent` | Open, Ready for review, mergeable |
| [#5](https://github.com/koksik-gf/Glos-Uczniow/pull/5) | Starsze poprawki prywatności/wydarzeń/testów | `main ← fix/audit-privacy-testing` | Open, Draft, **not mergeable** — wymaga analizy konfliktów i unikalnych zmian |
| [#7](https://github.com/koksik-gf/Glos-Uczniow/pull/7) | Migracja PostgreSQL | `staging ← feat/postgres-backend-migration` | Open, Draft, mergeable |
| [#9](https://github.com/koksik-gf/Glos-Uczniow/pull/9) | CSP Report-Only / raporty prywatności | `feat/postgres-backend-migration ← fix/csp-reporting-and-privacy-safe-logging` | Open, Draft, mergeable |
| [#14](https://github.com/koksik-gf/Glos-Uczniow/pull/14) | Osobna rola Samorządu | `feat/postgres-backend-migration ← feat/council-role-permissions` | Open, Draft, mergeable |
| [#15](https://github.com/koksik-gf/Glos-Uczniow/pull/15) | Wymuszanie TOTP administratora | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | Open, Draft, mergeable; nie wdrażać bez osobnej decyzji szkoły/właściciela |
| [#18](https://github.com/koksik-gf/Glos-Uczniow/pull/18) | Ręczne odzyskiwanie PIN-u | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | Open, Draft, mergeable |
| [#19](https://github.com/koksik-gf/Glos-Uczniow/pull/19) | Redakcja błędów SMTP / treść PIN-u | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | Open, Draft, mergeable |
| [#20](https://github.com/koksik-gf/Glos-Uczniow/pull/20) | Dokumentacja środowisk, branchy i wdrożeń | `staging ← chore/infrastructure-governance-2026-12-19` | Open, Ready for review, mergeable |
| [#23](https://github.com/koksik-gf/Glos-Uczniow/pull/23) | Integracja uprawnień Samorządu z manualnym PIN recovery | `feat/manual-pin-recovery ← integrate/council-permissions-pin-recovery-2026-12-19` | Open, Draft, mergeable |

`mergeable` jest stanem technicznym GitHub, a nie zgodą na merge. Żaden z tych PR-ów nie powinien być scalany tylko dlatego, że CI jest zielone.

## 6. Kolejność dalszych działań

1. PR #20/#25 — etap dokumentacji/governance jest scalony do `staging`; nie wymaga dalszej integracji. Brak niezależnego review dla tego ograniczonego zakresu dokumentacja/CI pozostaje jawnie udokumentowany. Issue #26 i odbiór PostgreSQL pozostają osobnymi blokadami wydania.
2. Główna baza PostgreSQL: etap wyboru i zapewnienia serwera zamknięty — używać istniejącej, opłacanej instancji `dpg-dbrj0mtbedkc73dopnk0-a`; nie tworzyć drugiej płatnej bazy STAGING (ADR-001).
3. Integracja/odbiór PR #7: niezależne review, CI dla dokładnego SHA i ręczny test na oddzielnym środowisku testowym z danymi syntetycznymi; nigdy na głównej bazie.
4. Niezależna recenzja PR #23 i test admin/Samorząd/uczeń na środowisku syntetycznym; nie wymaga to osobnej płatnej bazy STAGING.
5. Naprawa SMTP przez upoważnionego właściciela skrzynki i potwierdzony E2E odzyskiwania PIN-u.
6. Ręczny smoke test domeny głównej, HTTPS, `/api/health` i modułów PWA na telefonie.
7. Zatwierdzenie przez szkołę/IOD ostatecznej polityki prywatności, retencji, ról i procesu incydentów.
8. Dopiero po tych krokach przygotować wydanie `staging → main`, plan rollbacku kompatybilny ze schematem bazy i osobną zgodę na deploy do głównej usługi.

## 7. Nienaruszalne zasady produkcji

- Główne środowisko: `srv-dbrj47t6e07s73bsl96g` + `https://xn--gos-uczniw-obb35g.pl/`.
- Auto-deploy produkcji pozostaje wyłączony.
- Nie przełączać głównej usługi na `staging`, `main` ani gałąź PR bez zatwierdzonego release planu.
- Nie podłączać testów do jedynej bazy PostgreSQL.
- Nie otwierać publicznej allowlisty bazy i nie umieszczać sekretów w GitHub.
- Nie wykonywać destrukcyjnych migracji, `DROP`, `--clean`, resetu danych ani czyszczenia historii produkcyjnej.
- Wszystkie konta testowe i testy manualne wyłącznie na danych syntetycznych.
- Po każdym kolejnym etapie aktualizować ten rejestr i dołączać identyfikatory commitów, runów CI oraz deployów. Nie oznaczać „100%” bez dowodu.

## 8. Kontrola końcowa PR #20 — 22.12.2026

- PR #20 został scalony do `staging` 20.12.2026. HEAD PR: `c4029eb55576cd0b69ecf2f95c1c4f4c7ca35e3b`; merge commit / HEAD `staging`: `b7235c7ec3d874c46fefe4a3f7cb4f3cdb12c0b6`.
- Formalne GitHub review submissions: 0; inline review threads: 0; requested reviewers: brak. Recenzja przed merge nie została wykonana.
- Post-merge admin bootstrap run `50622314859`: **success**.
- Post-merge PostgreSQL workflow run `50622314821`: ogólny conclusion **success**, ale `npm ci`, raport/audit, `npm run check`, `npm test` i Docker build były **skipped** przez warunek braku plików backendu PostgreSQL w sprawdzanej rewizji. Nie jest to zaliczenie testów integracyjnych.
- Retrospektywny audyt techniczny wszystkich 9 plików został wykonany 22.12.2026 i opisany w [raporcie follow-up](reviews/PR-20-RETROSPECTIVE-REVIEW.md) oraz [komentarzu PR #20](https://github.com/koksik-gf/Glos-Uczniow/pull/20#issuecomment-7942080090).
- Audyt potwierdził brak zmian runtime, sekretów, DNS, baz i konfiguracji Render. Wykazał też nieaktualne wpisy o statusie PR #20, nieczytelny zielony status warunkowego workflow oraz brak triggera bootstrap CI dla PR-ów kierowanych do `feat/postgres-backend-migration`.
- GitHub API potwierdził `protected=false` dla `main` i `staging`; wymagane review nie są obecnie egzekwowane regułami ochrony branchy.
- PR #25 zawiera 5 zmian dokumentacyjnych/CI; pełny diff i zakres bezpieczeństwa przejrzano. PR nie zmienia kodu runtime, manifestu zależności, danych, baz, sekretów, DNS ani konfiguracji Render.
- Dla PR #25 formalne GitHub reviews: 0; review threads: 0; requested reviewers: 0. Nie wystawiono `APPROVE` i nie deklaruje się niezależnej recenzji.
- Admin bootstrap PR #25, run `51004636531`: `npm install`, kontrola składni i test bootstrapu zakończone powodzeniem; testy: 1/1. Output instalacji zgłosił 1 podatność wysokiego poziomu w 110 pakietach; szczegół advisory nie wystąpił w logu. Utworzono [issue #26](https://github.com/koksik-gf/Glos-Uczniow/issues/26). To osobna blokada audytu zależności/wydania, nie zmiana wprowadzona przez PR #25.
- PostgreSQL PR #25, run `51004636547`: readiness guard wykrył brak wymaganych plików wejściowych; krok `NOT RUN` wykonał się i opisał `NOT VALIDATED`; `npm ci`, audit, `npm run check`, `npm test` oraz Docker build zostały skipped. Nie jest to zaliczenie PostgreSQL ani audytu zależności.
- Repozytorium jest prowadzone przez jednego maintainer-a i nie ma dostępnego drugiego recenzenta. Właściciel repozytorium zaakceptował wyjątek wyłącznie dla tego follow-upu o zakresie dokumentacja/CI, po udokumentowanym przeglądzie technicznym. To nie jest niezależny review, formalne GitHub `APPROVE` ani ogólna zgoda na pomijanie odbioru zmian runtime, auth, uprawnień, migracji lub produkcji.

**Decyzja:** PR #20 i PR #25 są scalone do `staging` (odpowiednio 20.12.2026 i 22.12.2026). Wykonano i zapisano przegląd techniczny przez jedynego maintainer-a; brak niezależnego review został jawnie zaakceptowany jako wyjątek dla zmian wyłącznie dokumentacyjnych/CI. Nie twierdzić, że odbyło się niezależne review lub formalne `APPROVE`. Issue #26 (1 podatność high) oraz `NOT VALIDATED` dla PostgreSQL pozostają otwartymi, oddzielnymi blokadami przed odbiorem wydania.

## 9. Historyczny snapshot kanonicznego stanu wydania i PR-ów — 19.12.2026

Ten rozdział jest nowszy niż wcześniejsza tabela „Wszystkie aktualnie otwarte PR-y” w sekcji 5 i **zastępuje jej statusy**.

### Decyzja o wersji

Przyjęty kandydat roboczy: **RC1 — Głos Uczniów SLO7**. To kandydat do odbioru, nie zatwierdzone wydanie produkcyjne.

Zakres RC1:
- PostgreSQL 16 jako docelowy backend po odizolowaniu STAGING;
- obecne logowanie uczniów i administratora;
- osobna rola Samorządu z ograniczonym dostępem do danych;
- ręczne odzyskiwanie PIN-u z 72-godzinnym, jednorazowym PIN-em tymczasowym;
- bezpieczniejsza obsługa błędów SMTP i prywatności logów;
- poprawki prywatności opinii, walidacji wydarzeń, CSP Report-Only, backup/restore i PWA.

Obowiązkowe TOTP MFA z PR #15 jest poza RC1 i wymaga osobnej decyzji właściciela projektu oraz szkoły.

### Aktualny rejestr PR

| PR | Rola | Base ← head | Stan |
|---|---|---|---|
| [#20](https://github.com/koksik-gf/Glos-Uczniow/pull/20) | Dokumentacja/governance/CI | `staging ← chore/infrastructure-governance-2026-12-19` | Merged 20.12.2026 (`b7235c7`); formalne review przed merge: 0; retrospektywny audyt w `docs/reviews/PR-20-RETROSPECTIVE-REVIEW.md` |
| [#7](https://github.com/koksik-gf/Glos-Uczniow/pull/7) | Fundament PostgreSQL | `staging ← feat/postgres-backend-migration` | Open / Draft; ręczna synchronizacja ze `staging` jest przygotowana, formalny review i odbiór nadal wymagane |
| [#23](https://github.com/koksik-gf/Glos-Uczniow/pull/23) | Zbiorczy kandydat funkcjonalny RC1 | `feat/postgres-backend-migration ← integrate/council-permissions-pin-recovery-2026-12-19` | Open / Draft / mergeable; HEAD `086ed540d0f44ebbd3461c2c8f1bed0850c4d919` |
| [#15](https://github.com/koksik-gf/Glos-Uczniow/pull/15) | Opcjonalne MFA TOTP | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | Open / Draft; poza RC1 |
| [#4](https://github.com/koksik-gf/Glos-Uczniow/pull/4) | Profile agentów | `main ← agents/programista-recenzent` | Open / Draft; poza RC1, brak aktualnego CI |

PR #14, #18, #19, #9 i #5 zamknięto jako zastąpione przez PR #23. Wszystkie mają komentarze wyjaśniające; nie zostały scalone, a ich branche pozostają w repozytorium.

### Aktualne dowody automatyczne

- #7: push PostgreSQL run `50525654385` success — 23/23 testów, 0 skipped; bootstrap `50525654383` success. Brak PR-event run dla dokładnego bieżącego HEAD.
- #23: PR run `50525685441` success dla HEAD `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`; raport PR wskazuje 38/38 testów, 0 skipped, npm audit bez wykrytych podatności i Docker build success. Po zmianie base wymagany świeży PR CI przed merge.
- #20: bootstrap `50531960980` success; PostgreSQL workflow `50531961002` zakończony jako kontrola warunkowa, ale kroki instalacji/audit/testów PostgreSQL/Docker były skipped z powodu braku wymaganych plików w bazowym `staging`. Nie zaliczać jako testu PostgreSQL.
- #20 i #23: ostatni odczyt GitHub wykazał 0 formalnych recenzji i 0 wątków review.

### Obowiązująca kolejność

1. Niezależny review #20 i aktualizacja dokumentacji/workflow do `staging`.
2. Odizolowana testowa baza PostgreSQL; niezależny review, aktualne CI PR i odbiór PR #7.
3. Niezależny review #23, aktualne CI po zmianie base i manualne testy wszystkich trzech ról na właściwym STAGING.
4. Potwierdzenie SMTP w kontrolowanej skrzynce, świeży backup/restore, PWA Android/iOS, health/domena/HTTPS oraz odbiór szkoły/IOD.
5. Dopiero po spełnieniu powyższego przygotować PR `staging → main` i oddzielną zgodę na deploy produkcyjny.

### Stan bezpieczeństwa infrastruktury

- Główna usługa Render `srv-dbrj47t6e07s73bsl96g` pozostaje na live deployu `dep-dcj8o53l550s73c29vpg` / commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`; auto-deploy OFF.
- Preview PR #23 `srv-dcjd2v8u01pc73c26ck0` jest Free + SQLite i służy wyłącznie do danych syntetycznych.
- W workspace jest tylko jedna instancja PostgreSQL — produkcyjna; nie podłączać do niej STAGING/preview i nie otwierać publicznej allowlisty.
- SMTP z produkcyjnej usługi raportował `SMTP_AUTH_FAILED` / 535. Test rzeczywistej dostawy i E2E PIN-u nie są zaliczone.
- Nie wykonano zmian w sekretach, DNS, domenach, bazach, planach ani deployu produkcyjnego w ramach porządkowania PR.

**Decyzja:** RC1 pozostaje kandydatem do odbioru, nie jest gotowy do merge do `main` ani do wdrożenia dla uczniów.


### Historyczny snapshot CI PR #20 — 19.12.2026

HEAD PR #20 w tym historycznym snapshotie: `ef1f7de5778bbfd2e178627dc0cf1563a57d8f44` (nie jest to bieżący HEAD).

- PR run `50540725163` — admin bootstrap: **success**.
- PR run `50540725095` — workflow PostgreSQL: **success jako kontrola warunkowa**, ale kroki instalacji, npm audit, podstawowych kontroli, testów PostgreSQL i Docker zostały **skipped**, ponieważ bazowe `staging` nie zawiera wymaganych plików.
- Tego wyniku nie wolno opisywać jako zaliczenia testów PostgreSQL ani pełnego CI aplikacji.
- PR #20 nadal Open / Ready for review / mergeable. Formalne review i wątki review: 0. Niezależne zatwierdzenie nadal wymagane przed merge.


### Zasada aktualnego HEAD po aktualizacjach rejestru

Powyższe identyfikatory HEAD i runów CI są datowanymi snapshotami. Ponieważ aktualizacja dokumentacji tworzy nowe commity na gałęzi PR #20, **nie traktuj żadnego starszego SHA ani jego statusu CI jako potwierdzenia aktualnego HEAD**. Przed merge zawsze pobierz bieżące `head.sha` z metadanych PR #20 i sprawdź oba workflow PR dla dokładnie tego SHA. Jeżeli run jest w toku lub nie istnieje, etap CI pozostaje niepotwierdzony. Wynik warunkowy ze skipped krokami nie jest pełnym testem PostgreSQL.


## Audyt aktualizacyjny GitHub — 23.12.2026 (snapshot przed integracją PR #7 ze `staging`)

Ten wpis dokumentuje stan PR #7 przed ręczną integracją z `staging`. Nie opisuje stanu po scaleniu branchy; aktualizacja po integracji znajduje się w dalszej części rejestru.

### Issue #26 — zidentyfikowana podatność npm

- Audyt historycznej rewizji PR #25 `d1edb67bb951b6cea5b7b7696c38d1aac94b5263` i aktualnego `staging` odtworzył 1 podatność high w bezpośredniej zależności produkcyjnej `nodemailer`.
- Bieżący `staging` deklaruje `nodemailer ^6.10.1`; odizolowany runner rozwiązał dokładnie wersję **6.10.1**. Pakiet występuje jako `node_modules/nodemailer`, `isDirect=true`; wykorzystywany jest w `server.js` do transportu SMTP i wysyłania wiadomości odzyskiwania. Nie jest to wyłącznie zależność developerska.
- Grupa npm audit zawiera high advisory m.in.: GHSA-rcmh-qjqh-p98v (DoS w addressparser), GHSA-p6gq-j5cr-w38f (message-level raw / file access / SSRF), GHSA-2x7j-588g-ccc2 (DoS w addressparser), GHSA-v53p-9fqp-m79j (regex backtracking / DoS) i GHSA-r7g4-qg5f-qqm2 (walidacja certyfikatu TLS OAuth2). Raport wykazuje `1 high`, `0 critical`; naprawa proponowana przez npm jako `11.1.0` jest aktualizacją major.
- Gałąź tego PR zawiera celowaną aktualizację do `nodemailer ^10.4.0`, a lockfile przypina `10.5.0`. Na tej wersji aktualny `npm ci` + `npm audit` daje **0 podatności**; nie zastosowano `npm audit fix --force`.
- Run macierzy audytu: `51416998571` — `Audit current-staging` i `Audit historical-pr25-d1edb67` zakończyły się failure, ponieważ poprawnie wykryły high; `Audit pr7-feature` zakończył się success. To oczekiwane wyniki audytu bezpieczeństwa, nie błąd testera.
- **Issue #26 pozostaje otwarte** do czasu dostarczenia poprawki na `staging` i ponownego potwierdzenia na tej gałęzi braku high/critical.

### PR #7 — CI dla dokładnego HEAD i kontrola kodu

Bieżący HEAD w momencie audytu: `202781bf0701898be4a634a350d854d186c50000`; base PR: `staging`.

| Workflow | Event | Run ID | Wynik |
|---|---|---:|---|
| PostgreSQL integration | pull_request | 50632998493 | success — 24/24 testy, 0 skipped |
| Admin bootstrap | pull_request | 50632998470 | success — 1/1 test |
| PostgreSQL integration | push | 50632992778 | success |
| Admin bootstrap | push | 50632992736 | success |

Dla PostgreSQL run log potwierdza Node.js 22, PostgreSQL 16, `npm ci` (125 pakietów, 0 podatności), `npm audit --audit-level=high`, `npm run check`, 24/24 testy (0 failed, 0 skipped) i udany produkcyjny build Docker.

Przegląd kodu potwierdził: wymóg `DATABASE_URL` w produkcji; testowy guard dopuszczający wyłącznie lokalny PostgreSQL o dozwolonej nazwie; transakcje z rollback; `SELECT ... FOR UPDATE` dla limitów wydarzeń; losowe tokeny sesyjne w cookie HttpOnly/Secure/SameSite, podpis HMAC i hash tokenu w DB; backup z umask 077 i SHA-256; restore wyłącznie do pustej lokalnej bazy testowej i bez `DROP`/`--clean`.

**Otwarte ustalenie P2:** `server.js` nie rejestruje obsługi `SIGTERM`/`SIGINT`, nie zamyka kontrolowanie HTTP servera i nie czeka na zakończenie pracy recovery-mail worker przed `db.close()`. Moduł DB udostępnia `close()`, lecz przy normalnym sygnale zakończenia nie ma ścieżki drain/shutdown. Nie wprowadzono nieprzetestowanego patcha; wymaga to osobnej poprawki i testu SIGTERM z aktywnym workerem.

### Synchronizacja z aktualnym staging — historyczny snapshot przed integracją (23.12.2026)

- Merge base: `b7235c7ec3d874c46fefe4a3f7cb4f3cdb12c0b6`.
- PR #7 jest 251 commitów ahead i 10 behind aktualnego `staging`; GitHub zgłasza `mergeable=false`, `rebaseable=false`, `mergeable_state=dirty`.
- Od merge base do `staging` weszło 10 commitów zmieniających 5 plików: dwa workflow CI, `docs/PROJECT_STATUS.md`, `docs/PULL_REQUESTS.md` oraz nowy raport retrospektywny PR #20.
- Próba kontrolna kierunku `staging → feat/postgres-backend-migration` w tymczasowym PR #28 również uzyskała `mergeable_state=dirty`. Konflikty dotyczą plików workflow i dokumentacji edytowanych po obu stronach.
- Nie wykonano synchronizacji branchy, merge, force-push ani nadpisania cudzych commitów. Zgodnie z zasadą bezpieczeństwa synchronizacja wymaga ręcznego rozwiązania konfliktów i ponownego przeglądu diff.

### Formalny review i środowisko

- W odczycie PR #7: 0 formalnych recenzji, 0 wątków review, brak żądanych reviewerów. Niezależny review pozostaje otwartym warunkiem.
- Testowy Render PR #7 korzysta z osobnej bazy PostgreSQL 16 Free, wygasającej 19.01.2027; nie jest to trwałe STAGING.
- Nie zmieniono produkcyjnego Render service, produkcyjnej bazy, sekretów, DNS, domen ani deployu. Nie wykonano zapytań ani migracji do produkcyjnej bazy.
- W tym snapshotie PR #7 pozostawał Draft / Open / Unmerged i był zablokowany konfliktem branchy. Aktualny stan po integracji opisuje kolejny wpis rejestru.


## Synchronizacja PR #7 ze `staging` — wykonana 23.12.2026

**Etap ręcznego rozwiązania konfliktów i synchronizacji zakończony.** Zmiany zostały zapisane w prawdziwym merge commicie, bez przepisywania historii i bez force-push.

### Dowód merge i zachowanie obu historii

- Merge commit: [`1cf3d9cbf719537ed404e9641905358be1b3b37d`](https://github.com/koksik-gf/Glos-Uczniow/commit/1cf3d9cbf719537ed404e9641905358be1b3b37d).
- Pierwszy rodzic — poprzedni HEAD `feat/postgres-backend-migration`: `0b3e4c6ff96375d6cee7d44592838e04dc508983`.
- Drugi rodzic — aktualny HEAD `staging`: `7cbd62225e89d9fee2e74a9c4a09e09dcce032d8`.
- Branch został przesunięty fast-forward z oczekiwanym SHA `0b3e4c6ff96375d6cee7d44592838e04dc508983`; GitHub potwierdził sukces.
- Zachowano punkt przywracania: `backup/pr7-before-staging-merge-2026-12-23` → `0b3e4c6ff96375d6cee7d44592838e04dc508983`.
- Po synchronizacji: `behind_by=0`, wspólny merge base = `7cbd62225e89d9fee2e74a9c4a09e09dcce032d8`, GitHub `mergeable=true`.
- PR #7 pozostaje **Open / Draft / Unmerged**. Ten etap włącza `staging` do gałęzi PR #7; nie scala PR #7 do `staging`.

### Pięć plików — decyzje rozstrzygające

| Plik | Sposób rozwiązania |
|---|---|
| `.github/workflows/admin-bootstrap-test.yml` | Połączono triggery branchy ze `staging` z pełną konfiguracją testu bootstrapu z gałęzi PR #7: PostgreSQL 16, `npm ci`, kontrola `server.js` i `db.js`, test integracyjny i odizolowany `GLOS_TEST_DATABASE_URL`. |
| `.github/workflows/postgres-integration.yml` | Zachowano jawne `NOT RUN / NOT VALIDATED` ze `staging` dla brakujących prerequisites, a także pełne kroki feature: npm audit, blokada high, `npm run check`, testy i Docker build. Dla bieżącej gałęzi prerequisites są obecne, więc właściwe testy zostały uruchomione. |
| `docs/PROJECT_STATUS.md` | Zachowano nowszy status PR #20 i PR #25 jako scalonych; zachowano też informacje PR #7 o migracji PostgreSQL, testowej bazie Render, poprawce SQLite, wynikach CI i blokadach wydania. Stare statusy synchronizacji oznaczono jako snapshot historyczny. |
| `docs/PULL_REQUESTS.md` | Zachowano aktualizację kolejności PR i oznaczenia historycznych snapshotów ze `staging`; zachowano szczegółowy snapshot PR #7 sprzed synchronizacji i dodano niniejsze potwierdzenie. |
| `docs/reviews/PR-20-RETROSPECTIVE-REVIEW.md` | Zachowano nowy raport retrospektywny PR #20 ze `staging` bez modyfikowania jego treści. |

### CI dla dokładnego merge commita

Wszystkie cztery workflow zakończyły się **success** dla `1cf3d9cbf719537ed404e9641905358be1b3b37d`:

| Workflow | Zdarzenie | Run | Wynik |
|---|---|---:|---|
| PostgreSQL integration | push | [51420581801](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420581801) | SUCCESS — 24/24 testy, 0 błędów, 0 pominiętych; audit 0; check i Docker build zaliczone |
| Admin bootstrap | push | [51420582131](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420582131) | SUCCESS — 1/1 test |
| PostgreSQL integration | pull_request | [51420596446](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420596446) | SUCCESS — 24/24 testy, 0 błędów, 0 pominiętych; audit 0; check i Docker build zaliczone |
| Admin bootstrap | pull_request | [51420596163](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420596163) | SUCCESS — 1/1 test |

Logi potwierdzają `npm ci` (125 pakietów, 0 podatności), `npm audit --audit-level=high`, `npm run check`, pełne testy PostgreSQL/SQLite oraz build obrazu Docker. Testy bazowe korzystają z efemerycznego PostgreSQL 16 w GitHub Actions, a nie z produkcyjnej bazy Render.

### Render i granice produkcji

- Główna usługa `srv-dbrj47t6e07s73bsl96g` nadal wskazuje `feat/manual-pin-recovery`, auto-deploy OFF, plan `0.5c-512mb`; ostatni live deploy pozostaje `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Testowa usługa PR #7 `srv-dcjtboeq1p3s738aio1g` nadal wskazuje `feat/postgres-backend-migration`, auto-deploy OFF, Free.
- Nie wykonano deployu Render, zmian sekretów, DNS, domen, planów ani konfiguracji baz. Nie wykonano migracji, odczytów ani zapisów na produkcyjnej bazie.
- Samo przesunięcie gałęzi nie uruchomiło wdrożenia, ponieważ auto-deploy obu usług jest wyłączony.

### Bramki wydania — snapshot historyczny sprzed aktualizacji z 23.12.2026

Poniższy stan został zastąpiony przez sekcję „Aktualizacja stanu — 23.12.2026” znajdującą się dalej w tym pliku. Issue #26 i graceful shutdown zostały później domknięte na poziomie kodu/staging, a osobna trwała baza STAGING została uznana za niewymaganą zgodnie z ADR-001. Aktualne blokady to: niezależne review PR #7, ręczna akceptacja testowego wdrożenia oraz świeży backup z rzeczywistym odtworzeniem.

**Decyzja:** etap synchronizacji i ręcznego rozwiązania pięciu plików jest ukończony. PR #7 nie jest scalony do `staging` ani dopuszczony do produkcyjnego wdrożenia.


## Aktualizacja stanu — 23.12.2026, po naprawie Issue #26 i graceful shutdown

Ten wpis jest najnowszym stanem operacyjnym i zastępuje wcześniejsze wzmianki, że Issue #26 i graceful shutdown pozostają otwarte.

### Issue #26 — rozwiązane na staging

- PR [#30](https://github.com/koksik-gf/Glos-Uczniow/pull/30) został scalony do `staging` w commicie `d1657870e699f53a0db77b8b0c9c714b1ec24966`.
- `nodemailer` jest bezpośrednią zależnością zakresu `^10.4.0`; lockfile v3 przypina `10.5.0`.
- Dodano lockfile staging; `npm ci` działa w workflow i Dockerfile.
- CI dokładnego merge commita:
  - [PostgreSQL/dependency checks — push 51424239580](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424239580): success; `npm ci`, audit 0, próg high, `npm run check`, Docker build; test integracyjny PostgreSQL jawnie `NOT RUN / NOT VALIDATED`, ponieważ gałąź staging nie zawiera `tests/postgres.integration.test.js`.
  - [Admin bootstrap — push 51424239733](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424239733): success; test 1/1, audit 0, `npm run check`.
- PR [#30](https://github.com/koksik-gf/Glos-Uczniow/pull/30) został scalony po zielonych workflow PR [51423917530](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51423917530) i [51423917685](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51423917685).
- Issue [#26](https://github.com/koksik-gf/Glos-Uczniow/issues/26) zamknięte jako `completed` z komentarzem zawierającym dowody CI.
- Nie wykonywano deployu Render, nie zmieniano usługi produkcyjnej ani produkcyjnej bazy.

### Graceful shutdown — implementacja i CI

- Dodano `lib/graceful-shutdown.js` i obsługę `SIGTERM`/`SIGINT` w `server.js`.
- Podczas shutdown zatrzymywane jest uruchamianie kolejnych zadań recovery mail, zatrzymywany jest timer workera, aplikacja czeka na zakończenie aktywnego zadania i na zamknięcie HTTP, następnie zamyka transport SMTP i bazę.
- Dodano trzy testy jednostkowe: kolejność i idempotencja sygnałów, błąd zamknięcia HTTP oraz deadline przy zawieszonym workerze.
- Poprawiono synchronizację czasową testu po wykryciu wyścigu w pierwszym przebiegu.
- Dokładny commit z poprawką testu: `1f8b199f85a0dac56dacf255cac241d256f83057`.
- Push CI dla tego SHA: [PostgreSQL workflow 51424328214](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424328214) — success, **27/27 testów, 0 błędów**, audit 0, `npm run check` i Docker build success; [admin bootstrap 51424328212](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424328212) — success, 1/1 test.
- Formalny niezależny review PR #7 nadal nie został wykonany. Poprawka jest technicznie zaimplementowana i ma zielone push CI; jej integracja do staging pozostaje zależna od pełnego review i merge PR #7.

### Aktualne blokady

- PR #7: Open / Draft / Unmerged; niezależne recenzje: 0; wątki review: 0. Review musi pochodzić od innego uprawnionego recenzenta niż autor PR.
- Osobna trwała baza STAGING PostgreSQL: **ZAMKNIĘTE / NIE DOTYCZY** zgodnie z decyzją właściciela i ADR-001. Istniejący płatny PostgreSQL w `My Workspace` jest główną bazą projektu; nie kupować kolejnej instancji. Tymczasowa baza Free PR #7 pozostaje wyłącznie środowiskiem syntetycznych testów.
- Świeży backup/restore: nadal otwarty. Skrypty logicznego backupu i bezpiecznego restore są w repozytorium i mają testy guardów, ale nowego eksportu i rzeczywistego restore nie wykonano.
- Produkcja i jej baza pozostają nienaruszone; nie wykonano deployu.

