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

## Decyzja

Techniczny audyt retrospektywny wykonano i udokumentowano. Follow-up wymaga zwykłego review PR przez **inną osobę z uprawnieniami do repozytorium** przed scaleniem. Nie oznaczać etapu niezależnego review jako ukończonego, dopóki taka osoba nie dokona oceny.