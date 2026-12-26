# Migracja backendu Głosu Uczniów do PostgreSQL

## Stan i zasady — weryfikacja 26.12.2026
- Produkcyjna usługa uczniowska to Render Service `srv-dbrj47t6e07s73bsl96g`; główna baza projektu to PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a` (`glos_uczniow`). To środowisko pozostaje poza zakresem PR #7.
- PR #7 działa na odizolowanej usłudze testowej `srv-dcjtboeq1p3s738aio1g` i testowej bazie PostgreSQL `dpg-dcjsv3dbedkc738pgnvg-a` (`glos_uczniow_pr7_staging_test`). Właściciel potwierdził, że `DATABASE_URL` tej usługi wskazuje na testową bazę; używać wyłącznie danych syntetycznych.
- Tymczasowa baza PR #7 ma plan Free, nie ma backupów i wygasa 19.01.2027. Nie jest bazą trwałą ani miejscem przechowywania danych uczniów.
- PR #7 nie przełącza produkcji, nie zmienia produkcyjnego `DATABASE_URL` i nie importuje danych do głównej bazy. Nie uruchamiaj produkcyjnego deployu z tej gałęzi.
- SQLite pozostaje dostępny wyłącznie do lokalnego developmentu i pomocniczych testów.
- Jeśli jakiekolwiek dane ze starej bazy SQLite miałyby być zachowywane, wymagają osobnej decyzji, eksportu i weryfikacji; nie zakładaj automatycznej migracji.
- Nigdy nie zapisuj connection stringów ani sekretów w repozytorium. `DATABASE_URL` ustawiaj wyłącznie jako sekret środowiskowy Render.

## Render — zasady bieżących środowisk
1. Nie twórz kolejnej płatnej bazy STAGING. Decyzją właściciela główną i trwałą bazą projektu pozostaje istniejący PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a`.
2. Do testów PR #7 używaj wyłącznie usługi `srv-dcjtboeq1p3s738aio1g` i bazy `dpg-dcjsv3dbedkc738pgnvg-a`. Nie kopiuj tam danych produkcyjnych ani danych uczniów.
3. Skrypt `npm run seed-test-student` przy połączeniu PostgreSQL wymaga dokładnej nazwy bazy `glos_uczniow_pr7_staging_test`, `NODE_ENV=test` i jawnego `GLOS_TEST_DATABASE_HOST` zgodnego z hostem z `DATABASE_URL`. Brak lub niezgodność któregokolwiek warunku powoduje odmowę przed `db.init()`. Uruchamiaj ten skrypt wyłącznie lokalnie w kontrolowanym środowisku testowym po ustawieniu `GLOS_TEST_DATABASE_HOST` na dokładny host testowej bazy; nie zmieniaj `NODE_ENV` usługi Render i nie uruchamiaj skryptu na usłudze Render, której `NODE_ENV=production`.
4. Wartości `DATABASE_URL` nie odczytuj do logów, komentarzy ani czatu. W razie zmiany konfiguracji sprawdź nazwę klucza i cel w Render Dashboard bez ujawniania sekretu.
5. Dla usługi aplikacji korzystającej z PostgreSQL ustaw `DATABASE_URL` jako sekret. Preferuj Internal Database URL, jeśli usługa i baza są w tym samym workspace i regionie.
6. Ustaw `DB_POOL_MAX=5` jako konserwatywny limit połączeń oraz health check `/api/health`.
7. Przed utworzeniem jakiejkolwiek nowej bazy sprawdź plan, retencję, backupy, koszt i uzyskaj osobną akceptację właściciela. Plan Free nie jest odpowiedni jako trwały magazyn danych szkolnych.

## Pierwszy administrator — zgodnie z aktualnym kodem
Dla nowej, pustej bazy aktualny serwer obsługuje:
- `BOOTSTRAP_ADMIN_EMAIL` — adres e-mail administratora;
- `BOOTSTRAP_ADMIN_PASSWORD` — unikalne hasło 12–128 znaków;
- `BOOTSTRAP_ADMIN_NAME` — opcjonalna nazwa wyświetlana.

Serwer tworzy konto tylko wtedy, gdy baza nie zawiera administratora. Hasło jest zapisywane jako hash bcrypt; nie zapisuj danych logowania w repozytorium ani w logach. Starsze wdrożenia zachowują zgodność z `BOOTSTRAP_ADMIN_PIN` (6–12 cyfr), ale nie jest to zalecana konfiguracja nowego konta. `BOOTSTRAP_ADMIN_CODE` nie jest używany przez aktualny mechanizm bootstrapu.

Jednorazowa aktualizacja istniejącego konta administratora wymaga osobnego, unikalnego `ADMIN_CREDENTIALS_RESET_ID` oraz właściwych danych bootstrapu. Nie ustawiaj ani nie zmieniaj tych zmiennych na produkcji bez zaplanowanej operacji i potwierdzenia właściciela.

## Lokalne testy
- Bez `DATABASE_URL` adapter używa lokalnego SQLite.
- Test integracyjny PostgreSQL uruchamia GitHub Actions z tymczasowym PostgreSQL 16.
- W CI wymagane są: transakcja/rollback, login, role, ankieta, jednokrotne głosowanie, limit miejsc przy równoczesnych zapisach, opinia i kontrola ekspozycji komentarza prywatnego.
- Testy guardu sprawdzają exact database name, host allowlist, jawny tryb `NODE_ENV=test`, produkcję, zły host i błędne URL-e.

## Kopie i odzyskiwanie
Przed dopuszczeniem prawdziwych danych uczniów:
- sprawdź w panelu Render dostępny harmonogram i retencję snapshotów dla wybranego planu;
- przed uruchomieniem ustaw lokalnie `BACKUP_EXPECTED_DATABASE=glos_uczniow` oraz `BACKUP_EXPECTED_HOST` na dokładny host skopiowany z konfiguracji właściwej instancji Render; oba pola są wymagane i skrypt odmówi eksportu przy braku lub niezgodności;
- porównaj DB ID w Render Dashboard (`dpg-dbrj0mtbedkc73dopnk0-a`) z zasobem, z którego pobierasz External Database URL; skrypt nie potrafi samodzielnie wywnioskować Render DB ID z connection stringa;
- przygotuj ręczny eksport `pg_dump -Fc` przechowywany poza dyskiem usługi;
- wykonaj próbne odtworzenie na osobnej bazie PostgreSQL;
- określ RPO/RTO, odpowiedzialną osobę i procedurę przywrócenia `DATABASE_URL`;
- nie usuwaj instancji starej bazy ani nie zmieniaj produkcyjnego połączenia bez udokumentowanego testu odtworzenia.

## Granice wdrożenia — stan 26.12.2026
Zmiany kodu w PR #7 nie przełączają produkcji ani nie zmieniają jej `DATABASE_URL`. Tymczasowa usługa testowa Free i odizolowana baza PostgreSQL 16 w Frankfurtcie służą wyłącznie danym syntetycznym; baza wygasa `2027-01-19` i nie ma backupów.

Właściciel potwierdził zakończenie ręcznych testów aplikacji po wdrożeniu testowym oraz uzyskanie akceptacji szkoły i IOD. Pozostają dwie blokady PR #7: (1) formalne review przez innego uprawnionego recenzenta GitHub — wewnętrzny audyt autora nie zastępuje niezależnego APPROVE; (2) świeży backup i rzeczywisty restore do odizolowanej, pustej bazy testowej. Do czasu zamknięcia tych punktów PR pozostaje Draft i nie wolno go scalać ani wdrażać na produkcję.
