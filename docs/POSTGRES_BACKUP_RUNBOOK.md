# Procedura kopii i odtworzenia PostgreSQL

Ta procedura dotyczy bazy PostgreSQL `glos-uczniow`. Nie importuje danych ze starego SQLite, nie resetuje bazy źródłowej i nie zmienia jej schematu.

## 1. Aktualny plan i wbudowana ochrona Render

Instancja `glos-uczniow` ma plan `0.1c-256mb`, który w aktualnej dokumentacji Render jest oznaczony jako płatny plan o starszej nazwie `basic-256mb`. Nie jest to plan Free. Baza ma PostgreSQL 16 i 1 GB przestrzeni dyskowej.

Render zapewnia ciągłe kopie na potrzeby Point-in-Time Recovery (PITR) dla płatnych instancji PostgreSQL. Okno odzyskiwania zależy od planu workspace'u: Hobby — 3 dni, Pro lub wyższy — 7 dni. Przed użyciem sprawdź dokładny dostępny zakres na stronie **Recovery** tej bazy.

Dodatkowo w **Recovery → Create export** można ręcznie wygenerować logiczny eksport. Render przechowuje go przez 7 dni, dlatego po zakończeniu eksportu pobierz plik i zachowaj go w zatwierdzonym, bezpiecznym miejscu poza Render.

PITR pomaga cofnąć bazę do wcześniejszego stanu, ale nie zastępuje niezależnej kopii logicznej. Własny `pg_dump` i okresowy test `pg_restore` pozostają częścią procedury.

## 2. Bezpieczne przygotowanie połączenia zewnętrznego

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
  npm run backup:postgres
}
finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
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
docker run --name glos-postgres-restore-test --rm -e POSTGRES_PASSWORD=local-only-test -e POSTGRES_DB=glos_restore_test -p 5433:5432 -d postgres:16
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
