> **Decyzja infrastrukturalna właściciela (23.12.2026):** główną i trwałą bazą projektu jest już opłacony Render PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a` w `My Workspace`. Nie tworzyć drugiej płatnej bazy STAGING. Etap wyboru i zapewnienia głównego PostgreSQL jest **ZAMKNIĘTY**; testy PR pozostają odizolowane i syntetyczne. [ADR-001](decisions/ADR-001-PRIMARY-RENDER-POSTGRES.md).

> **Bieżący rejestr stanu projektu i blokad:** [docs/PROJECT_STATUS.md](PROJECT_STATUS.md). Sekcje oznaczone datą 19.12.2026 są snapshotami historycznymi. Aktualny stan PR #20/#25, wyjątek jednoosobowego maintainer-a i wyniki CI opisuje sekcja 8 rejestru projektu. Bieżący HEAD i checks zawsze weryfikuj bezpośrednio w GitHub.

# Rejestr i kolejność Pull Requestów

Stan poniższych tabel i pierwszej kolejności integracji: snapshot historyczny z 19.12.2026 po scaleniu PR #21. Aktualizację 22.12.2026 zawiera sekcja „Obowiązująca kolejność — aktualizacja 22.12.2026”; przed każdą integracją odczytaj aktualny HEAD i CI z GitHub.

## Historyczny snapshot PR-ów fundamentu i zależności — 19.12.2026

| PR | Zakres | Base ← head | Aktualny HEAD | Status |
|---|---|---|---|---|
| #7 | migracja PostgreSQL i utwardzenie | `staging ← feat/postgres-backend-migration` | `b53501e1ecd0ab2ffacde8070484f7ce2a122838` | Open / Draft / mergeable; CI PostgreSQL + audit + Docker success; brak odbioru Render STAGING |
| #14 | rola Samorządu i granice uprawnień | `feat/postgres-backend-migration ← feat/council-role-permissions` | `be35ee3db5996bc1c404395d316cc5f4bbbfad5a` | Open / Draft / mergeable; CI success; wymaga manualnego odbioru |
| #15 | MFA administratora TOTP i kody awaryjne | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | `59b97f89b45c2c1f807fca722f60d9f4a74e4af3` | Open / Draft / mergeable; obowiązkowe MFA wymaga decyzji właściciela i szkoły |
| #18 | ręczne odzyskiwanie PIN-u ucznia | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | `87945fa2e0e1187afb3c13518db1908abfdb3c29` | Open / Draft / mergeable; CI success; SMTP E2E zablokowane |
| #19 | redakcja błędów SMTP i treść ważności PIN-u | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | `1a55fc23fadadbfc522a34673c933d9d33472ac7` | Open / Draft / mergeable; CI success; brak potwierdzonej dostawy SMTP |
| #20 | dokumentacja środowisk, branchy i procesu wdrożeń | `staging ← chore/infrastructure-governance-2026-12-19` | aktualny HEAD widoczny w metadanych PR #20 | Open / Ready for review / mergeable; bootstrap success; pełne testy PostgreSQL skipped warunkowo, bo baza `staging` nie zawiera jeszcze migracji |
| #9 | CSP Report-Only i bezpieczne raportowanie | `feat/postgres-backend-migration ← fix/csp-reporting-and-privacy-safe-logging` | `67fe3dc9114975ce62b79931fc9297e74da1a81e` | Open / Draft / mergeable; CI PostgreSQL/CSP/Docker success; review i staging acceptance wymagane |

## Pozostałe PR-y — snapshot z 19.12.2026

| PR | Zakres | Status |
|---|---|---|
| #4 | profile agentów Programista/Recenzent | Open; mergeability i aktualne CI niepotwierdzone; wymaga decyzji, czy nadal potrzebne |
| #5 | starsze poprawki prywatności/wydarzeń/testów | Open / Draft; mergeability niepotwierdzone; wymaga porównania unikalnych zmian przed decyzją |

## Potwierdzone przebiegi CI

- #7: run `50509372443` — PostgreSQL integration, audit i Docker build **success**; run `50509372447` — admin bootstrap **success**.
- #14: run `50509661818` — audit, testy PostgreSQL i Docker build **success**.
- #18: run `50509768678` (PR) i `50509762466` (push) — audit, PostgreSQL integration i Docker build **success**.
- #19: run `50509832360` (PR) i `50509827131` (push) — audit, PostgreSQL integration i Docker build **success**.
- #20: dla HEAD `0cda6fbbe04f08fd81925fab4e3f7128fea79e4f`, run `50515608722` — admin bootstrap **success**. Run `50515608684` — workflow PostgreSQL **success jako kontrola warunkowa**, ale instalacja, audit, testy aplikacji/PostgreSQL i Docker zostały **skipped** po wykryciu braku `package-lock.json` i `tests/postgres.integration.test.js` w bazowym `staging`. Nie jest to zaliczenie testów integracyjnych.
- #21: PR został scalony; merge commit `075c1e11c4b4fc81f461e49dc0fde2db65d117ac`. Dla scalonego commita run `50516085060` (Project checks) i `50516084971` (admin bootstrap) — oba **success**. Po dodatkowej poprawce bootstrap workflow używa `npm ci`; run PR `50515741393` i `50515741470` również zakończyły się **success**.
- #15: CI `50510021535` — sukces na aktualizacji wskazanej w audycie; stan PR nadal Draft.

## Zintegrowane prace — nie mylić z merge do main

- PR #21 został scalony do `main` (merge commit `075c1e11c4b4fc81f461e49dc0fde2db65d117ac`).
- PR #1, #2, #3 i #6 zostały wcześniej scalone do `main`.
- PR #8, #10, #11, #12, #13, #16 i #17 zostały scalone do `feat/postgres-backend-migration`, a nie do `main`.
- Merge commity aktualizujące historię zależnych gałęzi (#7 → #14/#18 → #19 oraz #14 → #15) nie scalają PR-ów do ich bazowych gałęzi wydaniowych.

## Stan Render po merge PR #21

- Render STAGING (`srv-dbdn91mq1p3s739708u0`) automatycznie wdrożył commit `075c1e11...`: deploy `dep-dcjbnhbl550s73aa7e30`, status `live`.
- Render STAGING nadal jest skonfigurowany na gałąź `main` i używa SQLite (`DB_PATH`); nie jest odbiorem migracji PostgreSQL.
- Render PRODUCTION (`srv-dbrj47t6e07s73bsl96g`) nie był wdrażany; auto-deploy pozostaje wyłączony.

## Historyczna kolejność dalszej integracji — snapshot 19.12.2026

1. #20 — niezależne review i integracja dokumentacji/workflow do `staging`.
2. #7 — przygotowanie izolacji PostgreSQL dla STAGING, niezależne review, integracja migracji i ręczny odbiór.
3. #14 — niezależne review oraz odbiór granic danych/uprawnień na STAGING.
4. #18/#19 — poprawa SMTP, test kontrolowanej skrzynki i pełny E2E PIN-u.
5. #9 — review CSP i weryfikacja Report-Only na STAGING.
6. #15 — wyłącznie po świadomej decyzji właściciela i szkoły dotyczącej obowiązkowego MFA.
7. #4/#5 — decyzja, czy zachować, poprawić czy zamknąć po sprawdzeniu unikalnych commitów.

Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone. Nie usuwaj branchy, nie zmieniaj base bez porównania commitów i nie traktuj testów CI jako manualnego odbioru na Render.


## Stan operacyjny — audyt wieczorny 19.12.2026

Ta sekcja uzupełnia wcześniejszy snapshot o stan zweryfikowany bezpośrednio w GitHub i Render wieczorem 19.12.2026.

### PR #20 — dokumentacja i CI (aktualizacja 19.12.2026)
- Dokładny HEAD i SHA bazowego `staging` pobieraj każdorazowo z [metadanych PR #20](https://github.com/koksik-gf/Glos-Uczniow/pull/20); ostatnie przebiegi CI dopasuj po identycznym `head_sha`.
- Ostatni zarejestrowany snapshot przed kolejną korektą dokumentacji: HEAD `1527895abbad09484e9c9cfbeab895eaed902824`; admin bootstrap `50530791589` success, PostgreSQL `50530791532` success jako kontrola warunkowa, przy czym audit/check/testy PostgreSQL/Docker były skipped.
- Brak formalnych recenzji, wątków review i zgłoszonych recenzentów — niezależne review nadal wymagane przed merge.
- GitHub branch metadata zgłasza `protected=false` dla `main` i `staging`; standardowa ochrona tych gałęzi nie jest aktywna.

### PR #7 — migracja PostgreSQL
- HEAD: `262538fa722e37630d3ef54bb7df8c2d3f4dafce`; PR: Open / Draft / mergeable.
- Najnowszy workflow push PostgreSQL `50525654385` oraz bootstrap administratora `50525654383`: success. PostgreSQL CI: 23/23 testów, 0 błędów, 0 pominiętych; audit i Docker build zaliczone.
- Dla bieżącego HEAD nie uzyskano osobnego przebiegu zdarzenia `pull_request`; nie należy dopisywać takiego potwierdzenia.
- Brakuje odizolowanej testowej instancji PostgreSQL na Render i odbioru przeglądarkowego. PR pozostaje Draft.

### PR #23 — integracja uprawnień Samorządu z ręcznym odzyskiwaniem PIN-u
- HEAD: `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`; base: `feat/manual-pin-recovery`; PR: Open / Draft / mergeable.
- CI PR `50525685441` i CI push `50525680897`: success. Potwierdzono 38/38 testów, 0 błędów, 0 skipped, `npm audit` bez wykrytych podatności i udany build Docker.
- Brak formalnych recenzji i wątków review. Zmiany obejmują 28 plików, w tym backend, role, logowanie i PIN — niezależny review oraz test ręczny trzech ról nadal wymagane.
- Preview Render `srv-dcjd2v8u01pc73c26ck0` (`glos-uczniow-pr23-preview`) jest live na gałęzi integracyjnej, ale działa na Free i SQLite z `DB_PATH`; nie ma `DATABASE_URL` ani SMTP. To preview UI/testów syntetycznych, **nie formalny STAGING PostgreSQL** i nie miejsce na prawdziwe dane uczniów.

### Główna usługa PRODUCTION — stan zweryfikowany
- Usługa: `srv-dbrj47t6e07s73bsl96g`; aktywna, region Frankfurt, plan `0.5c-512mb`, health check `/api/health`, auto-deploy wyłączony.
- Ostatni live deploy: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- HEAD gałęzi `feat/manual-pin-recovery`: `87945fa2e0e1187afb3c13518db1908abfdb3c29`. Porównanie z live commitem wykazało 6 commitów ahead i wyłącznie 4 dodatnie linie w `.github/workflows/postgres-integration.yml`; nie ma różnic w kodzie aplikacji. Nie ma powodu uruchamiać produkcyjnego deployu wyłącznie po to, aby dostarczyć zmianę workflow CI.
- Najnowsze logi nadal pokazują `SMTP_AUTH_FAILED` (535); skonfigurowanie transportu nie oznacza poprawnego uwierzytelnienia ani dostarczenia wiadomości.
- Domena `xn--gos-uczniw-obb35g.pl` pozostaje przypisana docelowo przez właściciela, ale status jej dodania/weryfikacji w Render nie został potwierdzony w dostępnych metadanych.


## Historyczny snapshot kontroli PR #20 — 19.12.2026

Zapis powyżej odzwierciedla stan PR po ostatniej aktualizacji gałęzi. Nie uznawaj etapu za ukończony, dopóki formalnego zatwierdzenia nie wystawi niezależna osoba z uprawnieniami do repozytorium. `mergeable=true` oznacza wyłącznie techniczną możliwość scalenia i nie zastępuje review ani odbioru.


---

## Snapshot kanonicznego stanu po uporządkowaniu PR — 19.12.2026

Ta sekcja **zastępuje wcześniejsze tabele statusów PR i kolejności integracji** w historycznych snapshotach powyżej. Status należy ponownie sprawdzać w GitHub przed każdym merge.

### Otwarte PR-y

| PR | Rola w wydaniu | Base ← head | Aktualny stan |
|---|---|---|---|
| [#20](https://github.com/koksik-gf/Glos-Uczniow/pull/20) | Governance, dokumentacja i CI staging | `staging ← chore/infrastructure-governance-2026-12-19` | Open / Ready for review / mergeable; niezależne review: 0 |
| [#7](https://github.com/koksik-gf/Glos-Uczniow/pull/7) | Fundament PostgreSQL — korzeń stosu RC1 | `staging ← feat/postgres-backend-migration` | Open / Draft / mergeable; HEAD `262538fa722e37630d3ef54bb7df8c2d3f4dafce` |
| [#23](https://github.com/koksik-gf/Glos-Uczniow/pull/23) | Jedyny zbiorczy kandydat funkcjonalny RC1 | `feat/postgres-backend-migration ← integrate/council-permissions-pin-recovery-2026-12-19` | Open / Draft / mergeable; GitHub `mergeable_state=clean`; HEAD `086ed540d0f44ebbd3461c2c8f1bed0850c4d919` |
| [#15](https://github.com/koksik-gf/Glos-Uczniow/pull/15) | Opcjonalne TOTP MFA, poza RC1 | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | Open / Draft; wymaga osobnej decyzji właściciela i szkoły |
| [#4](https://github.com/koksik-gf/Glos-Uczniow/pull/4) | Dokumentacja profili agentów, poza RC1 | `main ← agents/programista-recenzent` | Open / Draft; brak aktualnego CI |

### Zamknięte jako zastąpione — bez merge i bez usuwania branchy

- #14 — rola Samorządu i granice uprawnień; zawarte w #23.
- #18 — ręczne odzyskiwanie PIN-u 72h; zawarte w #23.
- #19 — bezpieczne logi SMTP i treść ważności PIN-u; zawarte w #23.
- #9 — CSP Report-Only i odbiornik raportów; zawarte w #23.
- #5 — starsze poprawki prywatności opinii i walidacji wydarzeń; zachowane w późniejszym kodzie RC1, z nowszymi testami.

Wszystkie powyższe PR-y mają komentarz wyjaśniający zastąpienie. Ich gałęzie i commity nie zostały usunięte. PR-y nie zostały scalone przez samo zamknięcie.

### Dowody CI i ich ograniczenia

- #20, HEAD `e7c097889f5d69fbc9a8d7d1117685171157ddce`: admin bootstrap run `50531960980` — success. PostgreSQL run `50531961002` — workflow zakończył się success jako kontrola warunkowa, ale testy aplikacji/PostgreSQL, audit i Docker zostały pominięte z powodu braku wymaganych plików w bazowym `staging`. **Nie jest to zaliczenie integracji PostgreSQL.**
- #7, HEAD `262538fa722e37630d3ef54bb7df8c2d3f4dafce`: push PostgreSQL run `50525654385` — success, 23/23 testów, 0 skipped; admin bootstrap `50525654383` — success. Nie znaleziono PR-event workflow dla dokładnie tego HEAD.
- #23, HEAD `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`: PR workflow `50525685441` — success; raport integracji wskazuje 38/38 testów, 0 skipped, audit bez wykrytych podatności i Docker build success. Wynik pochodzi z tego HEAD; po retargetowaniu base wymagany jest świeży PR CI dla aktualnego base przed merge.
- PR #20 i #23 nie mają jeszcze formalnych recenzji ani wątków review według ostatniego odczytu GitHub.

### Obowiązująca kolejność — aktualizacja 22.12.2026

1. #20/#25 — etap dokumentacji/governance zamknięty po scaleniu PR #25. Przegląd techniczny wykonał jedyny maintainer; brak niezależnego recenzenta został jawnie zaakceptowany wyłącznie dla zmian dokumentacyjnych/CI. Nie jest to formalne `APPROVE` ani niezależna recenzja. Alert zależności z issue #26 i PostgreSQL `NOT VALIDATED` pozostają osobnymi blokadami wydania.
2. #7 — świeży PR CI, niezależne review i odbiór migracji na odizolowanym STAGING PostgreSQL.
3. #23 — świeży PR CI po retargetowaniu, niezależne review oraz testy administratora, Samorządu i ucznia na właściwym STAGING.
4. Zamknąć blokady SMTP, backup/restore, PWA, domeny/HTTPS, prywatności i odbioru szkoły.
5. Dopiero po formalnym odbiorze otworzyć PR `staging → main` i uzyskać oddzielną zgodę na produkcyjny deploy.

### Granice wydania RC1

RC1 obejmuje PostgreSQL, rolę Samorządu, ręczne odzyskiwanie PIN-u, poprawki prywatności wydarzeń, CSP Report-Only, testy i bezpieczne zamykanie procesu. **Obowiązkowe TOTP MFA z #15 pozostaje poza RC1.** Produkcja pozostaje na aktualnym live deployu, z wyłączonym auto-deploy; nie używać PR preview ani legacy/demo jako STAGING PostgreSQL.


### Historyczny snapshot CI PR #20 — 19.12.2026

HEAD PR #20 w tym historycznym snapshotie: `ef1f7de5778bbfd2e178627dc0cf1563a57d8f44` (nie jest to bieżący HEAD).

- PR run `50540725163` — admin bootstrap: **success**.
- PR run `50540725095` — workflow PostgreSQL: **success jako kontrola warunkowa**, ale kroki instalacji, npm audit, podstawowych kontroli, testów PostgreSQL i Docker zostały **skipped**, ponieważ bazowe `staging` nie zawiera wymaganych plików.
- Tego wyniku nie wolno opisywać jako zaliczenia testów PostgreSQL ani pełnego CI aplikacji.
- PR #20 nadal Open / Ready for review / mergeable. Formalne review i wątki review: 0. Niezależne zatwierdzenie nadal wymagane przed merge.


### Kontrola PR #20 — 20.12.2026

- Pierwszy odczyt w tej turze wskazywał HEAD `ec6e6ea5d5d946f36405da9a0999460386f8e8a6`; admin bootstrap run `50540914073` zakończył się success, a PostgreSQL run `50540914083` zakończył się success warunkowo z pominięciem właściwych testów backendu.
- Te runy nie potwierdzają późniejszych commitów dokumentacji. Aktualny `head.sha` i aktualne checks pobieraj z metadanych PR #20.
- Formalne GitHub reviews: 0; wątki review: 0; requested reviewers: brak w odczycie z 20.12.2026. Próba zgłoszenia Copilot przez dostępną integrację nie utworzyła widocznego żądania.
- Techniczny przegląd asystenta nie zastępuje formalnego zatwierdzenia przez inną osobę z uprawnieniami do repozytorium.

### Zasada aktualnego HEAD po aktualizacjach rejestru

Powyższe identyfikatory HEAD i runów CI są datowanymi snapshotami. Ponieważ aktualizacja dokumentacji tworzy nowe commity na gałęzi PR #20, **nie traktuj żadnego starszego SHA ani jego statusu CI jako potwierdzenia aktualnego HEAD**. Przed merge zawsze pobierz bieżące `head.sha` z metadanych PR #20 i sprawdź oba workflow PR dla dokładnie tego SHA. Jeżeli run jest w toku lub nie istnieje, etap CI pozostaje niepotwierdzony. Wynik warunkowy ze skipped krokami nie jest pełnym testem PostgreSQL.


## Snapshot PR #7 przed synchronizacją — 23.12.2026

- Aktualny snapshot HEAD przed aktualizacją dokumentacji: `202781bf0701898be4a634a350d854d186c50000`; PR #7 pozostaje Draft/Open, base `staging`.
- CI dla tego SHA: PostgreSQL PR run `50632998493` (24/24, 0 pominiętych), bootstrap PR run `50632998470`; PostgreSQL push run `50632992778`; bootstrap push run `50632992736`. Wszystkie zakończone success.
- Issue #26: źródłem jest bezpośrednia zależność produkcyjna `nodemailer 6.10.1` w `staging` (`1 high`). Gałąź PR #7 zawiera lockfile z `nodemailer 10.5.0`; audyt tej gałęzi wykazuje 0 podatności. Issue należy pozostawić otwarte do czasu potwierdzenia naprawy na `staging`.
- `staging` jest 10 commitów ahead względem wspólnego merge base; feature PR #7 ma 251 commitów ahead i 10 behind. GitHub zgłasza `mergeable=false / dirty`; tymczasowy PR kontrolny #28 wykazał ten sam stan. Bez force-push; synchronizacja zatrzymana do świadomego rozwiązania konfliktów w workflow i dokumentacji.
- Przegląd kodu wykazał brak kontrolowanej obsługi SIGTERM/SIGINT i drain recovery-mail worker (P2). Wymagana odrębna poprawka i test zamykania procesu.
- Formalne GitHub review PR #7: 0 submissions, 0 threads, brak reviewerów. Niezależna recenzja nadal wymagana.
- Produkcja i jej baza nie były modyfikowane; nie wykonano deployu ani testów na bazie produkcyjnej.
- **Decyzja:** PR #7 pozostaje Draft i Unmerged; częściowo zakończony audyt, nierozwiązane synchronizacja, P2 i formalny review.


## Synchronizacja PR #7 ze `staging` — 23.12.2026

- Merge commit: [`1cf3d9cbf719537ed404e9641905358be1b3b37d`](https://github.com/koksik-gf/Glos-Uczniow/commit/1cf3d9cbf719537ed404e9641905358be1b3b37d); rodzice: feature `0b3e4c6ff96375d6cee7d44592838e04dc508983` oraz `staging` `7cbd62225e89d9fee2e74a9c4a09e09dcce032d8`.
- Zachowano backup gałęzi `backup/pr7-before-staging-merge-2026-12-23` z poprzednim HEAD feature `0b3e4c6ff96375d6cee7d44592838e04dc508983`; update gałęzi był fast-forward z kontrolą `expected_sha`, bez force-push.
- Konflikty rozwiązano ręcznie w dwóch workflow CI i dwóch dokumentach; nowy raport `docs/reviews/PR-20-RETROSPECTIVE-REVIEW.md` zachowano z `staging`.
- Po integracji `behind_by=0`, `mergeable=true`; PR #7 pozostał Open / Draft / Unmerged.
- CI dla dokładnego merge SHA: PostgreSQL push [51420581801](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420581801) — 24/24, 0 skipped; admin push [51420582131](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420582131) — 1/1; PostgreSQL PR [51420596446](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420596446) — 24/24, 0 skipped; admin PR [51420596163](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51420596163) — 1/1. Wszystkie cztery workflow: success, npm audit 0, check i Docker build zaliczone.
- Render bez zmian: produkcja nadal na `feat/manual-pin-recovery`, auto-deploy OFF, live deploy bez zmian; testowa usługa PR #7 auto-deploy OFF. Nie wykonano deployu ani działań na produkcyjnej bazie.
- Aktualne bramki po późniejszej aktualizacji z 23.12: niezależne review PR #7, ręczny odbiór testowej usługi oraz świeży backup i rzeczywisty restore. Issue #26 jest zamknięte po PR #30; graceful shutdown ma implementację i testy w PR #7; osobna trwała baza STAGING nie jest wymagana zgodnie z ADR-001.


## Aktualizacja statusu — 23.12.2026

- [Issue #26](https://github.com/koksik-gf/Glos-Uczniow/issues/26) — **CLOSED / completed** po scaleniu PR [#30](https://github.com/koksik-gf/Glos-Uczniow/pull/30) do `staging`; Nodemailer 10.5.0, lockfile v3, `npm ci`, audit 0; staging CI: [51424239580](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424239580), [51424239733](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424239733). PostgreSQL integration na staging jest jawnie `NOT RUN / NOT VALIDATED`, a nie zaliczona.
- PR #7 zawiera implementację graceful shutdown SIGTERM/SIGINT, worker drain i testy. Dokładny push CI [51424328214](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424328214): 27/27 testów, audit 0, check i Docker build success; bootstrap [51424328212](https://github.com/koksik-gf/Glos-Uczniow/actions/runs/51424328212): 1/1.
- PR #7 pozostaje Open / Draft / Unmerged. Niezależne review nie jest dostępne od autora PR i nadal wymaga innego uprawnionego recenzenta.
- Osobna trwała baza STAGING PostgreSQL: **zamknięte / nie wymaga realizacji** zgodnie z decyzją właściciela i ADR-001; istniejący opłacany PostgreSQL jest główną bazą projektu. Świeży backup/restore nadal pozostaje otwarty. Nie wykonano działań na produkcyjnej usłudze ani bazie.


## Decyzja właściciela — główny Render PostgreSQL (23.12.2026)

Właściciel potwierdził, że instancja `dpg-dbrj0mtbedkc73dopnk0-a` jest od początku wykupionym i opłacanym głównym serwerem PostgreSQL dla strony Głos Uczniów, a nie tymczasowym stagingiem. Nie ma potrzeby kupowania drugiej trwałej bazy. Ta decyzja zamyka wyłącznie etap zapewnienia głównego serwera; niezależne review PR #7, ręczny odbiór, backup i restore pozostają osobnymi zadaniami. Testowa baza PR #7 ma nadal wyłącznie charakter syntetyczny. Szczegóły i granice bezpieczeństwa: [ADR-001](decisions/ADR-001-PRIMARY-RENDER-POSTGRES.md).
