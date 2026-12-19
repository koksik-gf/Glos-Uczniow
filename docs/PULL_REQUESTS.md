# Rejestr i kolejność Pull Requestów

Stan: 19.12.2026. Mergeability i CI odnoszą się do konkretnego HEAD; przed kolejną integracją należy je sprawdzić ponownie.

## Aktywne PR-y fundamentu i zależności

| PR | Zakres | Base ← head | Aktualny HEAD | Status |
|---|---|---|---|---|
| #7 | migracja PostgreSQL i utwardzenie | `staging ← feat/postgres-backend-migration` | `b53501e1ecd0ab2ffacde8070484f7ce2a122838` | Draft, mergeable; CI PostgreSQL + Docker success |
| #14 | rola Samorządu i granice uprawnień | `feat/postgres-backend-migration ← feat/council-role-permissions` | `be35ee3db5996bc1c404395d316cc5f4bbbfad5a` | Open, mergeable; CI success |
| #15 | MFA administratora TOTP i kody awaryjne | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | `59b97f89b45c2c1f807fca722f60d9f4a74e4af3` | Draft, mergeable; CI run `50510021535` success; obowiązkowe MFA nadal wymaga decyzji właściciela i szkoły |
| #18 | ręczne odzyskiwanie PIN-u ucznia | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | `87945fa2e0e1187afb3c13518db1908abfdb3c29` | Draft, mergeable; PR/push CI success; SMTP E2E zablokowane |
| #19 | redakcja błędów SMTP i treść ważności PIN-u | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | `1a55fc23fadadbfc522a34673c933d9d33472ac7` | Draft, mergeable; PR/push CI success; rzeczywistej dostawy SMTP nie potwierdzono |
| #20 | dokumentacja środowisk, branchy i procesu wdrożeń | `staging ← chore/infrastructure-governance-2026-12-19` | `59e63e1220a4740912ca1ced555b1be2296e643a` | Ready for review; bootstrap success; workflow PostgreSQL warunkowo pominął testy |
| #21 | bazowe kontrole jakości dla `main` | `main ← chore/main-ci-baseline-2026-12-19` | `16a83c41e32ba94391f7ea8905f8bc9760e8ed67` | Ready for review; Project checks i bootstrap success |

## Potwierdzone przebiegi CI — 19.12.2026

- #7: run `50509372443` — PostgreSQL integration, audit i Docker build **success**; run `50509372447` — admin bootstrap **success**.
- #14: run `50509661818` — audit, testy PostgreSQL i Docker build **success**.
- #18: run `50509768678` (PR) i `50509762466` (push) — audit, PostgreSQL integration i Docker build **success**.
- #19: run `50509832360` (PR) i `50509827131` (push) — audit, PostgreSQL integration i Docker build **success**.
- #21: run `50508965425` — `npm ci`, `npm audit --audit-level=high`, `npm run check`, Docker build **success**; run `50508965413` — admin bootstrap **success**.
- #15: run `50510021535` — nadal in progress w chwili tego zapisu.
- #20: run `50505972126` zakończył się statusem success, ale krok wykrywania bazowej gałęzi pominął instalację, audit, testy i Docker. Nie jest to zaliczenie testów PostgreSQL. Run `50505972042` — admin bootstrap **success**.

## Pozostałe otwarte PR-y

| PR | Zakres | Base ← head | Status audytu |
|---|---|---|---|
| #4 | profile agentów Programista/Recenzent | `main ← agents/programista-recenzent` | Open, mergeable; brak potwierdzonego aktualnego CI; oddzielna decyzja właściciela |
| #5 | starsze poprawki prywatności/wydarzeń/testów | `main ← fix/audit-privacy-testing` | Draft, konfliktowy; nie zamykać bez porównania unikalnych zmian |
| #9 | raportowanie CSP | `feat/postgres-backend-migration ← fix/csp-reporting-and-privacy-safe-logging` | Draft, mergeable; HEAD `67fe3dc9114975ce62b79931fc9297e74da1a81e`; CI run `50510927133` success (audit, PostgreSQL, CSP tests, Docker); manual review i odbiór STAGING wymagane |

## Zintegrowane prace — nie mylić z merge do main

PR #1, #2, #3 i #6 zostały scalone do `main`.

PR #8, #10, #11, #12, #13, #16 i #17 zostały scalone do `feat/postgres-backend-migration`, a nie do `main`.

Merge commity aktualizujące historię zależnych gałęzi (#7 → #14/#18 → #19 oraz #14 → #15) nie scalają PR-ów do ich bazowych gałęzi wydaniowych. Żaden z PR-ów #7, #14, #15, #18, #19, #20 ani #21 nie został scalony w ramach audytu.

## Kolejność dalszej integracji

1. #7 — niezależny review, rzeczywisty staging PostgreSQL i ręczny odbiór.
2. #14 — niezależny review oraz odbiór granic danych/uprawnień na STAGING.
3. #18/#19 — odblokowanie SMTP, test kontrolowanej skrzynki, pełny E2E PIN-u.
4. #15 — wyłącznie po świadomej decyzji właściciela i szkoły dotyczącej obowiązkowego MFA.
5. #20/#21 — review i integracja dokumentacji/quality gates po zweryfikowaniu aktualnych warunków.

Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone. Nie usuwaj branchy, nie zmieniaj base bez porównania commitów i nie traktuj testów CI jako manualnego odbioru na Render.


## Integracja CSP — 19.12.2026

- PR #9 został zaktualizowany względem aktualnej bazy PostgreSQL bez force-push. Aktualny HEAD `67fe3dc9114975ce62b79931fc9297e74da1a81e`, mergeable.
- GitHub Actions run `50510927133`: instalacja `npm ci`, audit high, pełne testy `npm test` (PostgreSQL i CSP) oraz Docker build — **success**.
- CSP Report-Only nie egzekwuje polityki i nadal dopuszcza obecny inline JavaScript; przejście do enforce wymaga osobnej refaktoryzacji.
- Nie wykonano deployu Render ani niezależnego review.


## Ostatni przebieg dokumentacji — 19.12.2026

Dla HEAD `29b554258877206d1efe9912829d926abadfd0db`:
- run `50511244580`, admin bootstrap: **success**.
- run `50511244634`, workflow PostgreSQL: **success jako kontrola warunkowa**, ale krok wykrywania kodu PostgreSQL na bazowym `staging` wybrał ścieżkę pominięcia. Instalacja, audit, testy aplikacji/PostgreSQL oraz Docker build zostały oznaczone jako skipped. Nie jest to zaliczenie tych testów.


## Korekta statusu #20 i #21 — aktualny HEAD 19.12.2026

- #20 jest Open, Ready for review, mergeable=true, nie scalony. Nie ma formalnych recenzji ani wątków review. Run `50511366729` — bootstrap success; run `50511366706` — workflow warunkowy success, ale `npm ci`, audit, testy aplikacji/PostgreSQL i Docker zostały skipped, ponieważ kod migracji nie znajdował się w bazowym `staging`.
- #21 jest Open, Ready for review, mergeable=true, nie scalony. Nie ma formalnych recenzji ani wątków review. Run `50508965425` — `npm ci`, audit high, `npm run check` i Docker build success; run `50508965413` — bootstrap success.
- Żaden z tych statusów nie zastępuje niezależnego review. Nie scalono ani nie wdrożono tych PR-ów.
