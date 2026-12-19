# Rejestr i kolejność Pull Requestów

Stan audytu: 19.12.2026 po scaleniu PR #21. Statusy PR i CI odnoszą się do wskazanego HEAD; przed kolejną integracją należy je odczytać ponownie z GitHub.

## Aktywne PR-y fundamentu i zależności

| PR | Zakres | Base ← head | Aktualny HEAD | Status |
|---|---|---|---|---|
| #7 | migracja PostgreSQL i utwardzenie | `staging ← feat/postgres-backend-migration` | `b53501e1ecd0ab2ffacde8070484f7ce2a122838` | Open / Draft / mergeable; CI PostgreSQL + audit + Docker success; brak odbioru Render STAGING |
| #14 | rola Samorządu i granice uprawnień | `feat/postgres-backend-migration ← feat/council-role-permissions` | `be35ee3db5996bc1c404395d316cc5f4bbbfad5a` | Open / Ready for review / mergeable; CI success; wymaga manualnego odbioru |
| #15 | MFA administratora TOTP i kody awaryjne | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | `59b97f89b45c2c1f807fca722f60d9f4a74e4af3` | Open / Draft / mergeable; obowiązkowe MFA wymaga decyzji właściciela i szkoły |
| #18 | ręczne odzyskiwanie PIN-u ucznia | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | `87945fa2e0e1187afb3c13518db1908abfdb3c29` | Open / Draft / mergeable; CI success; SMTP E2E zablokowane |
| #19 | redakcja błędów SMTP i treść ważności PIN-u | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | `1a55fc23fadadbfc522a34673c933d9d33472ac7` | Open / Draft / mergeable; CI success; brak potwierdzonej dostawy SMTP |
| #20 | dokumentacja środowisk, branchy i procesu wdrożeń | `staging ← chore/infrastructure-governance-2026-12-19` | aktualny HEAD widoczny w metadanych PR #20 | Open / Ready for review / mergeable; bootstrap success; pełne testy PostgreSQL skipped warunkowo, bo baza `staging` nie zawiera jeszcze migracji |
| #9 | CSP Report-Only i bezpieczne raportowanie | `feat/postgres-backend-migration ← fix/csp-reporting-and-privacy-safe-logging` | `67fe3dc9114975ce62b79931fc9297e74da1a81e` | Open / Draft / mergeable; CI PostgreSQL/CSP/Docker success; review i staging acceptance wymagane |

## Pozostałe PR-y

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

## Kolejność dalszej integracji

1. #20 — niezależne review i integracja dokumentacji/workflow do `staging`.
2. #7 — przygotowanie izolacji PostgreSQL dla STAGING, niezależne review, integracja migracji i ręczny odbiór.
3. #14 — niezależne review oraz odbiór granic danych/uprawnień na STAGING.
4. #18/#19 — poprawa SMTP, test kontrolowanej skrzynki i pełny E2E PIN-u.
5. #9 — review CSP i weryfikacja Report-Only na STAGING.
6. #15 — wyłącznie po świadomej decyzji właściciela i szkoły dotyczącej obowiązkowego MFA.
7. #4/#5 — decyzja, czy zachować, poprawić czy zamknąć po sprawdzeniu unikalnych commitów.

Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone. Nie usuwaj branchy, nie zmieniaj base bez porównania commitów i nie traktuj testów CI jako manualnego odbioru na Render.
