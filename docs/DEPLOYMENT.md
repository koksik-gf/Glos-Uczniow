# Proces wdrożeń — Głos Uczniów SLO7

## Docelowa kolejność wydania

1. Zmiana trafia do PR na `staging` (bezpośrednio lub przez kontrolowaną zależność stacked PR).
2. CI musi zakończyć się sukcesem dla aktualnego HEAD.
3. Niezależny recenzent sprawdza kod, testy, zakres danych, migracje i dokumentację.
4. Zmiany zostają zintegrowane do GitHub `staging`.
5. Render STAGING wdraża wyłącznie zaakceptowany commit przeznaczony do testów i używa osobnej bazy z fikcyjnymi danymi.
6. Wykonaj smoke test: `GET /api/health`, logowanie kont testowych, role, ankiety, wydarzenia, zapisy, archiwum, odzyskiwanie PIN-u z rzeczywistym e-mailem testowym oraz kontrolę logów.
7. Właściciel akceptuje kandydata do wydania.
8. Otwórz PR `staging → main`; po zatwierdzeniu wykonaj kontrolowane wdrożenie PRODUCTION.
9. Po wdrożeniu sprawdź status, health check, logi błędów i podstawowe zachowanie strony.

## Reguły PRODUCTION

- Auto-deploy głównej usługi ma pozostać wyłączony.
- Nie wywołuj deploymentu produkcji z PR ani z audytu infrastruktury.
- Przed wdrożeniem potwierdź service ID, commit, mapowanie bazy PostgreSQL, domenę, świeżą kopię zapasową i plan wycofania.
- Rollback kodu nie cofa zmian bazy ani efektów zewnętrznych; migracje muszą być addytywne i kompatybilne wstecz.
- Nigdy nie pokazuj wartości sekretów w logach, opisach PR ani dokumentacji.
- STAGING musi mieć odrębną bazę testową i wyłącznie fikcyjne dane.

## Stan kontrolny Render — 19.12.2026

### PRODUCTION — `srv-dbrj47t6e07s73bsl96g`

- Live deployment: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Gałąź `feat/manual-pin-recovery`; auto-deploy wyłączony.
- Health check skonfigurowany jako `/api/health`.
- Log z 19.12: `SMTP_AUTH_FAILED`, kod 535.
- Nie potwierdzono rzeczywistego odbioru e-maila ani bezpośredniego żądania HTTP /api/health.

### STAGING — `srv-dbdn91mq1p3s739708u0`

- Live deployment: `dep-dc5k7smtlv9c739gmn1g`, commit `d1ded4601d279c6f64cc034c12955d5201540806`.
- Gałąź `main`; auto-deploy po commicie.
- Plan Free; nie ma health checka.
- Używa `DB_PATH` (SQLite), nie `DATABASE_URL` (PostgreSQL).
- Nie znaleziono osobnej testowej instancji PostgreSQL.

### Decyzja wdrożeniowa

Nie wykonano deploymentu z tej sesji. Nowe PR-y nie zostały scalone. Nie zmieniono gałęzi, planów, sekretów, DNS, domen ani baz.

Nie wolno wdrażać PR #7/14/18 na obecną usługę STAGING bez rozwiązania izolacji PostgreSQL. Nie wolno podłączać jej do jedynej bazy produkcyjnej. Obecny Render STAGING nie jest jeszcze środowiskiem odbioru kandydata PostgreSQL.

## Weryfikacja wdrożenia

Render deploy jest asynchroniczny. Za zakończony uznawaj go dopiero wtedy, gdy:
- status deploymentu to `live`;
- `/api/health` zwraca prawidłowy status;
- aplikacja obsługuje testowe żądania na właściwej bazie;
- po deployu nie pojawiają się nowe krytyczne błędy w logach.
