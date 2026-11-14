# Procedura kopii i odtworzenia PostgreSQL

Ta procedura dotyczy bazy PostgreSQL `glos-uczniow`. Nie importuje danych ze starego SQLite, nie resetuje bazy produkcyjnej i nie zmienia jej schematu.

## Ważne ograniczenie obecnego planu

Instancja Render działa na planie Free (`0.1c-256mb`). Oficjalna dokumentacja Render potwierdza, że ten plan nie zapewnia żadnego rodzaju kopii zapasowych — ani PITR, ani eksportu logicznego w Dashboardzie. Własny eksport `pg_dump` i niezależny test `pg_restore` są więc obowiązkowe.

**Termin ważności:** baza została utworzona 13 listopada 2026 r. Darmowe instancje PostgreSQL wygasają po 30 dniach. Dla tej bazy oznacza to 13 grudnia 2026 r. Po wygaśnięciu jest jeszcze 14-dniowy okres na podniesienie planu; następnie Render usuwa bazę wraz z danymi. Nie traktuj tej instancji jako produkcyjnej. Przed uruchomieniem aplikacji dla uczniów szkoła lub uprawniony opiekun musi zatwierdzić płatny plan i koszty. Nie zmieniam planu automatycznie.

## 1. Przygotowanie dostępu

1. Otwórz Render Dashboard i wybierz bazę `glos-uczniow`.
2. W sekcji **Connect** pobierz **External Database URL**. Do lokalnego komputera nie używaj Internal Database URL.
3. W sekcji Networking dodaj wyłącznie swój aktualny adres IP jako pojedynczy wpis `/32` (lub skorzystaj z przycisku dodania własnego IP, jeśli jest dostępny).
4. Nie ustawiaj `0.0.0.0/0`. Nie publikuj URL bazy, hasła ani pliku kopii.
5. Po wykonaniu eksportu usuń tymczasowy wpis IP.

Lista IP dotyczy połączeń zewnętrznych. Aplikacja staging w tym samym regionie korzysta z wewnętrznego połączenia Render i nie potrzebuje publicznego dostępu do PostgreSQL.

## 2. Narzędzia

Zainstaluj PostgreSQL Client Tools w wersji zgodnej z PostgreSQL 16. W PowerShell sprawdź:

```powershell
pg_dump --version
pg_restore --version
psql --version
```

W katalogu projektu uruchom `npm ci`. Skrypt backupu ustawia maskę uprawnień procesu na `077`, aby pliki tworzone przez `pg_dump` były od początku niedostępne dla innych kont systemowych.

## 3. Wykonanie kopii

Poniższy PowerShell pobiera URL w trybie ukrytego wpisywania i ustawia go wyłącznie na czas eksportu:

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

Skrypt zapisuje kopię custom-format poza repozytorium, domyślnie w katalogu `GlosUczniowBackups` w profilu użytkownika. Sprawdza, czy `pg_restore --list` odczytuje archiwum, liczy SHA-256 i usuwa niekompletny plik po błędzie. Nie wykonuje zapisów do źródłowej bazy i nie wyświetla adresu połączenia.

Kopia zawiera również konta administratorów i ewentualne konta uczniów. Chroń plik tak samo jak dane dostępowe. Nigdy nie dodawaj go do GitHub.

## 4. Przygotowanie lokalnej bazy testowej

Potrzebny jest Docker Desktop i obraz PostgreSQL 16. Uruchom pustą bazę testową:

```powershell
docker run --name glos-postgres-restore-test --rm -e POSTGRES_PASSWORD=local-only-test -e POSTGRES_DB=glos_restore_test -p 5433:5432 -d postgres:16
```

Poczekaj na gotowość:

```powershell
docker exec glos-postgres-restore-test pg_isready -U postgres -d glos_restore_test
```

## 5. Test odtworzenia

Ustaw lokalny adres bazy testowej i wskaż plik kopii:

```powershell
$env:RESTORE_DATABASE_URL = "postgresql://postgres:local-only-test@127.0.0.1:5433/glos_restore_test"
npm run verify:postgres-backup -- "$HOME\GlosUczniowBackups\NAZWA-KOPII.dump"
Remove-Item Env:RESTORE_DATABASE_URL -ErrorAction SilentlyContinue
```

Skrypt wymusza host lokalny, wymaga nazwy bazy zawierającej `test`, sprawdza sumę SHA-256 i odmawia odtwarzania do bazy, która ma już tabele. Nie wykonuje `DROP`, `--clean` ani żadnych operacji na zdalnej bazie.

Zaliczenie: skrypt zgłasza `ODTWORZENIE ZALICZONE`, a liczba tabel schematu wynosi `19/19`. Raportuje jedynie liczbę kont administratorów i uczniów — bez e-maili, nazwisk, PIN-ów ani kodów.

Po teście zatrzymaj lokalny kontener:

```powershell
docker stop glos-postgres-restore-test
```

## 6. Stara baza SQLite — osobne zadanie

Ten runbook nie tworzy kopii starego SQLite. Stara usługa produkcyjna i jej plik bazy muszą pozostać nietknięte. Przed restartem, redeployem lub zmianą konfiguracji starej usługi trzeba uzyskać bezpieczny dostęp do pliku SQLite i wykonać osobny, spójny backup. Nie zakładaj, że plik znajdujący się na efemerycznym systemie plików usługi Free jest trwałą kopią.

Nie scalaj PR do `main` ani nie uruchamiaj wersji dla uczniów, dopóki rzeczywisty eksport PostgreSQL, test jego odtworzenia i kontrola starego SQLite nie zostaną udokumentowane.
