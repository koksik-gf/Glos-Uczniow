# Wstępny audyt prywatności i bezpieczeństwa — Głos Uczniów SLO7

**Data:** 14 listopada 2026 r.
**Zakres:** przegląd statyczny gałęzi `feat/postgres-backend-migration`, backendu Express, adaptera PostgreSQL/SQLite, frontendu oraz testów integracyjnych. Ten raport nie jest audytem prawnym, testem penetracyjnym ani potwierdzeniem bezpieczeństwa wdrożonej produkcji.

## 1. Status i ograniczenia audytu

- Przegląd dotyczy kodu w gałęzi migracyjnej, a nie wdrożenia `main`.
- Nie odczytywano danych osobowych uczniów z produkcyjnej ani stagingowej bazy.
- Nie wykonano rzeczywistego eksportu PostgreSQL, lokalnego odtworzenia kopii ani testu logowania administratora w przeglądarce. Te blokady pozostają otwarte.
- Staging zgłasza `recovery.mail configured: no`; odzyskiwanie PIN-u e-mailem nie jest gotowe do użycia.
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

## 4. Otwarte ryzyka i wymagane decyzje

| Priorytet | Obszar | Stan / wymagane działanie |
|---|---|---|
| **Bloker przed prawdziwymi danymi** | Retencja i usuwanie | Brak zatwierdzonego harmonogramu retencji i procedury usuwania/anonimizacji kont oraz powiązanej aktywności. Szkoła musi określić okresy przechowywania i odpowiedzialną osobę. |
| **Bloker przed deklaracją anonimowości** | Ankiety i formularze anonimowe | Treść odpowiedzi ma `user_id = NULL`, ale osobne znaczniki udziału mają identyfikator ucznia i czas utworzenia. W małej grupie dokładność czasu i kolejność wpisów mogą umożliwiać korelację. To nie jest gwarancja anonimowości wobec operatora bazy. Potrzebna jest decyzja szkoły co do modelu ankiet i języka obietnic dla uczniów. |
| **Wysoki** | Content Security Policy | `helmet` ma `contentSecurityPolicy: false`. Frontend korzysta z jednego dużego skryptu inline i licznych inline event handlers; włączenie CSP bez refaktoryzacji zablokowałoby interfejs. Należy przenieść skrypt i obsługę zdarzeń do bezpiecznego modelu z nonce/hash lub zewnętrznych plików, a następnie wdrożyć restrykcyjne CSP. |
| **Wysoki** | Administrator i MFA | Panel administratora uwierzytelnia przez e-mail + numeryczny PIN; brak drugiego składnika. Przed użyciem szkolnym potrzebna jest decyzja o MFA lub innym silniejszym mechanizmie oraz formalny właściciel konta administratora. |
| **Średni** | Rate limiting | `express-rate-limit` korzysta z pamięci procesu, więc limity resetują się po restarcie i nie są współdzielone pomiędzy instancjami. Dla aktualnego pojedynczego stagingu to ograniczenie, ale przed skalowaniem potrzebny jest wspólny store (np. Redis/Valkey) i przegląd limitów dla wspólnego szkolnego Wi-Fi. |
| **Średni** | Brak pełnego cyklu życia konta | Dostępna jest dezaktywacja, ale nie ma zatwierdzonego procesu eksportu, usunięcia/anonymizacji konta ani wszystkich powiązanych danych zgodnie z harmonogramem retencji. |
| **Bloker operacyjny** | Backup/restore i plan PostgreSQL | Nie potwierdzono rzeczywistego `pg_dump` i `pg_restore`. Obecna baza Render Free nie zapewnia własnych backupów i nie może być uznana za docelową bazę produkcyjną. |
| **Bloker operacyjny** | Recovery e-mail | Staging zgłasza `recovery.mail configured: no`. Przed udostępnieniem uczniom trzeba skonfigurować prawidłową skrzynkę SMTP, przetestować dostarczanie i ustalić odpowiedzialność za jej utrzymanie. |
| **Bloker organizacyjny** | Akceptacja szkoły | Szkoła powinna zatwierdzić cel i zakres danych, informację dla uczniów/rodziców, retencję, uprawnienia administratora, procedury incydentów i kopii zapasowych. Ten raport nie zastępuje takiej akceptacji ani konsultacji prawnej. |

## 5. Testy i walidacja

- GitHub Actions dla aktualnego HEAD `4b28a347d4151b8477835d72b71877df9b4a4952`:
  - Testy PostgreSQL, składni i bezpieczeństwa, `npm audit --audit-level=high` oraz build Docker — **success**: https://github.com/koksik-gf/Glos-Uczniow/actions/runs/43626339317.
  - Test bootstrapu administratora i ochrony istniejącego konta — **success**: https://github.com/koksik-gf/Glos-Uczniow/actions/runs/43626339220.
- `npm audit` w aktualnym uruchomieniu: **0 podatności** (0 info, low, moderate, high i critical).
- Testy CI korzystają z lokalnego PostgreSQL 16 w GitHub Actions; nie są testem odtworzenia rzeczywistej bazy Render.

## 6. Kryteria zamknięcia audytu

1. Wszystkie nowe testy CI przechodzą na aktualnym HEAD.
2. Model ankiet anonimowych i formularzy zostaje zatwierdzony przez szkołę; interfejs nie składa silniejszej obietnicy niż rzeczywiste właściwości systemu.
3. Szkoła zatwierdza retencję, usuwanie/anonimizację, informację o przetwarzaniu i właściciela konta administratora.
4. Decyzja o MFA / zabezpieczeniu administratora zostaje wdrożona i przetestowana.
5. CSP zostaje wdrożone po refaktoryzacji inline JavaScript albo ryzyko zostaje formalnie zaakceptowane z planem naprawy i terminem.
6. Wykonany zostaje rzeczywisty backup i test odtworzenia, staging health check oraz test administratora.
7. Konfiguracja recovery e-mail przechodzi test dostarczenia i resetu.

**Wniosek:** kod zawiera solidne mechanizmy uwierzytelniania, kontroli ról, transakcji i ochrony sesji, ale przed przekazaniem aplikacji uczniom pozostają istotne kwestie prywatności i operacyjnego bezpieczeństwa. PR nr 7 nie powinien być scalany do `main`, dopóki kryteria powyżej nie zostaną spełnione i zatwierdzone.
