# Strategia gałęzi — Głos Uczniów SLO7

## Model docelowy

- `main` — stabilna gałąź wydaniowa; bez bezpośrednich pushy funkcjonalnych.
- `staging` — gałąź integracyjna, na której powstaje kandydat do odbioru.
- `feature/*`, `feat/*`, `fix/*`, `docs/*`, `test/*`, `chore/*` — krótkotrwałe gałęzie zadaniowe.

## Wymagany przepływ

1. Utwórz gałąź roboczą od aktualnego `staging` albo od jawnie wskazanej gałęzi zależności dla stacked PR.
2. Otwórz PR na właściwą gałąź docelową.
3. Wymagaj zielonego CI dla aktualnego HEAD i niezależnego review.
4. Po integracji przetestuj kandydata na rzeczywistym, odizolowanym STAGING.
5. Dopiero po odbiorze i akceptacji właściciela otwórz PR `staging → main`.
6. Wdróż PRODUCTION po osobnej zgodzie właściciela, świeżej kopii bazy, planie odtworzenia i potwierdzeniu domeny.

## Stan gałęzi i infrastruktury — 19.12.2026, po scaleniu PR #21

- Domyślna gałąź GitHub `main`: `075c1e11c4b4fc81f461e49dc0fde2db65d117ac` (merge PR #21).
- GitHub `staging`: `d1ded4601d279c6f64cc034c12955d5201540806`; nie zawiera jeszcze migracji PostgreSQL ani PR #20.
- PR #7 kieruje `feat/postgres-backend-migration` do `staging`. HEAD: `b53501e1ecd0ab2ffacde8070484f7ce2a122838`; PR nadal Draft.
- Render STAGING (ID `srv-dbdn91mq1p3s739708u0`) jest skonfigurowany na `main`, auto-deploy po commicie. Po scaleniu #21 wdrożono commit `075c1e11...`; deployment `dep-dcjbnhbl550s73aa7e30` ma status `live`.
- Render STAGING nadal używa SQLite (`DB_PATH`), bez skonfigurowanego HTTP health-check path. W kodzie `main` istnieje endpoint `GET /api/health`, ale odpowiedź HTTP nie została niezależnie potwierdzona.
- Render PRODUCTION (ID `srv-dbrj47t6e07s73bsl96g`) działa z `feat/manual-pin-recovery`; auto-deploy pozostaje wyłączony. Ostatni potwierdzony live deployment: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Nie wykonano force-push ani zmian konfiguracji Render, baz, sekretów, DNS lub domen.

**Ważne:** nazwa gałęzi GitHub nie dowodzi, którą gałąź wdraża usługa Render. Obecne STAGING wdraża `main`, nie `staging`, i nie jest jeszcze środowiskiem odbioru backendu PostgreSQL. Nie podłączaj go do jedynej istniejącej instancji PostgreSQL bez wcześniejszego potwierdzenia izolacji danych.

## Historyczny snapshot zależności PR-ów — 19.12.2026

| PR | Base ← head | HEAD gałęzi | Stan |
|---|---|---|---|
| #7 | `staging ← feat/postgres-backend-migration` | `b53501e1ecd0ab2ffacde8070484f7ce2a122838` | Open / Draft / mergeable; wcześniejsze CI PostgreSQL i Docker zaliczone; odbiór Render STAGING nadal wymagany |
| #14 | `feat/postgres-backend-migration ← feat/council-role-permissions` | `be35ee3db5996bc1c404395d316cc5f4bbbfad5a` | Open / Draft / mergeable; CI zaliczone; ręczny odbiór uprawnień wymagany |
| #15 | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | `59b97f89b45c2c1f807fca722f60d9f4a74e4af3` | Open / Draft / mergeable; obowiązkowe MFA wymaga decyzji właściciela i szkoły |
| #18 | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | `87945fa2e0e1187afb3c13518db1908abfdb3c29` | Open / Draft / mergeable; CI zaliczone; SMTP E2E zablokowane błędem uwierzytelnienia |
| #19 | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | `1a55fc23fadadbfc522a34673c933d9d33472ac7` | Open / Draft / mergeable; CI zaliczone; rzeczywistej dostawy SMTP nie potwierdzono |
| #20 | `staging ← chore/infrastructure-governance-2026-12-19` | aktualny HEAD w metadanych PR #20 | Open / Ready for review / mergeable; bootstrap success; workflow PostgreSQL warunkowo pomija testy, bo baza `staging` nie zawiera migracji |
| #9 | `feat/postgres-backend-migration ← fix/csp-reporting-and-privacy-safe-logging` | `67fe3dc9114975ce62b79931fc9297e74da1a81e` | Open / Draft / mergeable; CI CSP/PostgreSQL/Docker zaliczone; review i odbiór STAGING wymagane |
| #4 | `main ← agents/programista-recenzent` | `0c5ca52052884402dbfa1fae1a9d6050182496bc` | Open; mergeability i aktualne CI niepotwierdzone; nie scalać bez decyzji, czy narzędzia agentów są nadal potrzebne |
| #5 | `main ← fix/audit-privacy-testing` | `1d93b28fadc5f5b1508ab3d79ac2424c8cbb4bd5` | Open / Draft; mergeability niepotwierdzone; konfliktowy stan był zgłaszany wcześniej; wymaga osobnego porównania unikalnych zmian |

PR #14 został zaktualizowany względem gałęzi #7, a #18/#19 są PR-ami zależnymi od migracji. Merge commity aktualizujące historię gałęzi zależnych nie oznaczają scalenia ich PR-ów do `staging` lub `main`.

## Zintegrowane prace

- PR #21 został scalony do `main` 19.12.2026 o 17:15:48 UTC. Merge commit: `075c1e11c4b4fc81f461e49dc0fde2db65d117ac`.
- GitHub Actions dla scalonego commita: run `50516085060` (Project checks) i `50516084971` (admin bootstrap) — oba zakończone sukcesem.
- Render STAGING automatycznie wdrożył ten commit: `dep-dcjbnhbl550s73aa7e30`, status `live`.
- PR #1, #2, #3 i #6 zostały wcześniej scalone do `main`.
- PR #8, #10, #11, #12, #13, #16 i #17 zostały scalone do gałęzi migracyjnej, nie bezpośrednio do `main`.

## Zasady bezpieczeństwa Git

- Bez force-push i przepisywania historii.
- Nie usuwaj gałęzi, dopóki nie sprawdzisz unikalnych commitów, PR-ów i konfiguracji Render.
- Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone.
- Nie łącz równolegle dwóch implementacji tej samej funkcji.
- Nie zmieniaj domyślnej gałęzi repozytorium bez decyzji właściciela.


## Ochrona gałęzi — kontrola GitHub 19.12.2026

Metadane GitHub dla gałęzi `main` i `staging` zwróciły `protected=false`. Nie zakładaj, że repozytorium wymusza wymagane review lub status checks przed merge. Należy skonfigurować ochronę gałęzi/rulesets w ustawieniach repozytorium (z kontrolą uprawnień i dostępności planu); do tego czasu każda integracja wymaga ręcznej kontroli aktualnego CI i niezależnej akceptacji.

---

## Aktualizacja struktury PR i RC1 — 19.12.2026

Niniejszy rozdział zastępuje starszą tabelę „Zależności i aktywne PR-y” powyżej.

### Docelowy stos

```text
main
  ↑ osobny PR staging → main po pełnym odbiorze
staging
  ↑ PR #7 — fundament PostgreSQL
feat/postgres-backend-migration
  ↑ PR #23 — zbiorczy kandydat funkcjonalny RC1
integrate/council-permissions-pin-recovery-2026-12-19
```

PR #23 został przestawiony z base `feat/manual-pin-recovery` na `feat/postgres-backend-migration`. Aktualny stan GitHub po odświeżeniu: Open / Draft / mergeable, `mergeable_state=clean`; HEAD `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`.

### Aktualnie otwarte PR-y

- #20 — governance/dokumentacja/CI, base `staging`, Ready for review; niezależna recenzja wymagana.
- #7 — fundament PostgreSQL, base `staging`, Draft; push CI dla bieżącego HEAD success (23/23), bez potwierdzonego PR-event CI dla tego HEAD.
- #23 — RC1: rola Samorządu + PIN recovery + poprawki SMTP + CSP + prywatność; base `feat/postgres-backend-migration`, Draft; PR CI dla HEAD success (38/38) przed retargetowaniem, po zmianie base wymagany świeży PR CI.
- #15 — opcjonalne TOTP MFA, pozostaje Draft i poza RC1 do osobnej decyzji.
- #4 — profile agentów; pozostaje Draft i poza RC1.

### PR-y zamknięte jako zastąpione

PR #14, #18, #19, #9 i #5 zamknięto po potwierdzeniu, że ich funkcjonalne zmiany są obecne w późniejszym kandydacie RC1. Zamknięcie nie oznacza merge. Nie usunięto żadnej z ich gałęzi ani commitów.

### Zasady przed integracją

- Najpierw niezależny review #20; nie traktować warunkowo pominiętych testów PostgreSQL jako zaliczonych.
- Następnie odizolować bazę PostgreSQL dla STAGING i odbierać #7.
- Potem niezależny review, świeży CI i manualny odbiór #23.
- Nie scalać #7 ani #23 tylko na podstawie statusu mergeable lub zielonego CI.
- Produkcja pozostaje bez zmian; deploy dopiero po osobnej akceptacji i świeżym backup/restore.


### Historyczny snapshot CI PR #20 — 19.12.2026

HEAD PR #20 w tym historycznym snapshotie: `ef1f7de5778bbfd2e178627dc0cf1563a57d8f44` (nie jest to bieżący HEAD).

- PR run `50540725163` — admin bootstrap: **success**.
- PR run `50540725095` — workflow PostgreSQL: **success jako kontrola warunkowa**, ale kroki instalacji, npm audit, podstawowych kontroli, testów PostgreSQL i Docker zostały **skipped**, ponieważ bazowe `staging` nie zawiera wymaganych plików.
- Tego wyniku nie wolno opisywać jako zaliczenia testów PostgreSQL ani pełnego CI aplikacji.
- PR #20 nadal Open / Ready for review / mergeable. Formalne review i wątki review: 0. Niezależne zatwierdzenie nadal wymagane przed merge.


### Kontrola PR #20 — 20.12.2026

- Pierwszy odczyt w tej turze wskazywał HEAD `ec6e6ea5d5d946f36405da9a0999460386f8e8a6`. Admin bootstrap run `50540914073` zakończył się sukcesem; PostgreSQL run `50540914083` zakończył się warunkowo, z pominięciem instalacji/audytu/check/testów PostgreSQL/Docker.
- Powyższe wyniki dotyczą wyłącznie wskazanego snapshotu. Aktualny HEAD i statusy po późniejszych commitach dokumentacji sprawdź w metadanych PR #20 oraz GitHub Actions.
- Formalne GitHub reviews: 0; review threads: 0; requested reviewers: brak w odczycie z 20.12.2026. Formalny review przez inną osobę nadal jest wymagany przed merge.

### Zasada aktualnego HEAD po aktualizacjach rejestru

Powyższe identyfikatory HEAD i runów CI są datowanymi snapshotami. Ponieważ aktualizacja dokumentacji tworzy nowe commity na gałęzi PR #20, **nie traktuj żadnego starszego SHA ani jego statusu CI jako potwierdzenia aktualnego HEAD**. Przed merge zawsze pobierz bieżące `head.sha` z metadanych PR #20 i sprawdź oba workflow PR dla dokładnie tego SHA. Jeżeli run jest w toku lub nie istnieje, etap CI pozostaje niepotwierdzony. Wynik warunkowy ze skipped krokami nie jest pełnym testem PostgreSQL.
