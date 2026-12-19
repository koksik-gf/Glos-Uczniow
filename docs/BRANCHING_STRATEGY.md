# Strategia gałęzi — Głos Uczniów SLO7

## Model docelowy

- `main` — stabilna gałąź wydaniowa dla głównej strony. Bez bezpośrednich pushy funkcjonalnych.
- `staging` — gałąź integracyjna, na której łączymy zaakceptowane PR-y i przygotowujemy kandydata do wydania.
- `feature/*`, `feat/*`, `fix/*`, `docs/*`, `test/*`, `chore/*` — gałęzie krótkotrwałe dla jednego, jasno określonego zadania.

## Obowiązujący przepływ

1. Utwórz gałąź roboczą od aktualnego `staging` (albo od jawnie wskazanej gałęzi zależności, jeśli praca jest celowo stosowana jako stacked PR).
2. Otwórz PR do `staging`.
3. Poczekaj na wymagane CI i niezależny review.
4. Po integracji przetestuj kandydata na środowisku STAGING.
5. Po akceptacji właściciela otwórz PR `staging → main`.
6. Wdróż PRODUCTION dopiero po odrębnej zgodzie właściciela i potwierdzeniu poprawnego commita, bazy i domeny.

## Stan na 19.12.2026

- Domyślna gałąź repozytorium pozostaje `main`.
- Gałąź `staging` została utworzona od ówczesnego HEAD `main`: `d1ded4601d279c6f64cc034c12955d5201540806`.
- PR #7 (migracja PostgreSQL) został przekierowany z `main` na `staging`; pozostaje otwarty i Draft.
- Nie wykonano merge, force-push ani usuwania gałęzi.
- Istniejące zależne PR-y zachowują dotychczasowe bazy, dopóki nie zostanie zintegrowany fundament.

## Zależności PR — nie spłaszczać automatycznie

- #7: `feat/postgres-backend-migration → staging`.
- #9: `fix/csp-reporting-and-privacy-safe-logging → feat/postgres-backend-migration`.
- #14: `feat/council-role-permissions → feat/postgres-backend-migration`.
- #15: `feat/admin-mfa-enforcement → feat/council-role-permissions` (zależny od #14).
- #18: `feat/manual-pin-recovery → feat/postgres-backend-migration`.
- #19: `fix/recovery-smtp-log-safety-2026-12-19 → feat/manual-pin-recovery` (zależny od #18).

Po zintegrowaniu #7 kolejne PR-y można kolejno retargetować na `staging`, ale dopiero po porównaniu commitów i upewnieniu się, że nie tracą zależności ani nie dublują zmian.

## Zasady bezpieczeństwa Git

- Nie używaj force-push ani nie przepisuj historii bez konieczności.
- Nie usuwaj gałęzi, dopóki nie sprawdzisz unikalnych commitów, PR-ów i konfiguracji Render.
- Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone.
- Nie łącz równolegle dwóch implementacji tej samej funkcji.
- Zostaw `main` jako domyślną gałąź; nie zmieniaj ustawienia domyślnej gałęzi bez świadomej decyzji właściciela.
