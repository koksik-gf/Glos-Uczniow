# Głos Uczniów SLO7 — kanoniczny rejestr stanu projektu

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:11d52e7e57b61656c9fc3ca4a905e90f5f5b2eb56bb5c254bac7597f6639d80a -->

**Odbiór PR #7 — 26.12.2026: NO-GO.** [PR #31](https://github.com/koksik-gf/Glos-Uczniow/pull/31) wycofał migrację ze stagingu. Zielony workflow po wycofaniu pomija testy PostgreSQL. [Wyniki, mapa środowisk i procedura odzyskiwania](PR7-2026-12-26.md) oraz [komentarz końcowy](https://github.com/koksik-gf/Glos-Uczniow/pull/7#issuecomment-8093819117) zastępują poniższe historyczne oceny #7. Przypisania Render wymagają ponownego potwierdzenia.

**Aktualizacja audytu — 26.12.2026 (CET): NO-GO dla wydania produkcyjnego.** PR #33 (`8153493111ba900e31b43b81fe46494d27fcebac`) jest wdrożony na testowej usłudze Render `srv-dcjtboeq1p3s738aio1g` jako deploy `dep-dcntkotckfvc73f0kvug` ze statusem LIVE; właściciel potwierdził ręcznie działanie aplikacji. To zalicza tylko wdrożenie i smoke test startu. Konfiguracja usługi Render wskazuje branch `feat/postgres-backend-migration`, podczas gdy head PR #33 ma branch `coderabbit/restore-postgres-pr7`; wdrożony SHA odpowiada HEAD PR, ale pochodzenie deployu wymaga wyjaśnienia przed kolejnym wdrożeniem. Oddzielna testowa baza PostgreSQL `dpg-dcjsv3dbedkc738pgnvg-a` istnieje i ma status `available` (PG16, Free, termin 19.01.2027), lecz mapowania `DATABASE_URL` nie potwierdzono. Bezpośredni odczyt staging DB jest zablokowany pustą allowlistą IP, nie zmieniano sieci; schemat pozostaje niezweryfikowany. Logi staging wskazują `[recovery.mail] configured: no`, więc e-mail/PIN recovery jest BLOCKED. Niezależny odbiór PR #33 zakończono wynikiem NEGATYWNYM (NO-GO): 18 wątków review pozostaje nierozwiązanych; CodeRabbit nie wykonał autofixu z powodu limitu użycia i nie ma nowego commitu ani testów po poprawkach. CI 2/2 na ocenianym SHA nie zastępuje usunięcia usterek. PR #33 pozostaje otwarty i niescalony. PR #32 pozostaje otwarty bez formalnej recenzji; CodeRabbit nie wykonał ponownego review z powodu limitu użycia. Produkcja, produkcyjna baza, ich mapowanie i bieżący stan health/backup nie zostały w tej kontroli potwierdzone; nie wykonywano na nich zmian. Szczegóły: [raport odbioru PR #7 z 26.12](PR7-2026-12-26.md).

**Uwaga o danych poniżej:** tabele, identyfikatory, statusy usług i wyniki w dalszej części tego dokumentu pochodzą z wcześniejszego snapshotu (22.12.2026) i mają wyłącznie wartość historyczną. Nie traktować ich jako aktualnego potwierdzenia roli usługi, mapowania bazy, adresu, SHA, konfiguracji ani zdrowia Render; przed każdą operacją trzeba potwierdzić je ponownie w panelu. Aktualne dowody i blokady mają pierwszeństwo.

**Poprzedni stan rejestru:** 22.12.2026 (CET)

<!-- /coderabbit-ai-generated:v1 -->
**Repozytorium:** `koksik-gf/Glos-Uczniow`  
**Ten dokument jest nadrzędnym, aktualnym rejestrem wykonanych prac, dowodów i otwartych blokad.** Starsze snapshoty w dokumentach operacyjnych należy traktować jako historię; przy rozbieżności pierwszeństwo ma ten plik i najnowszy stan odczytany w GitHub/Render.

## 1. Najważniejsza decyzja o środowiskach

Poniższa tabela jest historycznym snapshotem z 22.12.2026, a nie aktualnym potwierdzeniem mapowania. Historycznie wskazywano Render Service ID `srv-dbrj47t6e07s73bsl96g` i domenę `https://xn--gos-uczniw-obb35g.pl/`; bieżącą rolę usługi, domenę, SHA i powiązanie `DATABASE_URL` należy ponownie potwierdzić w Render przed jakąkolwiek operacją. Nie utożsamiać usług na podstawie samej nazwy/slug.

| Rola | Render Service ID | Adres / branch | Rzeczywisty status |
|---|---|---|---|
| **PRODUCTION — usługa dla uczniów** | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl/`; techniczny URL `https://glos-uczniow-staging.onrender.com`; branch `feat/manual-pin-recovery` | `LIVE`; auto-deploy OFF; paid plan `0.5c-512mb`; Frankfurt; health path `/api/health` |
| Legacy/demo STAGING | `srv-dbdn91mq1p3s739708u0` | `https://glos-uczniow-slo7-demo.onrender.com`; branch `main` | Stara usługa testowa Free + SQLite; nie jest odbiorem migracji PostgreSQL |
| Preview PR #23 | `srv-dcjd2v8u01pc73c26ck0` | `https://glos-uczniow-pr23-preview.onrender.com`; branch `integrate/council-permissions-pin-recovery-2026-12-19` | `LIVE`; Free + SQLite; wyłącznie testy syntetyczne/UI; nie jest trwałym STAGING |
| Jedyna instancja Render PostgreSQL | `dpg-dbrj0mtbedkc73dopnk0-a` | DB `glos_uczniow`; Frankfurt; PostgreSQL 16 | `available`; plan `0.1c-256mb`; dysk 1 GB; traktowana jako PRODUKCJA |

**Twarda zasada:** nie podłączać legacy/demo STAGING ani preview PR #23 do jedynej bazy PostgreSQL. Nie wykonywać migracji, resetu ani testów destrukcyjnych na bazie produkcyjnej. Nie kopiować prawdziwych danych uczniów do preview lub STAGING.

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

- W workspace znaleziono dokładnie jedną instancję PostgreSQL: `dpg-dbrj0mtbedkc73dopnk0-a`.
- Status `available`, wersja 16, Frankfurt, plan `0.1c-256mb`, dysk 1 GB, brak read replicas i HA.
- Zewnętrzna allowlista IP bazy jest pusta. Nie dodano `0.0.0.0/0`; nie należy otwierać publicznego dostępu w celu audytu.
- Nie utworzono osobnej instancji PostgreSQL STAGING. Przed jej utworzeniem trzeba zatwierdzić koszt/plan i sposób izolacji.
- Świeży eksport produkcyjnej bazy i odtworzenie do odrębnej pustej bazy testowej nie zostały wykonane w tej turze. Historyczny lokalny test z listopada nie zastępuje świeżego odbioru.

## 2. Prace ukończone w 100% — dowody

„100%” poniżej oznacza, że dokładnie opisana czynność została wykonana i ma wskazany dowód. **Nie oznacza 100% gotowości aplikacji do udostępnienia uczniom.**

### A. Dokumentacja operacyjna PR #20 — scalona do `staging` (20.12.2026)

Gałąź: `chore/infrastructure-governance-2026-12-19`  
PR: [#20 — porządek środowisk, branchy i procesu wydań](https://github.com/koksik-gf/Glos-Uczniow/pull/20)  
PR #20 został scalony do `staging` 20.12.2026. HEAD PR: `c4029eb55576cd0b69ecf2f95c1c4f4c7ca35e3b`; merge commit: `b7235c7ec3d874c46fefe4a3f7cb4f3cdb12c0b6`. Formalne GitHub reviews przed merge: 0.

| Plik | Rola w pakiecie dokumentacji |
|---|---|
| `docs/PROJECT_STATUS.md` | Kanoniczny rejestr wykonanych prac, dowodów CI i blokad |
| `docs/ENVIRONMENTS.md` | Mapowanie produkcji, legacy/demo, preview i baz danych |
| `docs/BRANCHING_STRATEGY.md` | Strategia gałęzi, zależności PR i zasady integracji |
| `docs/DEPLOYMENT.md` | Kontrolowana procedura testów i wdrożeń |
| `docs/PULL_REQUESTS.md` | Rejestr aktywnych PR-ów i kolejności integracji |
| `CONTRIBUTING.md` | Zasady pracy kolejnych programistów i recenzentów |
| `README.md` | Odsyłacz do aktualnego rejestru i ostrzeżenie o historycznej instrukcji 1.3 |

Początkowe commity tworzące dokumenty pozostają w historii Git. Po scaleniu PR #20 dokumenty są częścią gałęzi `staging`; nie zostały wdrożone do produkcji przez ten merge.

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

### C. CI PostgreSQL PR #7 — 100% zaliczonych testów push dla bieżącego HEAD

PR: [#7 — migracja backendu PostgreSQL](https://github.com/koksik-gf/Glos-Uczniow/pull/7)  
HEAD: `262538fa722e37630d3ef54bb7df8c2d3f4dafce`.

- PostgreSQL push run `50525654385`: success; 23/23 testów, 0 błędów, 0 pominiętych; audit i Docker build zaliczone.
- Admin bootstrap run `50525654383`: success.
- Dla tego HEAD nie znaleziono osobnego przebiegu zdarzenia `pull_request`; wynik push CI nie może być opisywany jako PR workflow.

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
| PR #20/#25 — governance, dokumentacja i CI | PR #20 scalony do `staging`; follow-up PR #25 przejrzany technicznie przez jedynego maintainer-a i przygotowany do scalenia | Etap zamykany w trybie jednoosobowym: brak drugiego recenzenta udokumentowany i jawnie zaakceptowany; nie jest to niezależne review ani formalne `APPROVE`. Audyt PostgreSQL pozostaje `NOT VALIDATED`, a alert zależności jest śledzony osobno w issue #26 |
| PR #7 — PostgreSQL | Kod migracji i testy push CI 23/23; bootstrap success | Osobny PostgreSQL STAGING; niezależne review; ręczny odbiór migracji, danych i backup/restore na testowej bazie |
| PR #23 — Samorząd/PIN/CSP/shutdown | Pełne PR i push CI 38/38; preview Render live | Niezależne review; smoke test admin/Samorząd/uczeń; test granic danych; test na trwałym, odizolowanym stagingu |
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

1. PR #20/#25 — zamknąć etap dokumentacji/governance po scaleniu follow-up PR #25; zastosować udokumentowany wyjątek jednoosobowego maintainer-a, bez przypisywania mu statusu niezależnej recenzji. PostgreSQL `NOT VALIDATED` i issue #26 pozostają oddzielnymi blokadami wydania.
2. Zatwierdzenie kosztu i utworzenie oddzielnej bazy PostgreSQL STAGING; bez połączenia z bazą produkcyjną.
3. Integracja/odbiór PR #7 na odizolowanym STAGING; świeży backup i test restore.
4. Niezależna recenzja PR #23 i test admin/Samorząd/uczeń na trwałym STAGING.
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

**Decyzja:** PR #20 i jego follow-up PR #25 mogą zostać operacyjnie zamknięte po scaleniu PR #25. Wykonano i zapisano przegląd techniczny przez jedynego maintainer-a; brak niezależnego review został jawnie zaakceptowany jako wyjątek dla zmian wyłącznie dokumentacyjnych/CI. Nie twierdzić, że odbyło się niezależne review lub formalne `APPROVE`. Issue #26 (1 podatność high) oraz `NOT VALIDATED` dla PostgreSQL pozostają otwartymi, oddzielnymi blokadami przed odbiorem wydania.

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
| [#20](https://github.com/koksik-gf/Glos-Uczniow/pull/20) | Dokumentacja/governance/CI | `staging ← chore/infrastructure-governance-2026-12-19` | Merged 20.12.2026 (`b7235c7`); formalne review przed merge: 0; retrospektywny review przez inną osobę nadal wymagany |
| [#7](https://github.com/koksik-gf/Glos-Uczniow/pull/7) | Fundament PostgreSQL | `staging ← feat/postgres-backend-migration` | Open / Draft / mergeable; HEAD `262538fa722e37630d3ef54bb7df8c2d3f4dafce` |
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
