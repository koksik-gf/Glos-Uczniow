# Retrospektywny audyt PR #20 — 22.12.2026

## Status i zakres

- PR: [#20 — porządek środowisk, branchy i procesu wydań](https://github.com/koksik-gf/Glos-Uczniow/pull/20).
- Autor PR i połączenie GitHub użyte do audytu: `koksik-gf`.
- PR HEAD: `c4029eb55576cd0b69ecf2f95c1c4f4c7ca35e3b`.
- Merge commit do `staging`: `b7235c7ec3d874c46fefe4a3f7cb4f3cdb12c0b6` (20.12.2026).
- Zakres: 9 plików dokumentacji/workflow; bez kodu runtime aplikacji, zmian baz, sekretów, DNS lub konfiguracji Render.
- GitHub formal reviews: 0; review threads: 0.

**Ważne:** to retrospektywny audyt techniczny asystenta działającego przez połączenie właściciela repozytorium. Nie jest niezależną recenzją osoby trzeciej ani formalnym GitHub `APPROVE`. Oryginalny PR jest już scalony, więc nie należy dopisywać fikcyjnego zatwierdzenia.

## Dowody CI po merge

| Workflow | Run | Conclusion | Faktyczny wynik |
|---|---:|---|---|
| Admin bootstrap | `50622314859` | success | instalacja zależności, kontrola składni i test bootstrapu zakończone powodzeniem |
| PostgreSQL integration | `50622314821` | success | warunek gotowości zakończony powodzeniem; `npm ci`, audit, `npm run check`, `npm test` i Docker build zostały skipped |

Zielony status PostgreSQL workflow nie oznacza, że testy PostgreSQL lub audit się wykonały. Weryfikacja job steps potwierdza pominięcie tych etapów.

## Ustalenia

### Pozytywne
- Zmiany PR #20 dotyczyły wyłącznie dokumentacji i workflow CI.
- Workflow ogranicza uprawnienia do `contents: read`.
- Integracja PostgreSQL w GitHub Actions korzysta z efemerycznego kontenera PostgreSQL 16, a nie z bazy Render.
- PR nie przełącza produkcji, nie modyfikuje sekretów, DNS, usług Render ani danych.

### Wymagane korekty
1. **Nieaktualny rejestr projektu:** `docs/PROJECT_STATUS.md` pozostawiał PR #20 jako Open/Ready for review i twierdził, że dokumenty nie są jeszcze częścią `staging`, mimo że merge commit już istnieje.
2. **Nieaktualna kolejność PR:** bieżąca sekcja w `docs/PULL_REQUESTS.md` nadal traktowała review i merge #20 jako przyszłe kroki.
3. **Nieczytelny warunkowy CI:** workflow PostgreSQL kończył się zielono po pominięciu wszystkich właściwych testów. Follow-up publikuje jawne `NOT RUN / NOT VALIDATED` w GitHub Actions step summary.
4. **Trigger bootstrap CI dla stacked PR:** `admin-bootstrap-test.yml` obejmował tylko PR-y do `main` i `staging`; nie obejmował PR-ów kierowanych do `feat/postgres-backend-migration`, jak obecny PR #23. Follow-up rozszerza listę gałęzi.
5. **Brak egzekwowania review przez branch protection:** GitHub API zwrócił `protected=false` dla `main` i `staging`. Repozytorium opisuje wymagane review, ale reguły gałęzi nie wymuszają ich automatycznie.

## Zmiany w follow-up

- Aktualizacja kanonicznego rejestru projektu po scaleniu PR #20.
- Aktualizacja obowiązującej kolejności w rejestrze PR.
- Widoczne oznaczenie warunkowego pominięcia testów PostgreSQL.
- Uruchamianie testu bootstrapu dla stacked PR-ów do gałęzi funkcjonalnych.
- Zachowanie historii wcześniejszych snapshotów jako historii; nie przepisano historii Git i nie dotknięto produkcji.

## Przegląd follow-up PR #25 — 22.12.2026

Zakres PR #25: 5 plików, 110 additions / 25 deletions na etapie przeglądu końcowego; wyłącznie dwa workflow GitHub Actions i trzy pliki dokumentacji.

- `.github/workflows/admin-bootstrap-test.yml`: rozszerzono trigger dla PR/push o gałęzie funkcjonalne używane jako base dla stacked PR; uprawnienia pozostają ograniczone do `contents: read`.
- `.github/workflows/postgres-integration.yml`: warunkowe pominięcie testów ma jawny krok `NOT RUN` oraz wpis `NOT VALIDATED` w GitHub Step Summary. Nie zmieniono warunku uruchamiania właściwych testów.
- `docs/PROJECT_STATUS.md` i `docs/PULL_REQUESTS.md`: status PR #20 i bieżąca kolejność są korygowane; historyczne snapshoty pozostają rozpoznawalne jako historia.
- Nowy raport audytu opisuje ograniczenia i dowody. Brak zmian aplikacji, manifestu zależności, danych, baz, sekretów, DNS, Render lub produkcyjnego deployu.
- GitHub metadata: PR #25 jest autorstwa `koksik-gf`; formal reviews: 0; review threads: 0; brak zgłoszonych reviewerów.

### Wyniki CI PR #25 — HEAD `d1edb67bb951b6cea5b7b7696c38d1aac94b5263`

- Admin bootstrap run `51004636531`: workflow/job `success`; `npm install` zakończone, `node --check server.js` i test bootstrapu przeszły; testy 1/1. Instalacja zgłosiła 1 podatność high w 110 pakietach. Log nie identyfikuje advisory/pakietu. Utworzono [issue #26](https://github.com/koksik-gf/Glos-Uczniow/issues/26), bez zgadywania ani automatycznego wymuszania aktualizacji zależności.
- PostgreSQL run `51004636547`: readiness guard ustawił `ready=false`; jawny krok `NOT RUN` wykonał się, a job summary oznacza wynik `NOT VALIDATED`. `npm ci`, raport/audit, blokada high, `npm run check`, `npm test` i Docker build zostały skipped. Ogólny `success` workflow nie jest wynikiem pozytywnego testu PostgreSQL.
- Nie wykonano testów na bazie produkcyjnej ani jakichkolwiek zmian Render.

## Wyjątek jednoosobowego utrzymania

Repozytorium jest obecnie prowadzone przez jednego maintainer-a `koksik-gf`; nie ma dostępnego drugiego współpracownika z uprawnieniami do review. Właściciel repozytorium zdecydował, że PR #25 — ze względu na ograniczony zakres dokumentacja/CI i brak zmian runtime/infra/sekretów/danych — może zostać scalony po udokumentowanym przeglądzie technicznym wykonanym przez asystenta w kontekście połączenia właściciela.

To jest **przegląd jednoosobowy i akceptacja ryzyka przez właściciela**, a nie niezależne review, nie formalny GitHub `APPROVE` i nie potwierdzenie przez drugą osobę. Nie wolno przedstawiać go inaczej.

Wyjątek nie jest automatycznie rozszerzony na PR-y zmieniające uwierzytelnianie, role/uprawnienia, migracje bazy, obsługę sekretów, kod runtime lub infrastrukturę produkcyjną. Takie zmiany nadal wymagają pełnego zestawu testów dla dokładnego HEAD, odbioru na odizolowanym stagingu, świeżego backup/restore tam, gdzie dotyczy danych, oraz osobnej, jawnej akceptacji ryzyka i wymagań szkoły.

## Decyzja

Przegląd PR #25 nie wykazał blokującego problemu **w samym zakresie dokumentacja/CI**. Po zapisaniu wyjątku jednoosobowego, udokumentowaniu issue #26 i zachowaniu `NOT VALIDATED` dla PostgreSQL, właściciel repozytorium zezwolił na scalenie PR #25 do `staging`. Etap PR #20/#25 zostaje zamknięty operacyjnie po potwierdzonym merge. Nie oznacza to ukończenia audytu zależności, testów PostgreSQL ani gotowości aplikacji do produkcyjnego wydania.
