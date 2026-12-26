# Migracja backendu Głosu Uczniów do PostgreSQL

## Stan i zasady — weryfikacja 26.12.2026
- **Historyczne / niezweryfikowane w bieżącej kontroli Render:** wcześniejsza dokumentacja wskazywała produkcyjną usługę uczniowską `srv-dbrj47t6e07s73bsl96g` oraz główną bazę PostgreSQL `dpg-dbrj0mtbedkc73dopnk0-a` (`glos_uczniow`). W bieżącym odbiorze PR #33 nie wykonano bezpiecznej weryfikacji aktualnego mapowania `DATABASE_URL` w panelu Render — nie zakładaj tego powiązania bez ponownego potwierdzenia przez uprawnionego operatora. To środowisko pozostaje poza zakresem PR #7/#33.
- **Historyczne / niezweryfikowane w bieżącej kontroli Render:** wcześniejsza dokumentacja przypisywała PR #7 odizolowaną usługę testową `srv-dcjtboeq1p3s738aio1g` i bazę testową `dpg-dcjsv3dbedkc738pgnvg-a` (`glos_uczniow_pr7_staging_test`). W bieżącej kontroli PR #33 nie odczytywano sekretu `DATABASE_URL` tej usługi (zgodnie z zasadami bezpieczeństwa), więc mapowanie należy traktować jako niezweryfikowane do czasu niezależnego potwierdzenia w Render Dashboard. Na środowisku testowym używać wyłącznie danych syntetycznych.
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
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ce7c3959a963bc17a37ae8610ce0219551f10bcd492d874e06db85925561856e -->

PR #31 wycofał zmiany #7 ze `staging`. Ten kod jest propozycją przywrócenia migracji, a wcześniejsze ustalenia o usługach i odbiorze #7 są historyczne. Przed odbiorem potwierdź w Render przypisanie domeny i cel `DATABASE_URL`, SHA testowego wdrożenia oraz ważność osobnej bazy z danymi syntetycznymi.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:040edddee1992dfa998553ccc1541abdfda044a87f63c054f297ee5bad7520e0 -->

Po zapisaniu wersji 2 w `glos_migrations` ponowny start aplikacji nie wykonuje DDL. Baza z wersją 1 wykonuje jednorazowo migrację kolejki do wersji 2; wymaga to uprawnień do DDL i może oczekiwać na blokadę. Pierwszy start bez markera wykonuje obie migracje w jednej transakcji. Błąd blokady lub zapytania wycofuje całą transakcję wraz z nowym markerem. Historyczne wpisy bez znanego adresu bazowego linku otrzymują znacznik `https://invalid.invalid`; worker nie wysyła niepoprawnego linku, a po wyczerpaniu prób potrzebna jest nowa prośba o reset.

Rollback kodu nie cofa schematu ani danych. Nie uruchamiaj starszego commita na bazie z markerem v2 i nie zmieniaj markerów ręcznie. Obraz awaryjny musi pochodzić z dokładnie tego samego, niezależnie zweryfikowanego SHA aplikacji co wydanie; jedyna różnica to migrator w trybie „wymagaj v2, bez DDL”.

Przed scaleniem wymagane są pełne CI, niezależne formalne review oraz odbiór na oddzielnej bazie testowej. Produkcja pozostaje NO-GO do czasu potwierdzenia kopii i odtworzenia produkcji, poczty, odbioru aplikacji i rollbacku.

### Powrót aplikacji po zatwierdzeniu v2 — PR #33

Migracja v2 jest addytywna: uzupełnia brakującą kolumnę `recovery_mail_queue.base_url` i dopisuje marker 2. Po zatwierdzeniu v2 nie cofaj schematu ani markerów. Stary kod aplikacji może odrzucić marker 2.

**Zakres obrazu awaryjnego:** tylko awaria inicjalizacji po udanej migracji. [Łatka awaryjna](rollback-pr33-v2.patch) jest nakładana na dokładnie ten sam SHA aplikacji co wydanie. Zmienia wyłącznie `db.js`: obraz wymaga markerów 1 i 2 oraz kolumny `base_url`, ale nie wykonuje DDL. Wszystkie poprawki logowania, odzyskiwania, kolejki i backupów pozostają z bieżącej rewizji PR #33. Nie naprawia to uszkodzenia danych ani wspólnego błędu logiki.

Przygotuj obraz z czystego źródła bieżącej, zweryfikowanej rewizji PR #33 (bez lokalnych sekretów):

```sh
set -eu
src=$(mktemp -d)
mkdir "$src/app"
git archive HEAD | tar -x -C "$src/app"
cd "$src/app"
git apply --check docs/rollback-pr33-v2.patch
git apply docs/rollback-pr33-v2.patch
grep -F "SELECT version FROM glos_migrations ORDER BY version" db.js
grep -F "SELECT base_url FROM recovery_mail_queue LIMIT 0" db.js
docker build -t glos:pr33-repair-v2 .
```

1. Zweryfikuj obraz i zapisz jego niezmienny identyfikator oraz sposób uruchomienia na docelowej usłudze. Przećwicz zmianę obrazu i powrót na osobnym Render z syntetycznymi danymi. Bez dostępnego, sprawdzonego artefaktu wstrzymaj wdrożenie.
2. W razie awarii wstrzymaj ruch i zadania w tle. Potwierdź usługę, bazę i schemat: `SELECT version FROM glos_migrations ORDER BY version` musi zwrócić dokładnie 1, 2; `SELECT base_url FROM recovery_mail_queue LIMIT 0` ma się powieść. Przy innym wyniku zatrzymaj procedurę.
3. Uruchom zweryfikowany obraz awaryjny na tej samej bazie, bez rotacji administratora ani zmiany sekretów. Sprawdź logi, HTTP 200 i `database: ok` na `/api/health`, odczyt, kontrolowany zapis testowy i restart przed wznowieniem ruchu. Przy błędzie utrzymaj przerwę i eskaluj do administratora.
4. Przy podejrzeniu utraty danych zatrzymaj zapisy. [Odtwarzanie kopii](POSTGRES_BACKUP_RUNBOOK.md) wykonuj osobno do nowej chronionej bazy, bez automatycznego przełączenia.

**Wcześniejsza próba lokalna 26.12.2026 — PASS na syntetycznych danych — nie jest odbiorem nowego obrazu awaryjnego.** Dotyczyła starego kodu i nie potwierdza zachowania obecnych zabezpieczeń sesji ani kolejki. Nowy workflow buduje fallback z tego samego SHA co kandydat wydania. **Render: BLOCKED** — nie wykonano próby przełączenia na platformie; odbiór staging i rzeczywisty test odtworzenia nadal są wymagane.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->
