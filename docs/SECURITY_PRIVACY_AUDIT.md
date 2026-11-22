# Wstępny audyt prywatności i bezpieczeństwa — Głos Uczniów SLO7

**Data aktualizacji:** 22 listopada 2026 r. (audyt pierwotny: 14 listopada 2026 r.)
**Zakres:** przegląd statyczny gałęzi `feat/postgres-backend-migration`, backendu Express, adaptera PostgreSQL/SQLite, frontendu oraz testów integracyjnych. Ten raport nie jest audytem prawnym, testem penetracyjnym ani potwierdzeniem bezpieczeństwa wdrożonej produkcji.

## 1. Status i ograniczenia audytu

- Przegląd dotyczy kodu w gałęzi migracyjnej, a nie wdrożenia `main`.
- Nie odczytywano danych osobowych uczniów z produkcyjnej ani stagingowej bazy.
- 22.11.2026 wykonano lokalny test odtworzenia rzeczywistego archiwum `pg_dump` do dedykowanej, pustej bazy PostgreSQL 16: suma SHA-256 poprawna, `pg_restore` zakończony kodem 0, odtworzono 19/19 tabel oraz wykryto 1 konto administratora i 2 konta uczniów. Test nie używał `DROP` ani `--clean` i nie wypisywał danych osobowych ani danych logowania. Potwierdza to odtwarzalność tego archiwum, ale nie kompletność docelowego zestawu danych produkcyjnych. Test logowania administratora w przeglądarce i staging health check pozostają otwarte.
- Ostatni znany odczyt stagingu zgłaszał `recovery.mail configured: no`; konfigurację SMTP i dostarczenie wiadomości trzeba ponownie zweryfikować przed uruchomieniem odzyskiwania PIN-u.
- Produkcja nadal wskazuje na `main` i ma włączone automatyczne wdrożenia. Zmiany audytowe nie zostały wdrożone na produkcję.

## 2. Zabezpieczenia potwierdzone w kodzie

- Produkcyjne uruchomienie wymaga `DATABASE_URL` i poprawnego `APP_BASE_URL`; brak konfiguracji zatrzymuje start zamiast cicho zapisywać dane do efemerycznego SQLite.
- Sesje korzystają z losowego tokenu, w bazie przechowywany jest jego SHA-256, a cookie produkcyjne ma `HttpOnly`, `Secure`, `SameSite=Lax` i prefiks `__Host-`.
- Żądania zmieniające stan z panelu administratora i ucznia wymagają uwierzytelnienia, właściwej roli, kontroli `Origin` i limitera żądań.
- API ma `Cache-Control: no-store` dla odpowiedzi zawierających dane kont, ankiet i aktywności.
- PIN-y są haszowane bcrypt; jednorazowe linki resetowania są przechowywane jako SHA-256, a sekret tokenu w kolejce jest szyfrowany AES-256-GCM.
- Aktywacja konta ucznia, oddawanie głosu, zapis na wydarzenie i użycie tokenu resetu są objęte transakcjami oraz testami scenariuszy współbieżnych.
- W testach CI baza testowa jest ograniczona do jawnie dozwolonych baz lokalnych; testy odmawiają połączenia z hostami zewnętrznymi i nazwami baz produkcyjnych.

## 3. Znaleziska naprawione na gałęzi migracyjnej

### 3.1. Stored XSS w statystykach ankiety

Treść odpowiedzi z pierwszego pytania anonimowej ankiety oraz niektóre etykiety klas były wcześniej interpolowane do HTML bez escapowania. Odpowiedź ucznia mogła zostać wyświetlona w panelu administratora jako aktywny HTML. Dodano `esc(...)` w tych miejscach oraz asercje regresyjne w `scripts/check-frontend.js`.

### 3.2. Unieważnianie oczekujących e-maili resetujących PIN

Wcześniej reset PIN-u administratora, zmiana adresu odzyskiwania lub dezaktywacja konta unieważniały token/sesję, ale pozostawiały oczekującą wiadomość w kolejce. Worker mógł wysłać e-mail, którego link był już nieważny. Zmieniono to:

- przed wysłaniem worker ponownie sprawdza ważność tokenu, aktywność konta i zgodność adresu odbiorcy;
- reset PIN-u, zmiana adresu e-mail oraz dezaktywacja konta anulują oczekujące zadania i czyszczą szyfrogram tokenu;
- aktualizacje workera są warunkowe względem statusu `processing`, by nie nadpisać równoczesnego anulowania zadania.

Testy PostgreSQL sprawdzają odrzucenie unieważnionej wiadomości, reset przez administratora, zmianę adresu i dezaktywację.

### 3.3. Ograniczenie danych w dzienniku i instrukcjach

- Dziennik audytowy resetu PIN-u nie zapisuje już szkolnego kodu logowania ucznia.
- Dziennik nie powiela już imion/klas uczniów ani pełnej treści odpowiedzi samorządu w metadanych operacji, gdy wystarcza identyfikator rekordu i typ czynności.
- Endpoint `/api/state` zwraca wyłącznie pola dziennika potrzebne interfejsowi; nie przesyła `details_json` do przeglądarki administratora.
- Instrukcja repozytorium nie zawiera już imienia konkretnego ucznia; kody rejestracyjne mają być przekazywane bezpiecznym, prywatnym kanałem.

### 3.4. Równoczesne błędne logowania

Licznik błędnych prób logowania był aktualizowany na podstawie wartości odczytanej wcześniej; równoczesne żądania mogły nadpisywać sobie wynik. Zmieniono go na atomowe `failed_attempts=failed_attempts+1` z `RETURNING` i dodano test równoczesnych błędnych prób.

### 3.5. Dokładniejsze komunikaty o anonimowości

Frontend nie obiecuje już pełnej anonimowości. Wyjaśnia, że treść odpowiedzi nie zawiera identyfikatora konta, ale system zapisuje osobno znacznik udziału, a w małej grupie metadane mogą pozwalać na domysły.


### 3.6. Minimalna długość PIN-u administratora
   
- Ujednolicono nowy PIN administratora na 6–12 cyfr: w logowaniu, przy tworzeniu konta, przy ręcznej zmianie i w bootstrapie środowiska.
- Formularz logowania sprawdza ten format również po stronie przeglądarki; backend pozostaje źródłem prawdy.
- Przed wdrożeniem należy sprawdzić, czy istniejące konto administratora ma PIN co najmniej 6-cyfrowy, i w razie potrzeby wykonać kontrolowaną rotację po uzgodnieniu z właścicielem konta.
- Nadal nie ma MFA; 6-cyfrowy PIN nie zastępuje drugiego składnika.

### 3.7. Ograniczenie kontekstu budowania obrazu Docker

W repozytorium dodano \`.dockerignore\`, wykluczający pliki środowiskowe i sekrety, lokalne bazy SQLite, katalogi danych i kopii, archiwa backupów, \`.git\`, \`node_modules\` oraz materiał kluczy prywatnych. \`scripts/check-frontend.js\` sprawdza obecność kluczowych reguł, a workflow CI buduje obraz Docker. Zmiana jest wyłącznie na gałęzi migracyjnej; nie oznacza wdrożenia ani zmiany obrazu działającego na produkcji.

### 3.8. Uprawnienie do wysłania opinii po wydarzeniu

Endpoint \`/api/student/event-feedback\` sprawdza teraz w transakcji, czy konto ma zapis na wydarzenie, zanim zapisze opinię, naliczy punkty i utworzy wpis audytowy. Test integracyjny sprawdza, że niezapisany uczeń otrzymuje 403 i nie dostaje punktów, a zapisany uczeń może wysłać opinię.

### 3.9. Niejednoznaczne przypominanie kodu ucznia

Endpoint przypominania kodu wysyła kod tylko wtedy, gdy imię i nazwisko po normalizacji dopasowują się do dokładnie jednego aktywnego konta w podanej klasie i z podanym adresem. Przy wielu identycznych dopasowaniach zachowuje ogólną odpowiedź, ale nie wysyła kodu żadnemu z kont. Dodano testy obu przypadków.

## 4. Otwarte ryzyka i wymagane decyzje

| Priorytet | Obszar | Stan / wymagane działanie |
|---|---|---|
| **Bloker przed prawdziwymi danymi** | Retencja i usuwanie | Brak zatwierdzonego harmonogramu retencji i procedury usuwania/anonimizacji kont oraz powiązanej aktywności. Szkoła musi określić okresy przechowywania i odpowiedzialną osobę. |
| **Bloker przed deklaracją anonimowości** | Ankiety i formularze anonimowe | Treść odpowiedzi ma `user_id = NULL`, ale osobne znaczniki udziału mają identyfikator ucznia i czas utworzenia. W małej grupie dokładność czasu i kolejność wpisów mogą umożliwiać korelację. To nie jest gwarancja anonimowości wobec operatora bazy. Potrzebna jest decyzja szkoły co do modelu ankiet i języka obietnic dla uczniów. |
| **Wysoki** | Content Security Policy | `helmet` ma `contentSecurityPolicy: false`. Frontend korzysta z jednego dużego skryptu inline i licznych inline event handlers; włączenie CSP bez refaktoryzacji zablokowałoby interfejs. Należy przenieść skrypt i obsługę zdarzeń do bezpiecznego modelu z nonce/hash lub zewnętrznych plików, a następnie wdrożyć restrykcyjne CSP. |
| **Wysoki** | Administrator i MFA | Panel administratora uwierzytelnia przez e-mail + numeryczny PIN; brak drugiego składnika. Przed użyciem szkolnym potrzebna jest decyzja o MFA lub innym silniejszym mechanizmie oraz formalny właściciel konta administratora. |
| **Średni** | Rate limiting | `express-rate-limit` korzysta z pamięci procesu, więc limity resetują się po restarcie i nie są współdzielone pomiędzy instancjami. Dla aktualnego pojedynczego stagingu to ograniczenie, ale przed skalowaniem potrzebny jest wspólny store (np. Redis/Valkey) i przegląd limitów dla wspólnego szkolnego Wi-Fi. |
| **Średni** | Brak pełnego cyklu życia konta | Dostępna jest dezaktywacja, ale nie ma zatwierdzonego procesu eksportu, usunięcia/anonymizacji konta ani wszystkich powiązanych danych zgodnie z harmonogramem retencji. |
| **Średni** | Backup/restore i plan PostgreSQL | Rzeczywiste archiwum `pg_dump` zostało lokalnie odtworzone 22.11.2026 (PostgreSQL 16, 19/19 tabel, kod wyjścia 0). Baza PostgreSQL Render ma płatny plan; mechanizmy odzyskiwania hostingu nie zastępują kopii przechowywanej w lokalizacji kontrolowanej przez szkołę. Cotygodniowy eksport i comiesięczny `pg_dump` są opisane jako procedura, ale nie skonfigurowano automatycznego harmonogramu. Szkoła musi zatwierdzić miejsce, dostęp i okres przechowywania kopii. |
| **Bloker operacyjny** | Recovery e-mail | Staging zgłasza `recovery.mail configured: no`. Przed udostępnieniem uczniom trzeba skonfigurować prawidłową skrzynkę SMTP, przetestować dostarczanie i ustalić odpowiedzialność za jej utrzymanie. |
| **Bloker organizacyjny** | Akceptacja szkoły | Szkoła powinna zatwierdzić cel i zakres danych, informację dla uczniów/rodziców, retencję, uprawnienia administratora, procedury incydentów i kopii zapasowych. Ten raport nie zastępuje takiej akceptacji ani konsultacji prawnej. |

## 5. Testy i walidacja

- Dla HEAD \`83d52c01ce3d19b9dafe0ecdff70e1041f4202b3\` workflow PostgreSQL w kontekście PR zakończył się **success**: testy składni i integracji na PostgreSQL 16, \`npm audit --audit-level=high\` oraz produkcyjny build Docker: https://github.com/koksik-gf/Glos-Uczniow/actions/runs/45059974539.
- Test bootstrapu administratora w kontekście PR dla tego samego HEAD zakończył się **success**: https://github.com/koksik-gf/Glos-Uczniow/actions/runs/45059974583.
- Równoległy workflow push PostgreSQL dla HEAD \`83d52c01ce3d19b9dafe0ecdff70e1041f4202b3\` również zakończył się **success**: https://github.com/koksik-gf/Glos-Uczniow/actions/runs/45059969300.
- Testy CI korzystają z odizolowanego PostgreSQL 16 i nie są testem połączenia ani odtworzenia danych z bazy Render. Wykonany lokalny test archiwum opisano w sekcji 1.

## 6. Kryteria zamknięcia audytu

1. Wszystkie nowe testy CI przechodzą na aktualnym HEAD.
2. Model ankiet anonimowych i formularzy zostaje zatwierdzony przez szkołę; interfejs nie składa silniejszej obietnicy niż rzeczywiste właściwości systemu.
3. Szkoła zatwierdza retencję, usuwanie/anonimizację, informację o przetwarzaniu i właściciela konta administratora.
4. Decyzja o MFA / zabezpieczeniu administratora zostaje wdrożona i przetestowana.
5. CSP zostaje wdrożone po refaktoryzacji inline JavaScript albo ryzyko zostaje formalnie zaakceptowane z planem naprawy i terminem.
6. Rzeczywisty backup i test lokalnego odtworzenia są wykonane; nadal wymagane są staging health check oraz test administratora w przeglądarce.
7. Konfiguracja recovery e-mail przechodzi test dostarczenia i resetu.

**Wniosek:** kod zawiera solidne mechanizmy uwierzytelniania, kontroli ról, transakcji i ochrony sesji, ale przed przekazaniem aplikacji uczniom pozostają istotne kwestie prywatności i operacyjnego bezpieczeństwa. PR nr 7 nie powinien być scalany do `main`, dopóki kryteria powyżej nie zostaną spełnione i zatwierdzone.
