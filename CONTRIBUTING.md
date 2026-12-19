# Współpraca przy Głosie Uczniów SLO7

## Zasady pracy

- Jedna gałąź robocza = jedno jasno opisane zadanie.
- Nowe prace kieruj do `staging`, chyba że jest to jawnie udokumentowany PR zależny od innego otwartego PR.
- Nie programuj bezpośrednio na `main) ani `staging`.
- PR musi opisywać cel, zakres, ryzyko, migracje, testy i pozostałe blokery.
- Nie zmieniaj sekretów ani nie umieszczaj ich w repozytorium.
- Używaj wyłącznie fikcyjnych danych testowych.
- Zmiany schematu bazy muszą być addytywne, idempotentne i możliwe do odtworzenia; bez `DROP`, `--clean` i niszczenia danych.
- Nie kopiuj danych produkcyjnych do środowiska testowego.
- Nie wdrażaj produkcji bez potwierdzonej zgody właściciela.

## Wymagane kontrole PR

- CI dla aktualnego HEAD zakończone sukcesem.
- Review diffu przez inną osobę.
- Testy odpowiednie do zmienianego obszaru, w tym PostgreSQL dla zmian adaptera/bazy.
- Aktualizacja dokumentacji, jeżeli zmienia się konfiguracja, bezpieczeństwo, proces lub zachowanie użytkownika.
- Jasny status: PASS / FAIL / BLOCKED dla ręcznych testów, których nie da się wykonać w CI.

## Zakazane operacje

Force-push, nieuzasadnione przepisywanie historii, usuwanie gałęzi z unikalną pracą, zmiany DNS, przełączanie produkcji bez odbioru, udostępnianie sekretów, kopiowanie danych uczniów na STAGING oraz destrukcyjne migracje.
