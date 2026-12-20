# Migracja backendu Głosu Uczniów do PostgreSQL

## Stan i zasady
- Produkcja wymaga `DATABASE_URL`; aplikacja nie uruchomi się w trybie `NODE_ENV=production` bez PostgreSQL.
- SQLite pozostaje dostępny wyłącznie do lokalnego developmentu i testów pomocniczych.
- Aktualny kod nie importuje automatycznie danych ze SQLite i utworzy pusty schemat PostgreSQL. **Nie oznacza to zgody na porzucenie dotychczasowych danych** — decyzja o ich zachowaniu nie została jeszcze potwierdzona.
- Przed jakimkolwiek przełączeniem trzeba wykonać kopię starej bazy SQLite, odczytać wyłącznie metadane (liczności tabel i zakresy dat), ustalić co ma zostać przeniesione, a następnie przygotować jawny import z weryfikacją liczności, kluczy i sekwencji. Do czasu tej decyzji nie wolno kierować użytkowników do nowej pustej bazy.
- Nie ustawiaj `DATABASE_URL` na zewnętrzny adres w publicznym repozytorium. Ustaw go jako sekret środowiskowy w Render.

## Render
1. Utwórz PostgreSQL w tym samym workspace i regionie co usługa aplikacji (obecnie Frankfurt).
2. W ustawieniach bazy otwórz Connect i skopiuj **Internal Database URL**.
3. W usłudze Render dodaj `DATABASE_URL` jako sekret, używając wewnętrznego adresu bazy.
4. Pozostaw `DATABASE_SSL` nieustawione lub `false` dla wewnętrznego połączenia. Dla połączenia zewnętrznego wymagaj TLS i ustaw `DATABASE_SSL=true` tylko wtedy, gdy certyfikat jest zaufany przez środowisko Node.
5. Ustaw `DB_POOL_MAX=5` jako konserwatywny limit połączeń dla tej aplikacji.
6. Ustaw `healthCheckPath=/api/health` w konfiguracji usługi. Ten endpoint sprawdza połączenie z bazą.
7. Wybierz plan i zatwierdź koszt w Render przed utworzeniem bazy. Nie zakładaj, że bezpłatna baza zapewnia trwałość, kopie i retencję odpowiednią dla szkolnego wdrożenia.

## Pierwszy administrator
Dla pustej bazy można opcjonalnie ustawić:
- `BOOTSTRAP_ADMIN_CODE`
- `BOOTSTRAP_ADMIN_PIN` (6–12 cyfr; sekret)
- `BOOTSTRAP_ADMIN_EMAIL`
- `BOOTSTRAP_ADMIN_NAME` (opcjonalnie)

Po starcie aplikacja zapisze PIN jako bcrypt hash. Po potwierdzeniu utworzenia konta usuń `BOOTSTRAP_ADMIN_PIN` z konfiguracji Render. Nie zapisuj danych logowania w repozytorium ani w logach.

## Lokalne testy
- Bez `DATABASE_URL` adapter używa lokalnego SQLite.
- Test integracyjny PostgreSQL uruchamia GitHub Actions z tymczasowym PostgreSQL 16.
- W CI wymagane są: transakcja/rollback, login, role, ankieta, jednokrotne głosowanie, limit miejsc przy równoczesnych zapisach, opinia i kontrola ekspozycji komentarza prywatnego.

## Kopie i odzyskiwanie
Przed dopuszczeniem prawdziwych danych uczniów:
- sprawdź w panelu Render dostępny harmonogram i retencję snapshotów dla wybranego planu;
- przygotuj ręczny eksport `pg_dump -Fc` przechowywany poza dyskiem usługi;
- wykonaj próbne odtworzenie na osobnej bazie PostgreSQL;
- określ RPO/RTO, odpowiedzialną osobę i procedurę przywrócenia `DATABASE_URL`;
- nie usuwaj instancji starej bazy ani nie zmieniaj produkcyjnego połączenia bez udokumentowanego testu odtworzenia.

## Granice wdrożenia
Zmiany kodu w PR #7 nie przełączają produkcji ani nie zmieniają jej `DATABASE_URL`. W osobnej gałęzi operacyjnej utworzono tymczasową usługę testową Free i odizolowaną bazę PostgreSQL 16 w Frankfurtcie, wyłącznie do danych syntetycznych; baza wygasa `2027-01-19` i nie ma backupów. Przed cutover nadal wymagane są formalne niezależne review, trwały STAGING, test backup/restore, ręczny smoke test i osobna zgoda na produkcyjny deploy.
