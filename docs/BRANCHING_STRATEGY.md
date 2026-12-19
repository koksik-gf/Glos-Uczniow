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

## Stan gałęzi i infrastruktury — 19.12.2026

- Domyślna gałąź GitHub pozostaje `main`, HEAD `d1ded4601d279c6f64cc034c12955d5201540806`.
- GitHub `staging` również wskazuje obecnie `d1ded4601d279c6f64cc034c12955d5201540806`.
- PR #7 kieruje `feat/postgres-backend-migration` do `staging`. Jego HEAD `b53501e1ecd0ab2ffacde8070484f7ce2a122838` zawiera merge commit z historią `staging`; PR pozostaje otwarty i Draft.
- Render STAGING (ID `srv-dbdn91mq1p3s739708u0`) jest jednak skonfigurowany na gałąź `main` z auto-deploy po commicie, nie na GitHub `staging`.
- Render PRODUCTION (ID `srv-dbrj47t6e07s73bsl96g`) działa z `feat/manual-pin-recovery`, a auto-deploy pozostaje wyłączony.
- Nie wykonano merge żadnego PR do `main` ani `staging`, nie wykonano force-push i nie usuwano gałęzi.

**Ważne:** nazwa gałęzi GitHub nie jest dowodem, że właściwa usługa Render ją wdraża. Obecny układ nie zapewnia jeszcze ścieżki `staging → Render STAGING` dla PR #7. Nie zmieniaj konfiguracji usługi bez osobnego planu, odizolowanej bazy i akceptacji właściciela.

## Zależności i aktualne HEAD-y PR

| PR | Base ← head | HEAD gałęzi | Stan |
|---|---|---|---|
| #7 | `staging ← feat/postgres-backend-migration` | `b53501e1ecd0ab2ffacde8070484f7ce2a122838` | Draft, mergeable, CI PostgreSQL/Docker zaliczone |
| #14 | `feat/postgres-backend-migration ← feat/council-role-permissions` | `be35ee3db5996bc1c404395d316cc5f4bbbfad5a` | Otwarty, mergeable, CI zaliczone |
| #15 | `feat/council-role-permissions ← feat/admin-mfa-enforcement` | `59b97f89b45c2c1f807fca722f60d9f4a74e4af3` | Draft, mergeable; MFA wymaga decyzji właściciela i szkoły |
| #18 | `feat/postgres-backend-migration ← feat/manual-pin-recovery` | `87945fa2e0e1187afb3c13518db1908abfdb3c29` | Draft, mergeable, CI zaliczone; SMTP zablokowane zewnętrznie |
| #19 | `feat/manual-pin-recovery ← fix/recovery-smtp-log-safety-2026-12-19` | `1a55fc23fadadbfc522a34673c933d9d33472ac7` | Draft, mergeable, CI zaliczone; brak rzeczywistej dostawy SMTP |
| #20 | `staging ← chore/infrastructure-governance-2026-12-19` | `59e63e1220a4740912ca1ced555b1be2296e643a` | Ready for review, mergeable; niezależne review nadal nieobecne |
| #21 | `main ← chore/main-ci-baseline-2026-12-19` | `16a83c41e32ba94391f7ea8905f8bc9760e8ed67` | Ready for review, mergeable; CI quality checks zaliczone |

Gałąź #14 została uaktualniona merge commitem `be35ee3...` z bazą #7. #18 i #19 otrzymały merge commity integrujące aktualną historię zależności. #15 został uaktualniony o aktualną bazę Samorządu i oznaczony jako Draft, ponieważ nie ma decyzji o obowiązkowym MFA. Żaden z tych PR-ów nie został scalony.

## Pozostałe PR-y

- #4 — otwarty do `main`, mergeable, brak potwierdzonego aktualnego CI; osobna decyzja, czy profile agentów są nadal potrzebne.
- #5 — Draft do `main`, konfliktowy; nie zamykać automatycznie.
- #9 — Draft zależny od #7, obecnie konfliktowy; osobny przegląd CSP i aktualizacja względem nowego HEAD #7 są nadal potrzebne.

## Zasady bezpieczeństwa Git

- Bez force-push i przepisywania historii.
- Nie usuwaj gałęzi, dopóki nie sprawdzisz unikalnych commitów, PR-ów i konfiguracji Render.
- Nie scalaj PR automatycznie tylko dlatego, że CI jest zielone.
- Nie łącz równolegle dwóch implementacji tej samej funkcji.
- Nie zmieniaj domyślnej gałęzi repozytorium bez decyzji właściciela.


## Korekta statusu PR #20/#21 — 19.12.2026

- PR #20: HEAD `59e63e1220a4740912ca1ced555b1be2296e643a`, stan Open / Ready for review / mergeable. Brak zgłoszonych recenzentów, formalnych review i wątków review.
- PR #21: HEAD `16a83c41e32ba94391f7ea8905f8bc9760e8ed67`, stan Open / Ready for review / mergeable. Brak zgłoszonych recenzentów, formalnych review i wątków review.
- #20: run `50511366729` bootstrap success. Run `50511366706` zakończył się success jako workflow warunkowy, ale testy PostgreSQL, npm ci, audit i Docker zostały skipped z powodu braku migracji w bazowym `staging`.
- #21: run `50508965425` Project checks success oraz `50508965413` admin bootstrap success dla wskazanego HEAD.
- Status Ready for review nie oznacza zatwierdzenia przez niezależnego recenzenta ani zgody na merge.
