# Procedura kopii i odtworzenia PostgreSQL

Ta procedura dotyczy bazy PostgreSQL `glos-uczniow`. Nie importuje danych ze starego SQLite, nie resetuje bazy źródłowej i nie zmienia jej schematu.

## 1. Aktualny plan i wbudowana ochrona Render

Instancja `glos-uczniow` ma plan `0.1c-256mb`, który w aktualnej dokumentacji Render jest oznaczony jako płatny plan o starszej nazwie `basic-256mb`. Nie jest to plan Free. Baza ma PostgreSQL 16 i 1 GB przestrzeni dyskowej.

Render zapewnia ciągłe kopie na potrzeby Point-in-Time Recovery (PITR) dla płatnych instancji PostgreSQL. Okno odzyskiwania zależy od planu workspace'u: Hobby — 3 dni, Pro lub wyższy — 7 dni. Przed użyciem sprawdź dokładny dostępny zakres na stronie **Recovery** tej bazy.

Dodatkowo w **Recovery → Create export** można ręcznie wygenerować logiczny eksport. Render przechowuje go przez 7 dni, dlatego po zakończeniu eksportu pobierz plik i zachowaj go w zatwierdzonym, bezpiecznym miejscu poza Render.

PITR pomaga cofnąć bazę do wcześniejszego stanu, ale nie zastępuje niezależnej kopii logicznej. Własny `pg_dump` i okresowy test `pg_restore` pozostają częścią procedury.

## 2. Bezpieczne przygotowanie połączeń

Są dwie odrębne drogi. **Recovery → Create export** w Render Dashboard tworzy archiwum katalogowe **.dir.tar.gz** i nie wymaga zewnętrznego połączenia z komputera ani zmiany allowlisty. Własny **pg_dump** korzysta z **External Database URL**, wymaga TLS i może wymagać tymczasowego wpisu IP komputera. Główna baza ma obecnie pustą allowlistę zewnętrzną. Nie zmieniaj jej automatycznie; przed własnym pg_dump uzgodnij zakres i czas dostępu z opiekunem technicznym. Nigdy nie ustawiaj 0.0.0.0/0.

1. Otwórz Render Dashboard i wybierz bazę `glos-uczniow`.
2. W sekcji **Connect** pobierz **External Database URL**. Do lokalnego komputera nie używaj Internal Database URL.
3. W sekcji Networking dodaj tylko aktualny publiczny adres IP komputera wykonującego kopię jako pojedynczy wpis `/32`.
4. Nie ustawiaj `0.0.0.0/0`. Nie publikuj URL bazy, hasła ani pliku kopii.
5. Po zakończeniu zewnętrznych operacji usuń tymczasowy wpis IP, o ile nie jest potrzebny do innego zatwierdzonego połączenia.

Połączenia zewnętrzne wymagają TLS. Aplikacja na Render w tym samym regionie i workspace powinna korzystać z wewnętrznego URL i nie wymaga publicznego otwierania bazy.

## 3. Narzędzia i lokalizacja plików

Używaj PostgreSQL Client Tools w wersji 16. W PowerShell możesz sprawdzić ich lokalizację poleceniem:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" --version
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --version
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" --version
```

Jeśli narzędzia nie są w PATH, wywołuj je pełną ścieżką albo dodaj katalog `C:\Program Files\PostgreSQL\16\bin` do PATH.

W katalogu repozytorium uruchom `npm ci`. Pliki kopii domyślnie trafiają do `%USERPROFILE%\GlosUczniowBackups`, poza repozytorium. Nie dodawaj ich do GitHub.

Kopia może zawierać konta i dane użytkowników. Traktuj ją jak poufny zbiór danych szkolnych: nie wysyłaj jej na czat, do prywatnego dysku współdzielonego ani osobom nieuprawnionym. **Szkoła potwierdziła akceptację zasad dotyczących miejsca przechowywania kopii zapasowych, uprawnionych osób mających do nich dostęp i okresu retencji kopii (26.11.2026, na podstawie potwierdzenia właściciela projektu).** Wykorzystuj wyłącznie miejsce, zakres uprawnień i okres przechowywania zgodne z ustaleniami szkoły; szczegółowych wartości nie zapisujemy tutaj, ponieważ nie zostały przekazane do repozytorium. Na Windows prawa dostępu zależą od ACL folderu i konta systemowego — samo `umask` procesu nie zastępuje kontroli uprawnień Windows.

## 4. Wykonanie własnej kopii `pg_dump`

W PowerShell pobierz URL w trybie ukrytego wpisywania i ustaw go tylko na czas eksportu:

```powershell
$secure = Read-Host "External Database URL z Render" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  # Wartości potwierdzone niezależnie w Render Dashboard (zob. docs/POSTGRES-MIGRATION.md)
  $env:BACKUP_EXPECTED_DATABASE = Read-Host "Oczekiwana nazwa bazy (BACKUP_EXPECTED_DATABASE)"
  $env:BACKUP_EXPECTED_HOST = Read-Host "Oczekiwany host bazy (BACKUP_EXPECTED_HOST)"
  $env:BACKUP_SSLROOTCERT = Read-Host "Ścieżka do pliku certyfikatu CA (BACKUP_SSLROOTCERT)"
  npm run backup:postgres
}
finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:BACKUP_EXPECTED_DATABASE -ErrorAction SilentlyContinue
  Remove-Item Env:BACKUP_EXPECTED_HOST -ErrorAction SilentlyContinue
  Remove-Item Env:BACKUP_SSLROOTCERT -ErrorAction SilentlyContinue
}
```

Skrypt zapisuje archiwum custom-format `.dump` oraz osobny plik `.sha256`. Sprawdza, czy `pg_restore --list` odczytuje archiwum, oblicza SHA-256 i usuwa niekompletny plik po błędzie. Nie zapisuje do źródłowej bazy.

Po eksporcie zweryfikuj kopię: porównaj SHA-256 i wykonaj `pg_restore --list` na konkretnym pliku. Nie uznawaj kopii za sprawdzoną wyłącznie dlatego, że plik istnieje.

## 5. Test odtworzenia na osobnej, lokalnej bazie

Test wykonuj na komputerze uprawnionym do obsługi kopii, najlepiej w izolowanym kontenerze PostgreSQL 16. Nie używaj bazy Render jako celu testowego.

Sprawdź, czy Docker Desktop działa:

```powershell
docker --version
docker info
```

Uruchom tymczasową, pustą bazę testową:

```powershell
docker run --name glos-postgres-restore-test --rm -e POSTGRES_PASSWORD=local-only-test -e POSTGRES_DB=glos_restore_test -p 127.0.0.1:5433:5432 -d postgres:16
```

Poczekaj na gotowość:

```powershell
docker exec glos-postgres-restore-test pg_isready -U postgres -d glos_restore_test
```

W katalogu repozytorium ustaw testowy adres lokalny i uruchom sprawdzający skrypt:

```powershell
$env:RESTORE_DATABASE_URL = "postgresql://postgres:local-only-test@127.0.0.1:5433/glos_restore_test"
npm run verify:postgres-backup -- "$HOME\GlosUczniowBackups\NAZWA-KOPII.dump"
Remove-Item Env:RESTORE_DATABASE_URL -ErrorAction SilentlyContinue
```

Skrypt wymusza host lokalny, nazwę bazy zawierającą `test`, poprawną sumę SHA-256 i pustą bazę docelową. Nie używa `DROP` ani `--clean`. Zaliczenie wymaga komunikatu `ODTWORZENIE ZALICZONE` i wyniku `22/22` wymaganych tabel schematu. Raportuje tylko liczbę kont według roli, bez danych osobowych.

Po teście zatrzymaj kontener:

```powershell
docker stop glos-postgres-restore-test
```

Jeśli Docker nie jest dostępny, nie instaluj ani nie zmieniaj niczego na serwerze Render. Przygotuj lokalne, osobne środowisko PostgreSQL 16 z pustą bazą o nazwie zawierającej `test`; skrypt odtworzenia zaakceptuje wyłącznie localhost.

### 5B. Odtworzenie eksportu z Render Dashboard (.dir.tar.gz)

**Nie przekazuj pliku Render .dir.tar.gz do verify-postgres-backup.js.** Ten skrypt obsługuje pojedynczy custom-format .dump z sąsiednim plikiem .sha256. Eksport Dashboard jest archiwum katalogowym i wymaga osobnego odtworzenia.

1. Pobierz export z Recovery → Create export i zachowaj go w lokalizacji zaakceptowanej przez szkołę.
2. Oblicz i zachowaj sumę SHA-256 pobranego pliku:

\`\`\`powershell
Get-FileHash .\NAZWA-EKSPORTU.dir.tar.gz -Algorithm SHA256
\`\`\`

3. Rozpakuj plik do odrębnego katalogu:

\`\`\`powershell
New-Item -ItemType Directory -Force -Path .\restore-work
tar -xzf .\NAZWA-EKSPORTU.dir.tar.gz -C .\restore-work
\`\`\`

4. Znajdź podkatalog zawierający toc.dat i sprawdź, czy archiwum jest czytelne:

\`\`\`powershell
pg_restore --list .\restore-work\NAZWA-BAZY
\`\`\`

5. Odtwórz archiwum wyłącznie do pustej lokalnej bazy testowej PostgreSQL 16. Nie dodawaj --clean ani --if-exists:

\`\`\`powershell
pg_restore --dbname="postgresql://postgres:local-only-test@127.0.0.1:5433/glos_restore_test" --verbose --exit-on-error --single-transaction --no-owner --no-privileges --format=directory .\restore-work\NAZWA-BAZY
\`\`\`

6. Sprawdź obecność wszystkich wymaganych tabel:

\`\`\`sql
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
  AND table_name IN (
    'users', 'sessions', 'recovery_tokens', 'recovery_mail_events',
    'recovery_mail_queue', 'admin_mfa', 'admin_mfa_recovery_codes',
    'admin_mfa_challenges', 'surveys', 'survey_vote_marks', 'survey_votes',
    'events', 'event_registrations', 'event_feedback', 'feedback_forms',
    'feedback_submission_marks', 'feedback_responses', 'ideas',
    'idea_supports', 'impacts', 'points_log', 'audit_log'
  );
\`\`\`

Oczekiwany wynik: **22**. Restore musi zakończyć się bez błędów. Nie kopiuj ani nie publikuj danych uczniów w raporcie.

Oficjalna dokumentacja Render wskazuje, że Create export tworzy archiwum .dir.tar.gz, które należy rozpakować i odtworzyć przez pg_restore z formatem directory: https://render.com/docs/postgresql-backups.

## 6. Harmonogram kopii

Dla obecnej małej aplikacji szkolnej przyjmujemy na start:

- **PITR Render:** działa automatycznie dla płatnej instancji; sprawdzaj dostępne okno Recovery co miesiąc.
- **Eksport logiczny Render:** raz w tygodniu, w piątek po zakończeniu aktywności użytkowników. Wykonaj **Recovery → Create export**, a po zakończeniu pobierz archiwum tego samego dnia do miejsca zatwierdzonego przez szkołę. Nie polegaj na 7-dniowym przechowywaniu Render jako archiwum długoterminowym.
- **Własny `pg_dump`:** przed każdą migracją, zmianą schematu lub ryzykownym wdrożeniem; dodatkowo raz w miesiącu jako niezależny eksport.
- **Test odtworzenia:** raz na kwartał oraz przed istotną migracją. Testuj wyłącznie na osobnej bazie testowej.
- **Retencja lokalnych kopii:** szkoła zatwierdza okres przechowywania i sposób usuwania kopii. Nie twórz prywatnego archiwum danych uczniów poza zatwierdzonym obiegiem.

Automatyzację eksportu do zewnętrznego magazynu (np. S3) można rozważyć później, jeśli szkoła zatwierdzi lokalizację, szyfrowanie, klucze i koszty. Nie zapisuj kopii na efemerycznym dysku usługi Render jako jedynej lokalizacji.

## 7. Procedura awaryjnego odtworzenia

1. Zgłoś incydent opiekunowi technicznemu szkoły i wstrzymaj dalsze zmiany danych, jeśli jest to bezpieczne i możliwe.
2. Ustal przybliżony czas błędu i wybierz właściwą metodę: PITR, jeśli mieści się w dostępnym oknie, albo odtworzenie z pobranego eksportu.
3. Przy PITR użyj **Recovery → Restore Database**. Render tworzy nową instancję — nie przełączaj aplikacji, dopóki nowa baza nie zostanie sprawdzona.
4. Przy ręcznym odtworzeniu użyj pustej, oddzielnej bazy docelowej i dopasowanych narzędzi PostgreSQL 16. Nigdy nie odtwarzaj testowo na jedynej bazie źródłowej.
5. Zweryfikuj schemat, liczbę tabel, konta i podstawowe działanie aplikacji.
6. Zmianę `DATABASE_URL` na nową instancję wykonuje wyłącznie upoważniony opiekun po akceptacji i teście. Zachowaj oryginalną bazę do zakończenia walidacji i zatwierdzenia planu wycofania.

## 8. Stara baza SQLite — decyzja z 26.11.2026

Właściciel projektu potwierdził 26.11.2026, że na starej usłudze `glos-uczniow-slo7-demo` nigdy nie było prawdziwych danych uczniów — wyłącznie wpisy testowe/demo. W związku z tym osobny backup ani migracja tego SQLite nie są wymagane w celu zachowania danych szkolnych. Nie należy jednak używać usługi Free bez Persistent Disk do przechowywania prawdziwych danych uczniów.

Starą usługę można pozostawić bez zmian do zakończenia przełączenia na docelowe środowisko. Jej wyłączenie lub usunięcie wymaga osobnej decyzji. Jeżeli pojawi się nowa informacja, że w bazie znalazły się prawdziwe dane osobowe, należy ponownie otworzyć ocenę przed restartem lub redeployem.

Nie scalaj PR do `main` ani nie uruchamiaj wersji dla uczniów, dopóki test odtworzenia PostgreSQL, świeży eksport przed produkcyjnym cutover, przeglądarkowe smoke testy oraz akceptacja szkoły nie zostaną udokumentowane.
