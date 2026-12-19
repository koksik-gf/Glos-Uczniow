# Rejestr i kolejność Pull Requestów

Stan odczytany 19.12.2026. CI i mergeability są chwilowym stanem konkretnego commita — sprawdzaj ponownie przed integracją.

## Otwarte PR-y

| PR | Zakres | Base → head | Status audytu |
|---|---|---|---|
| #4 | profile agentów Programista/Recenzent | `main` ← `agents/programista-recenzent` | Otwarty, mergeable; bez wykrytego przebiegu CI. Niezależny, wymaga decyzji czy profile nadal są potrzebne. |
| #5 | starsze poprawki prywatności/wydarzeń/testów | `main` ← `fix/audit-privacy-testing` | Draft, konfliktowy; nie zamykać przed porównaniem unikalnych poprawek z nowszymi zmianami. |
| #7 | migracja PostgreSQL i utwardzenie | `staging` ← `feat/postgres-backend-migration` | Draft, obecnie nierozwiązywalny bez poprawek; główny PR fundamentu. |
| #9 | raportowanie CSP | `feat/postgres-backend-migration` ← `fix/csp-reporting-and-privacy-safe-logging` | Draft, zależny od #7; ma zielony przebieg PR CI dla badanego HEAD, ale ma rozjazd gałęzi. |
| #14 | rola Samorządu i granice uprawnień | `feat/postgres-backend-migration` ← `feat/council-role-permissions` | Otwarty, zależny od #7; przebieg PR CI był zielony, gałąź wymaga ponownego porównania. |
| #15 | MFA administratora TOTP i kody awaryjne | `feat/council-role-permissions` ← `feat/admin-mfa-enforcement` | Otwarty, zależny od #14; w chwili audytu mergeable, PR CI zielone. Nadal wymaga testu ręcznego enrolmentu. |
| #18 | ręczne odzyskiwanie PIN-u ucznia | `feat/postgres-backend-migration` ← `feat/manual-pin-recovery` | Draft; PR CI dla badanego HEAD zielone. E-mail SMTP i pełny E2E niezaliczone. |
| #19 | redakcja błędów SMTP i treść ważności PIN-u | `feat/manual-pin-recovery` ← `fix/recovery-smtp-log-safety-2026-12-19` | Draft, zależny od #18. Wykryto brak triggera PR CI dla base manual recovery; zakres triggera poprawiono w workflow, należy sprawdzić świeży przebieg PR CI. |

## Zintegrowane PR-y — ważne rozróżnienie

PR #1, #2, #3 i #6 zostały scalone do `main`.

PR #8, #10, #11, #12, #13, #16 i #17 zostały scalone do `feat/postgres-backend-migration`, a nie do `main`. Ich kod należy do stosu zmian migracyjnych i nie jest jeszcze częścią głównej gałęzi produkcyjnej.

## Kolejność integracji

1. #7 — rozwiązać konflikty, przeprowadzić pełny review i testy migracji.
2. #9, #14 i #18 — integrować osobno po sprawdzeniu zależności i wspólnego kodu; nie zakładać, że zielone CI oznacza brak konfliktów semantycznych.
3. #15 po #14.
4. #19 po #18; wymaga rzeczywistej kontroli logów SMTP i E2E.
5. #5 — po porównaniu z #7 i nowszymi poprawkami zdecydować, które unikalne zmiany zachować.
6. #4 — oddzielna decyzja właściciela; nie blokuje fundamentu aplikacji.

Nie zamykaj automatycznie żadnego PR i nie usuwaj gałęzi. Przed każdym merge sprawdź aktualny HEAD, base SHA, mergeability, wymagane checki i wynik niezależnego review.
