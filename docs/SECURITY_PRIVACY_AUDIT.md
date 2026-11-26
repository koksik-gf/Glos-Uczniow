# Wstępny audyt prywatności i bezpieczeństwa — Głos Uczniów SLO7

**Data aktualizacji:** 23 listopada 2026 r. (audyt pierwotny: 14 listopada 2026 r.)
**Zakres:** przegląd statyczny gałęzi `feat/postgres-backend-migration`, backendu Express, adaptera PostgreSQL/SQLite, frontendu oraz testów integracyjnych. Ten raport nie jest audytem prawnym, testem penetracyjnym ani potwierdzeniem bezpieczeństwa wdrożonej produkcji.

## 1. Status i ograniczenia audytu

- Przegląd dotyczy kodu w gałęzi migracyjnej, a nie wdrożenia `main`.
- Nie odczytywano danych osobowych uczniów z produkcyjnej ani stagingowej bazy.
- 26.11.2026 właściciel potwierdził, że stara usługa SQLite zawierała wyłącznie dane testowe/demo, nigdy prawdziwe dane uczniów. Wymóg zabezpieczenia lub migracji tej bazy jako źródła danych szkolnych został zamknięty; decyzję zapisano w `docs/DATA_BACKUP_STATUS_2026-11-26.md` i `docs/POSTGRES_BACKUP_RUNBOOK.md`.
- 22.11.2026 wykonano lokalny test odtworzenia rzeczywistego archiwum `pg_dump` do dedykowanej, pustej bazy PostgreSQL 16: suma SHA-256 poprawna, `pg_restore` zakończony kodem 0, odtworzono 19/19 tabel oraz wykryto 1 konto administratora i 2 konta uczniów. Test nie używał `DROP` ani `--clean` i nie wypisywał danych osobowych ani danych logowania. Potwierdza to odtwarzalność tego archiwum, ale nie kompletność docelowego zestawu danych produkcyjnych.
- 23.11.2026 wdrożono na staging commit `9a3612e5d3c07c3d3f8e862b8385f6b9952fe048` (deploy `dep-dc2504t9fdbs73cefdq0`, status `live`). Kod obejmuje ograniczenie korelacji odpowiedzi, komunikaty „ograniczone powiązanie” i projekt retencji. Usługa wystartowała na porcie 10000; Render oznaczył deploy jako gotowy, a skonfigurowany HTTP health check `/api/health` przeszedł. W sprawdzonym oknie po wdrożeniu nie znaleziono logów poziomu error. Interaktywne testy logowania i modułów w przeglądarce pozostają do sprawdzenia.
- Po wdrożeniu 23.11 staging nadal zgłasza `recovery.mail configured: no`; konfiguracji dostawcy i dostarczenia wiadomości nie potwierdzono.
- Usługa demo/legacy `glos-uczniow-slo7-demo` nadal wskazuje na `main` i ma włączone automatyczne wdrożenia. Nie zmieniono tej usługi ani gałęzi `main`.

## 2. Zabezpieczenia potwierdzone w kodzie

- Produkcyjne uruchomienie wymaga `DATABASE_URL` i poprawnego `APP_BASE_URL`; brak konfiguracji zatrzymuje start zamiast cicho zapisywać dane do efemerycznego SQLite.
- Sesje korzystają z losowego tokenu, w bazie przechowywany jest jego SHA-256, a cookie produkcyjne ma `HttpOnly`, `Secure`, `SameSite=Lax` i prefiks `__Host-`.
- Nowe ankiety i formularze w trybie „ograniczone powiązanie” zapisują odpowiedź bez `user_id`; osobny znacznik jednokrotnego udziału zachowuje ID konta, ale bez dokładnego czasu. Dla tych odpowiedzi nie są zapisywane indywidualne punkty ani wpis audytowy. Nie jest to gwarancja pełnej anonimowości.
- Żądania zmieniające stan z panelu administratora i ucznia wymagają uwierzytelnienia, właściwej roli, kontroli `Origin` i limitera żądań.
- API ma `Cache-Control: no-store` dla odpowiedzi zawierających dane kont, ankiet i aktywności.
- Na gałęzi migracyjnej włączono CSP w trybie `Report-Only`; kontrola `scripts/check-frontend.js` zabezpiecza konfigurację przed przypadkowym usunięciem. Polityka nie blokuje jeszcze skryptów inline i nie jest równoznaczna z egzekwowaniem restrykcyjnej CSP.
- PIN-y są haszowane bcrypt; jednorazowe linki resetowania są przechowywane jako SHA-256, a sekret tokenu w kolejce jest szyfrowany AES-256-GCM.
- Aktywacja konta ucznia, oddawanie głosu, zapis na wydarzenie i użycie tokenu resetu są objęte transakcjami oraz testami scenariuszy współbieżnych.
- W testach CI baza testowa jest ograniczona do jawnie dozwolonych baz lokalnych; testy odmawiają połączenia z hostami zewnętrznymi i nazwami baz produkcyjnych.
- Projekt harmonogramu retencji i protokół akceptacji przygotowano w `docs/DATA_RETENTION_AND_ANONYMITY.md`; wartości pozostają propozycją do decyzji szkoły, a automatyczne kasowanie danych głównych nie zostało włączone.
- **26.11.2026 — MFA administratora:** dodano TOTP, szyfrowanie sekretu, jednorazowe kody awaryjne, blokadę powtórzeń i krótką sesję administratora. Oba workflowy CI przeszły. Pakiet wdrożono na staging (`dep-dc47jih7lnhs73fkkn90`, status `live`). Pozostaje interaktywny enrolment administratora, bezpieczne zapisanie kodów awaryjnych i test kolejnego logowania.
- **26.11.2026 — poczta odzyskiwania:** dodano i wdrożono transport Brevo HTTPS API wraz z testami kontraktu. Staging zgłasza `recovery.mail configured: no`; klucz API i zweryfikowany nadawca nie są jeszcze skonfigurowane. Rzeczywista dostawa wiadomości i reset PIN-u nie są potwierdzone.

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

### 3.5. Dokładniejsze komunikaty o ograniczonym powiązaniu

Frontend nie obiecuje pełnej anonimowości. Tryb w interfejsie jest opisany jako „ograniczone powiązanie”: treść odpowiedzi nie zawiera identyfikatora konta, ale system przechowuje osobny znacznik udziału z ID konta. W małych grupach lub w sytuacjach, gdy znane są informacje zewnętrzne, nadal można próbować wywnioskować autora.


### 3.6. Minimalna długość PIN-u administratora
   
- Ujednolicono nowy PIN administratora na 6–12 cyfr: w logowaniu, przy tworzeniu konta, przy ręcznej zmianie i w bootstrapie środowiska.
- Formularz logowania sprawdza ten format również po stronie przeglądarki; backend pozostaje źródłem prawdy.
- Przed wdrożeniem należy sprawdzić, czy istniejące konto administratora ma PIN co najmniej 6-cyfrowy, i w razie potrzeby wykonać kontrolowaną rotację po uzgodnieniu z właścicielem konta.
- Nadal nie ma MFA; 6-cyfrowy PIN nie zastępuje drugiego składnika.

### 3.7. Ograniczenie kontekstu budowania obrazu Docker

W repozytorium dodano \`.dockerignore\`, wykluczający pliki środowiskowe i sekrety, lokalne bazy SQLite, katalogi danych i kopii, archiwa backupów, \`.git\`, \`node_modules\` oraz materiał kluczy prywatnych. \`scripts/check-frontend.js\` sprawdza obecność kluczowych reguł, a workflow CI buduje obraz Docker. Zmiana jest wyłącznie na gałęzi migracyjnej; nie oznacza wdrożenia ani zmiany obrazu działającego na produkcji.

### 3.8. Uprawnienie do wysłania opinii po wydarzeniu

Endpoint \`/api/student/event-feedback\` sprawdza teraz w transakcji, czy konto ma zapis na wydarzenie, zanim zapisze opinię, naliczy punkty i utworzy wpis audytowy. Test integracyjny sprawdza, że niezapisany uczeń otrzymuje 403 i nie dostaje punktów, a zapisany uczeń może wysłać opinię.

### 3.10. Ograniczenie śladów identyfikacyjnych w odpowiedziach o ograniczonym powiązaniu

Dla nowych odpowiedzi w trybie ograniczonego powiązania:
- rekord `survey_votes` / `feedback_responses` ma `user_id = NULL`;
- osobny znacznik `survey_vote_marks` / `feedback_submission_marks` nadal przechowuje ID konta w celu wymuszenia jednej odpowiedzi, ale `created_at = 0` (brak dokładnego czasu udziału);
- nie są tworzone indywidualne wpisy `points_log` ani `audit_log` dla oddania takiej odpowiedzi;
- frontend nazywa ten tryb „OGRANICZONE POWIĄZANIE”, pokazuje ograniczenia i nie obiecuje pełnej anonimowości;
- testy integracyjne sprawdzają brak powiązanych punktów/audytu i poprawność znacznika, a testy trybu zwykłego potwierdzają zachowanie dotychczasowego przypisywania odpowiedzi do kont.

Nie zmieniano wstecz historycznych rekordów. Starsze odpowiedzi zachowują wcześniejsze znaczniki czasu, punkty i wpisy dziennika. Nie wolno przedstawiać ich jako pozbawionych możliwości korelacji.

### 3.9. Niejednoznaczne przypominanie kodu ucznia

Endpoint przypominania kodu wysyła kod tylko wtedy, gdy imię i nazwisko po normalizacji dopasowują się do dokładnie jednego aktywnego konta w podanej klasie i z podanym adresem. Przy wielu identycznych dopasowaniach zachowuje ogólną odpowiedź, ale nie wysyła kodu żadnemu z kont. Dodano testy obu przypadków.

## 4. Otwarte ryzyka i wymagane decyzje

| Priorytet | Obszar | Stan / wymagane działanie |
|---|---|---|
| **Bloker przed prawdziwymi danymi** | Retencja i usuwanie | Przygotowano projekt harmonogramu, inwentaryzację i protokół akceptacji w `docs/DATA_RETENTION_AND_ANONYMITY.md`. Okresy nie są zatwierdzone przez szkołę/IOD, a automatyczne kasowanie danych głównych nie jest włączone. Przed użyciem prawdziwych danych szkoła musi określić okresy, właściciela procesu, wyjątki i sposób obsługi żądań osób, których dane dotyczą. |
| **Bloker przed deklaracją pełnej anonimowości** | Ankiety i formularze o ograniczonym powiązaniu | Dla nowych odpowiedzi `user_id = NULL`; znacznik jednorazowego udziału zachowuje ID ucznia, ale ma `created_at = 0`. Nie ma indywidualnych punktów ani wpisu audytowego za taką odpowiedź, a panel nie pokazuje listy osób ani frekwencji klas. Nadal możliwe są wnioski z treści odpowiedzi, małej liczby respondentów, zewnętrznej wiedzy lub dostępu operatora do bazy. To nie jest pełna anonimizacja. Szkoła musi zatwierdzić model i komunikat dla uczniów. Historyczne rekordy zachowują poprzednie metadane. |
| **Wysoki** | Content Security Policy | Naprawiono pierwszy etap: `helmet` ustawia CSP `Report-Only` na gałęzi migracyjnej, a `scripts/check-frontend.js` sprawdza obecność tej konfiguracji. Polityka dopuszcza obecny inline JavaScript (`'unsafe-inline'`) i nie egzekwuje ograniczeń; nie należy jej przedstawiać jako pełnej ochrony przed XSS. Kolejny etap: przenieść skrypt i obsługę zdarzeń do bezpiecznego modelu z nonce/hash lub zewnętrznych plików, zebrać naruszenia, następnie wdrożyć CSP w trybie egzekwowania. |
| **Staging LIVE 26.11.2026 — enrolment ręczny do potwierdzenia** | Administrator i TOTP MFA | Dodano obowiązkowy drugi składnik TOTP po poprawnym e-mailu i PIN-ie, szyfrowanie sekretu AES-256-GCM, ograniczenie prób, blokadę ponownego użycia tego samego kroku TOTP, 10 jednorazowych kodów awaryjnych (w bazie zapisany HMAC), endpoint regeneracji kodów wyłącznie dla administratora oraz limit sesji admina do 12 godzin bez „Pamiętaj mnie”. CI testuje enrolment, logowanie kodem awaryjnym, ponowne użycie kodu i długość sesji. Pakiet wdrożono na staging (`dep-dc47jih7lnhs73fkkn90`, status `live`); pozostał ręczny enrolment administratora, zapis kodów awaryjnych i test kolejnego logowania. |
| **Średni** | Rate limiting | `express-rate-limit` korzysta z pamięci procesu, więc limity resetują się po restarcie i nie są współdzielone pomiędzy instancjami. Dla aktualnego pojedynczego stagingu to ograniczenie, ale przed skalowaniem potrzebny jest wspólny store (np. Redis/Valkey) i przegląd limitów dla wspólnego szkolnego Wi-Fi. |
| **Średni** | Brak pełnego cyklu życia konta | Dostępna jest dezaktywacja, ale nie ma zatwierdzonego procesu eksportu, usunięcia/anonymizacji konta ani wszystkich powiązanych danych zgodnie z harmonogramem retencji. |
| **Średni** | Backup/restore i plan PostgreSQL | Rzeczywiste archiwum `pg_dump` zostało lokalnie odtworzone 22.11.2026 (PostgreSQL 16, 19/19 tabel, kod wyjścia 0 — według udokumentowanego wyniku testu). Render potwierdza plan DB `0.1c-256mb` — płatny Basic 256 MB, nie Free; PITR jest dostępne dla płatnych instancji. Mechanizmy odzyskiwania hostingu nie zastępują kopii przechowywanej w lokalizacji kontrolowanej przez szkołę. Cotygodniowy eksport i comiesięczny `pg_dump` są opisane jako procedura, ale nie skonfigurowano automatycznego harmonogramu. Szkoła musi zatwierdzić miejsce, dostęp i okres przechowywania kopii. Zewnętrzny odczyt bazy przez hosted connector jest obecnie zablokowany pustą listą IP; nie otwierać publicznego `0.0.0.0/0`. |
| **Bloker operacyjny — konfiguracja zewnętrzna** | Recovery e-mail | Dodano i wdrożono transport Brevo HTTPS API (port 443) jako alternatywę dla SMTP, pozostawiając dotychczasową trwałą kolejkę, szyfrowanie tokenu, retry i limity. Testy jednostkowe pokrywają format żądania, walidację adresu i odpowiedzi błędów. Staging po wdrożeniu nadal zgłasza `recovery.mail configured: no`, ponieważ w Render Environment nie ma skonfigurowanego klucza Brevo i zweryfikowanego adresu nadawcy. Wymagane: uprawnione konto Brevo, zweryfikowany adres nadawcy, sekrety w Render Environment oraz rzeczywisty test dostarczenia i resetu PIN-u na koncie testowym. Nie umieszczać klucza w Git lub czacie. |
| **Zamknięte 26.11.2026** | Legacy SQLite — brak danych uczniów | Właściciel projektu potwierdził, że stara usługa `glos-uczniow-slo7-demo` nigdy nie zawierała prawdziwych danych uczniów, wyłącznie dane testowe/demo. Backup i migracja tej bazy nie są wymagane dla ochrony danych szkolnych. Usługa Free bez Persistent Disk nie może być używana do przechowywania prawdziwych danych; pozostaje bez zmian do osobnej decyzji o wyłączeniu. |
| **Bloker organizacyjny** | Akceptacja szkoły — polityka danych aplikacyjnych | Nadal wymagane jest zatwierdzenie przez szkołę/IOD celów i zakresu danych uczniów, informacji dla uczniów/rodziców, retencji danych aplikacyjnych, uprawnień administratora i procedur incydentów. Odrębnie szkoła potwierdziła 26.11.2026 akceptację miejsca przechowywania kopii zapasowych, dostępu do nich i okresu retencji samych kopii. Ten raport nie zastępuje formalnej akceptacji pozostałych kwestii ani konsultacji prawnej. |

## 5. Testy i walidacja

- Dla wcześniejszego HEAD `83d52c01ce3d19b9dafe0ecdff70e1041f4202b3` workflow PR PostgreSQL, bootstrap administratora i workflow push zakończyły się **success** (uruchomienia historyczne: 45059974539, 45059974583 i 45059969300).
- Dla wcześniejszego kodowego HEAD `d6da5dc611b2018c8146ebbab792e6f44c5d1c65` workflow PostgreSQL i bootstrap administratora zakończyły się **success** (run 45189148149 i 45189148037).
- Dla HEAD `6633733bc603b1e8b7a813c5eccd9529985baaf9` oba workflowy zakończyły się **success**: PostgreSQL integration (run 45875575237) i admin bootstrap (run 45875575223). Testy obejmują składnię, integrację PostgreSQL 16, enrolment TOTP i kody awaryjne; `npm audit --audit-level=high` wykazał 0 podatności, a produkcyjny obraz Docker został zbudowany.
- Pakiet MFA/Brevo wdrożono na staging 26.11.2026: commit `041c2ca4aaea977d4a1ee1ce55ddebdc45cc9771`, deploy `dep-dc47jih7lnhs73fkkn90`, zdarzenie `deploy_ended` z wynikiem `succeeded`, status deployu `live`. Logi potwierdzają start procesu na porcie 10000; po nowym uruchomieniu nie znaleziono logów poziomu error. Health-check path `/api/health` pozostaje skonfigurowany w Render; bezpośredni odczyt odpowiedzi endpointu z tego narzędzia nie był dostępny.
- Deploy stagingu dla tego HEAD zakończył się `live` (deploy `dep-dc2504t9fdbs73cefdq0`); Render health check `/api/health` przeszedł, a w sprawdzonym oknie nie znaleziono logów poziomu error.
- Testy CI korzystają z odizolowanego PostgreSQL 16 i nie są testem połączenia ani odtworzenia danych z bazy Render. Wykonany lokalny test archiwum opisano w sekcji 1.

## 6. Kryteria zamknięcia audytu

1. Wszystkie nowe testy CI przechodzą na aktualnym HEAD.
2. Model „ograniczonego powiązania” i komunikaty dla uczniów zostają zatwierdzone przez szkołę/IOD; interfejs nie składa silniejszej obietnicy niż rzeczywiste właściwości systemu.
3. Szkoła zatwierdza harmonogram retencji, usuwanie/anonimizację, informację o przetwarzaniu, wyjątki, retencję backupów i właściciela procesu.
4. Kod TOTP MFA administratora jest zaimplementowany, CI zaliczone i commit jest `live` na staging; pozostało interaktywne pierwsze logowanie administratora, zapis kodów awaryjnych i potwierdzenie ponownego logowania.
5. CSP Report-Only jest aktywne na gałęzi migracyjnej; tryb egzekwowania pozostaje otwarty do czasu refaktoryzacji inline JavaScript i obsługi zdarzeń.
6. Rzeczywisty backup i test lokalnego odtworzenia są udokumentowane; staging deploy i health check `/api/health` przeszły 23.11.2026. Nadal wymagany jest interaktywny test logowania administratora w przeglądarce.
7. Brevo HTTPS transport jest zaimplementowany i testowany jednostkowo; pozostało ustawić klucz API oraz zweryfikowany adres nadawcy w Render, sprawdzić recoveryEmailConfigured=true i wykonać rzeczywisty test wysłania/resetu na koncie testowym.

**Wniosek:** kod zawiera solidne mechanizmy uwierzytelniania, kontroli ról, transakcji i ochrony sesji, ale przed przekazaniem aplikacji uczniom pozostają istotne kwestie prywatności i operacyjnego bezpieczeństwa. PR nr 7 nie powinien być scalany do `main`, dopóki kryteria powyżej nie zostaną spełnione i zatwierdzone.
