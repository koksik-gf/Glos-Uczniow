# Proces wdrożeń — Głos Uczniów SLO7

## Kolejność wydania

1. Zmiana trafia do PR na `staging` (bezpośrednio lub przez kontrolowaną zależność stacked PR).
2. CI musi zakończyć się sukcesem dla aktualnego HEAD PR.
3. Recenzent sprawdza kod, testy, zakres danych, migracje i dokumentację.
4. Zmiany są integrowane do `staging`.
5. Render STAGING wdraża wyłącznie zaakceptowany commit przeznaczony do testów.
6. Wykonaj smoke test: `GET /api/health`, logowanie kont testowych, role i uprawnienia, ankiety, wydarzenia i zapisy, archiwum, odzyskiwanie PIN-u (wraz z rzeczywistym e-mailem) oraz kontrolę logów.
7. Właściciel zatwierdza kandydata do wydania.
8. Otwórz PR `staging → main`; po zatwierdzeniu wykonaj kontrolowane wdrożenie PRODUCTION.
9. Po wdrożeniu sprawdź status deployu, health check, logi błędów i podstawowe zachowanie strony.

## Reguły produkcyjne

- Auto-deploy głównej usługi ma pozostać wyłączony.
- Nie wywołuj deploymentu produkcji z PR ani z audytu infrastruktury.
- Przed wdrożeniem potwierdź service ID, commit, mapowanie bazy PostgreSQL, domenę i plan wycofania.
- Rollback kodu nie cofa zmian w bazie ani efektów zewnętrznych; migracje muszą być addytywne i kompatybilne wstecz.
- Nigdy nie pokazuj wartości sekretów w logach, opisach PR ani dokumentacji.
- STAGING musi mieć odrębną bazę testową i wyłącznie fikcyjne dane.

## Stan kontrolny 19.12.2026

Docelowy podział usług jest określony przez właściciela, ale faktyczna konfiguracja Render nie jest jeszcze z nim zgodna. Usługa wskazana jako PRODUCTION działa na gałęzi `feat/manual-pin-recovery` i ma techniczny slug zawierający `staging`; usługa wskazana jako STAGING działa z `main`, planem Free i zmienną `DB_PATH`. Nie zmieniano tych ustawień w ramach audytu.

Nie znaleziono osobnej testowej instancji PostgreSQL. Domena główna nie została potwierdzona w metadanych usługi. Przed kolejnym wdrożeniem te rozbieżności muszą zostać usunięte.

## Weryfikacja wdrożenia

Render deploy jest asynchroniczny. Za zakończony uznawaj go dopiero wtedy, gdy:
- status deploymentu to `live`;
- `/api/health` zwraca prawidłowy status;
- aplikacja obsługuje testowe żądania;
- po deployu nie pojawiają się nowe krytyczne błędy w logach.
