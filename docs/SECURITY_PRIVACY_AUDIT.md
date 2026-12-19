# Wstępny audyt prywatności i bezpieczeństwa — Głos Uczniów SLO7

> **Stan kontrolny na 19.12.2026:** aktualna gałąź `feat/manual-pin-recovery` jest wdrożona na STAGING (commit `00c78bf`, deploy `dep-dcj8o53l550s73c29vpg`, status `LIVE`). Nie oznacza to odbioru funkcji: startowa kontrola Gmail SMTP kończy się `SMTP_AUTH_FAILED` / `535`, a pełnego E2E i rzeczywistego odbioru wiadomości nie potwierdzono. PR #18 pozostaje Draft. Zewnętrzne zapytanie do PostgreSQL jest blokowane pustą allowlistą IP; nie poszerzano dostępu. Projekt retencji danych aplikacyjnych pozostaje w repozytorium oznaczony jako `NIEZATWIERDZONY`. Historyczne wzmianki o braku wdrożenia i statusie sekretu należy interpretować według daty opisanej sekcji; aktualny status jest podany w tej notatce.


**Data aktualizacji:** 27 listopada 2026 r. (audyt pierwotny: 14 listopada 2026 r.)
**Zakres:** przegląd statyczny gałęzi `feat/postgres-backend-migration` oraz aktualizacje kodu na gałęzi `feat/manual-pin-recovery`, backendu Express, adaptera PostgreSQL/SQLite, frontendu i testów integracyjnych. Ten raport nie jest audytem prawnym, testem penetracyjnym ani potwierdzeniem bezpieczeństwa wdrożonej produkcji.

> **Aktualizacja 9.12.2026 — odzyskiwanie PIN-u:** historyczne wzmianki o Brevo niżej opisują poprzedni stan z listopada i nie są aktualną decyzją. Gałąź `feat/manual-pin-recovery` usuwa aktywną integrację Brevo i wprowadza ręczną weryfikację przez administratora oraz Gmail SMTP. Tymczasowy PIN ma dokładnie 72 godziny od pozytywnego przyjęcia wiadomości przez SMTP, jest haszowany bcrypt i wymaga natychmiastowej zmiany. Kod nie został jeszcze wdrożony na staging; brak sekretu `SMTP_PASS`, rzeczywistej wysyłki i testu E2E na stagingu. Nie traktować tej aktualizacji jako odbioru funkcji.

## 1. Status i ograniczenia audytu

- Przegląd dotyczy kodu w gałęzi migracyjnej, a nie wdrożenia `main`.
- Nie odczytywano danych osobowych uczniów z produkcyjnej ani stagingowej bazy.
- 26.11.2026 właściciel potwierdził, że stara usługa SQLite zawierała wyłącznie dane testowe/demo, nigdy prawdziwe dane uczniów. Wymóg zabezpieczenia lub migracji tej bazy jako źródła danych szkolnych został zamknięty; decyzję zapisano w `docs/DATA_BACKUP_STATUS_2026-11-26.md` i `docs/POSTGRES_BACKUP_RUNBOOK.md`.
- 22.11.2026 wykonano lokalny test odtworzenia rzeczywistego archiwum `pg_dump` do dedykowanej, pustej bazy PostgreSQL 16: suma SHA-256 poprawna, `pg_restore` zakończony kodem 0, odtworzono 19/19 tabel oraz wykryto 1 konto administratora i 2 konta uczniów. Test nie używał `DROP` ani `--clean` i nie wypisywał danych osobowych ani danych logowania. Potwierdza to odtwarzalność tego archiwum, ale nie kompletność docelowego zestawu danych produkcyjnych.
- 26.11.2026 wdrożono na staging pakiet MFA administratora i transport Brevo HTTPS API. Wdrożenie `dep-dc47jih7lnhs73fkkn90` zakończyło się statusem `live`; uruchomiony obraz zawiera kod z commitu `6633733bc603b1e8b7a813c5eccd9529985baaf9`, a wdrożony commit dokumentacyjny to `041c2ca4aaea977d4a1ee1ce55ddebdc45cc9771`. Logi potwierdzają wykonanie `db.init()` i start serwera na porcie 10000. Render ma skonfigurowaną ścieżkę health check `/api/health`, ale bezpośrednia odpowiedź HTTP nie została potwierdzona w tej kontroli.
- Po starcie z 18:26:51 UTC pojawił się 18:41:57 UTC log `npm error ... SIGTERM`. Odstęp ok. 15 minut jest zgodny z automatycznym usypianiem instancji Free po 15 minutach bez ruchu; w sprawdzonych zdarzeniach nie znaleziono `server_failed` ani `server_restarted`. To nie jest dowód błędu aplikacji, ale również nie zastępuje testu żądań HTTP i ponownego wybudzenia.
- Historyczny kod z listopada zgłaszał `recovery.mail configured: no`; w aktualnej gałęzi przygotowano nową kolejkę Gmail SMTP. Render nadal nie ma `SMTP_PASS`, więc rzeczywista wysyłka nie jest skonfigurowana ani potwierdzona.
- Staging ma plan obliczeniowy `free`, jedną instancję w regionie Frankfurt i wyłączone auto-deploy. Render wskazuje, że Free służy do testów, a nie do produkcyjnego ruchu; usługa usypia się po 15 minutach bez przychodzącego ruchu i potrzebuje czasu na wybudzenie. Plan workspace nie zastępuje planu obliczeniowego usługi.
- Usługa demo/legacy `glos-uczniow-slo7-demo` nadal wskazuje na `main` i ma włączone automatyczne wdrożenia. Nie zmieniono tej usługi ani gałęzi `main`.

## 2. Zabezpieczenia potwierdzone w kodzie

- Produkcyjne uruchomienie wymaga `DATABASE_URL` i poprawnego `APP_BASE_URL`; brak konfiguracji zatrzymuje start zamiast cicho zapisywać dane do efemerycznego SQLite.
- Sesje korzystają z losowego tokenu, w bazie przechowywany jest jego SHA-256, a cookie produkcyjne ma `HttpOnly`, `Secure`, `SameSite=Lax` i prefiks `__Host-`.
- Nowe ankiety i formularze w trybie „ograniczone powiązanie” zapisują odpowiedź bez `user_id`; osobny znacznik jednokrotnego udziału zachowuje ID konta, ale bez dokładnego czasu. Dla tych odpowiedzi nie są zapisywane indywidualne punkty ani wpis audytowy. Nie jest to gwarancja pełnej anonimowości.
- Żądania zmieniające stan z panelu administratora i ucznia wymagają uwierzytelnienia, właściwej roli, kontroli `Origin` i limitera żądań.
- API ma `Cache-Control: no-store` dla odpowiedzi zawierających dane kont, ankiet i aktywności.
- Na gałęzi integracyjnej włączono CSP w trybie `Report-Only` wraz z własnym endpointem raportów, limitem 16 KB/30 żądań na minutę i normalizatorem, który dopuszcza wyłącznie dyrektywę, dyspozycję i kod statusu. URL-e, referrery, próbki skryptów i treść polityki są pomijane. Zmiana nie została wdrożona na Render, nie blokuje inline JS i nie jest równoznaczna z egzekwowaniem restrykcyjnej CSP.
- PIN-y są haszowane bcrypt; jednorazowe linki resetowania są przechowywane jako SHA-256, a sekret tokenu w kolejce jest szyfrowany AES-256-GCM.
- Aktywacja konta ucznia, oddawanie głosu, zapis na wydarzenie i użycie tokenu resetu są objęte transakcjami oraz testami scenariuszy współbieżnych.
- W testach CI baza testowa jest ograniczona do jawnie dozwolonych baz lokalnych; testy odmawiają połączenia z hostami zewnętrznymi i nazwami baz produkcyjnych.
- Projekt harmonogramu retencji i protokół akceptacji przygotowano w `docs/DATA_RETENTION_AND_ANONYMITY.md`; wartości pozostają propozycją do decyzji szkoły, a automatyczne kasowanie danych głównych nie zostało włączone.
- **26.11.2026 — MFA administratora:** dodano TOTP, szyfrowanie sekretu, jednorazowe kody awaryjne, blokadę powtórzeń i krótką sesję administratora. Oba workflowy CI przeszły. Pakiet wdrożono na staging (`dep-dc47jih7lnhs73fkkn90`, status `live`). Pozostaje interaktywny enrolment administratora, bezpieczne zapisanie kodów awaryjnych i test kolejnego logowania.
- **9.12.2026 — ręczne odzyskiwanie PIN-u (gałąź nie wdrożona):** dodano schemat zgłoszeń i kolejki dla PostgreSQL/SQLite, ręczne zatwierdzanie przez administratora, wygenerowanie 12-cyfrowego PIN-u, bcrypt, szyfrowanie AES-256-GCM w kolejce, wymuszenie zmiany PIN-u i termin 72 godzin. Transport jest wyłącznie SMTP; aktywna integracja Brevo została usunięta. Automatyczne testy i rzeczywista wysyłka nadal wymagają potwierdzenia.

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
- Drugi składnik TOTP dodano 26.11.2026: po poprawnym e-mailu i PIN-ie administrator musi przejść enrolment albo podać aktualny kod TOTP / jednorazowy kod awaryjny. Szczegóły i nierozstrzygnięte testy ręczne opisano w sekcji 4.
- Sam PIN, nawet 6–12-cyfrowy, nie zastępuje MFA.

### 3.7. Ograniczenie kontekstu budowania obrazu Docker

W repozytorium dodano \`.dockerignore\`, wykluczający pliki środowiskowe i sekrety, lokalne bazy SQLite, katalogi danych i kopii, archiwa backupów, \`.git\`, \`node_modules\` oraz materiał kluczy prywatnych. \`scripts/check-frontend.js\` sprawdza obecność kluczowych reguł, a workflow CI buduje obraz Docker. Reguły są obecne na gałęzi migracyjnej i zostały uwzględnione w obrazie zbudowanym oraz wdrożonym na staging 26.11.2026. Nie oznacza to wdrożenia na produkcyjny `main`.

### 3.8. Uprawnienie do wysłania opinii po wydarzeniu

Endpoint \`/api/student/event-feedback\` sprawdza teraz w transakcji, czy konto ma zapis na wydarzenie, zanim zapisze opinię, naliczy punkty i utworzy wpis audytowy. Test integracyjny sprawdza, że niezapisany uczeń otrzymuje 403 i nie dostaje punktów, a zapisany uczeń może wysłać opinię.

### 3.11. Raportowanie naruszeń CSP z minimalizacją danych

Na gałęzi integracyjnej PR #23 dołączono wcześniej przygotowany odbiornik dla raportów CSP:
- polityka `Content-Security-Policy-Report-Only` wskazuje własny endpoint `/api/security/csp-report`;
- endpoint przyjmuje starszy format `application/csp-report` oraz format Reporting API, ogranicza treść żądania do 16 KB i ruch do 30 żądań na minutę;
- zapisuje wyłącznie nazwę dyrektywy, opcjonalną dyspozycję i poprawny kod statusu;
- celowo pomija URL dokumentu, blokowanego zasobu, referrer, próbkę skryptu i oryginalną treść polityki, ponieważ te pola mogą zawierać dane wpisane przez użytkownika lub tokeny;
- raporty nie zmieniają danych aplikacyjnych i nie wymagają logowania.

Zmiana znajduje się w gałęzi PR #23 i nie została wdrożona na Render. CSP pozostaje w trybie Report-Only, dopuszcza obecny inline JavaScript (`'unsafe-inline'`) i nie egzekwuje ograniczeń. Przed przejściem do CSP egzekwowanej trzeba przeanalizować rzeczywiste raporty, usunąć inline JS/handlery lub zastąpić je nonce/hash, a następnie wykonać osobny odbiór.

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
| **Wysoki** | Content Security Policy | Na gałęzi integracyjnej PR #23 CSP ma tryb `Report-Only`, własny endpoint raportów, limit 16 KB/30 żądań na minutę oraz normalizator pomijający dane mogące zawierać identyfikatory, tokeny i treść uczniów. Zmiana nie została wdrożona. Polityka nadal dopuszcza inline JavaScript (`'unsafe-inline'`) i nie chroni w pełni przed XSS. Kolejny etap: przejrzeć raporty po wdrożeniu testowym, przenieść skrypt i obsługę zdarzeń do nonce/hash lub zewnętrznych plików, a dopiero potem rozważyć egzekwowanie CSP. |
| **Staging LIVE 26.11.2026 — enrolment ręczny do potwierdzenia** | Administrator i TOTP MFA | Dodano obowiązkowy drugi składnik TOTP po poprawnym e-mailu i PIN-ie, szyfrowanie sekretu AES-256-GCM, ograniczenie prób, blokadę ponownego użycia tego samego kroku TOTP, 10 jednorazowych kodów awaryjnych (w bazie zapisany HMAC), endpoint regeneracji kodów wyłącznie dla administratora oraz limit sesji admina do 12 godzin bez „Pamiętaj mnie”. CI testuje enrolment, logowanie kodem awaryjnym, ponowne użycie kodu i długość sesji. Pakiet wdrożono na staging (`dep-dc47jih7lnhs73fkkn90`, status `live`); pozostał ręczny enrolment administratora, zapis kodów awaryjnych i test kolejnego logowania. |
| **Średni** | Rate limiting | `express-rate-limit` korzysta z pamięci procesu, więc limity resetują się po restarcie i nie są współdzielone pomiędzy instancjami. Dla aktualnego pojedynczego stagingu to ograniczenie, ale przed skalowaniem potrzebny jest wspólny store (np. Redis/Valkey) i przegląd limitów dla wspólnego szkolnego Wi-Fi. |
| **Średni** | Brak pełnego cyklu życia konta | Dostępna jest dezaktywacja, ale nie ma zatwierdzonego procesu eksportu, usunięcia/anonymizacji konta ani wszystkich powiązanych danych zgodnie z harmonogramem retencji. |
| **Średni** | Backup/restore i plan PostgreSQL | Rzeczywiste archiwum `pg_dump` zostało lokalnie odtworzone 22.11.2026 (PostgreSQL 16, 19/19 tabel, kod wyjścia 0 — według udokumentowanego wyniku testu). Render potwierdza plan DB `0.1c-256mb` — płatny Basic 256 MB, nie Free; PITR jest dostępne dla płatnych instancji. Mechanizmy odzyskiwania hostingu nie zastępują kopii przechowywanej w lokalizacji kontrolowanej przez szkołę. Cotygodniowy eksport i comiesięczny `pg_dump` są opisane jako procedura, ale nie skonfigurowano automatycznego harmonogramu. Szkoła musi zatwierdzić miejsce, dostęp i okres przechowywania kopii. Zewnętrzny odczyt bazy przez hosted connector jest obecnie zablokowany pustą listą IP; nie otwierać publicznego `0.0.0.0/0`. |
| **W trakcie — gałąź `feat/manual-pin-recovery`** | Ręczne odzyskiwanie PIN-u | Kod wprowadza zgłoszenia i ręczną weryfikację administratora, Gmail SMTP, 12-cyfrowy PIN tymczasowy, bcrypt, szyfrowanie AES-256-GCM kolejki, wymuszoną zmianę oraz termin 72 godzin liczony od akceptacji przez SMTP. Gałąź nie została jeszcze wdrożona na staging. `SMTP_PASS` nie jest obecnie ustawione w Render; rzeczywista dostawa i test E2E pozostają niepotwierdzone. Nie umieszczać hasła aplikacji w Git lub czacie. |
| **Zamknięte 26.11.2026** | Legacy SQLite — brak danych uczniów | Właściciel projektu potwierdził, że stara usługa `glos-uczniow-slo7-demo` nigdy nie zawierała prawdziwych danych uczniów, wyłącznie dane testowe/demo. Backup i migracja tej bazy nie są wymagane dla ochrony danych szkolnych. Usługa Free bez Persistent Disk nie może być używana do przechowywania prawdziwych danych; pozostaje bez zmian do osobnej decyzji o wyłączeniu. |
| **Bloker organizacyjny** | Akceptacja szkoły — polityka danych aplikacyjnych | Nadal wymagane jest zatwierdzenie przez szkołę/IOD celów i zakresu danych uczniów, informacji dla uczniów/rodziców, retencji danych aplikacyjnych, uprawnień administratora i procedur incydentów. Odrębnie szkoła potwierdziła 26.11.2026 akceptację miejsca przechowywania kopii zapasowych, dostępu do nich i okresu retencji samych kopii. Ten raport nie zastępuje formalnej akceptacji pozostałych kwestii ani konsultacji prawnej. |

### 4.1. Niezawodność środowiska staging

Staging jest usługą testową na planie Render Free, a nie środowiskiem produkcyjnym. W aktualnej konfiguracji ma jedną instancję i nie ma gwarancji ciągłej dostępności. Render dokumentuje usypianie darmowych usług web po 15 minutach bez przychodzącego ruchu oraz czas wybudzenia po następnym żądaniu. Darmowe usługi nie są przeznaczone do aplikacji produkcyjnych. Przed uruchomieniem uczniowskim trzeba wybrać i zatwierdzić kosztowo właściwy plan usługi web (oddzielnie od planu workspace i PostgreSQL).

### 4.2. Granice weryfikacji po deployu 26.11

- Potwierdzono: build, deploy `live`, `db.init()`, start serwera i port 10000.
- Potwierdzono: PostgreSQL Render ma status `available`; zewnętrzna allowlista IP bazy pozostaje pusta. Nie należy jej otwierać publicznie w celu testów.
- W historycznym audycie nie potwierdzono: bezpośredniej odpowiedzi `/api/health`, interaktywnego logowania administratora ani testu przeglądarkowego. Dla nowej gałęzi ręcznego PIN-u wszystkie testy stagingowe i SMTP pozostają do wykonania.
- Próba otwarcia publicznego URL stagingu z użytych narzędzi zakończyła się błędem dostępności połączenia, a nie odpowiedzią aplikacji. Brak takiej odpowiedzi nie jest dowodem błędu serwera.
## 5. Testy i walidacja

- Dla wcześniejszego HEAD `83d52c01ce3d19b9dafe0ecdff70e1041f4202b3` workflow PR PostgreSQL, bootstrap administratora i workflow push zakończyły się **success** (uruchomienia historyczne: 45059974539, 45059974583 i 45059969300).
- Dla wcześniejszego kodowego HEAD `d6da5dc611b2018c8146ebbab792e6f44c5d1c65` workflow PostgreSQL i bootstrap administratora zakończyły się **success** (run 45189148149 i 45189148037).
- Dla kodowego commita `6633733bc603b1e8b7a813c5eccd9529985baaf9` oba workflowy zakończyły się **success**: PostgreSQL integration (run `45875575237`) i admin bootstrap (run `45875575223`). Job PostgreSQL przeszedł raport podatności (0 podatności w raporcie tego uruchomienia), testy składni/integracji z PostgreSQL i build obrazu Docker; job bootstrap przeszedł test utworzenia i ochrony istniejącego administratora. To są wyniki dla kodowego commita, nie test ręczny całej aplikacji.
- Dla aktualnego kodowego HEAD `9e275babde36a6faa58e147b74ebb1f49bb940e8` workflow PostgreSQL (run `46185822649`) zakończył się **success** 28.11.2026: instalacja zależności, raport podatności i próg wysokich podatności, testy składni/integracji PostgreSQL oraz build produkcyjnego obrazu Docker przeszły. To wynik testów kodu w PR #10; nie jest testem wdrożonej usługi ani ręcznego logowania w przeglądarce.
- Pakiet z 26.11.2026 (historyczny kod MFA/Brevo) był wdrożony na staging; jego deploy i commit nie są wdrożeniem aktualnej gałęzi ręcznego odzyskiwania. Aktualny kod `feat/manual-pin-recovery` nie został jeszcze wdrożony. Nie wolno przenosić statusu dawnego deployu na nową funkcję.
- Poprzedni deploy z 23.11 (`dep-dc25tk4s728c73aaq150`) dotyczył wcześniejszego kodu i został zastąpiony 26.11 nowym wdrożeniem. Nie należy traktować historycznego wyniku health check z 23.11 jako testu aktualnego pakietu MFA/Brevo.
- Testy CI korzystają z odizolowanego PostgreSQL 16 i nie są testem połączenia ani odtworzenia danych z bazy Render. Wykonany lokalny test archiwum opisano w sekcji 1.

## 6. Kryteria zamknięcia audytu

1. Wszystkie nowe testy CI przechodzą na aktualnym HEAD.
2. Model „ograniczonego powiązania” i komunikaty dla uczniów zostają zatwierdzone przez szkołę/IOD; interfejs nie składa silniejszej obietnicy niż rzeczywiste właściwości systemu.
3. Szkoła zatwierdza harmonogram retencji, usuwanie/anonimizację, informację o przetwarzaniu, wyjątki, retencję backupów i właściciela procesu.
4. Po rezygnacji z TOTP wymagany jest odbiór nowego modelu logowania e-mail + hasło na staging, sprawdzenie usuwania starych rekordów MFA po pierwszym poprawnym logowaniu oraz akceptacja niższego poziomu ochrony przez szkołę.
5. CSP Report-Only i prywatnościowy odbiornik raportów są przygotowane na gałęzi integracyjnej PR #23, ale nie są wdrożone na Render. Tryb egzekwowania pozostaje otwarty do czasu przeglądu raportów i refaktoryzacji inline JavaScript/handlerów.
6. Rzeczywisty backup i test lokalnego odtworzenia są udokumentowane; staging deploy i health check `/api/health` przeszły 23.11.2026. Nadal wymagany jest interaktywny test logowania administratora w przeglądarce.
7. Dla nowej gałęzi należy ustawić `RECOVERY_EMAIL_PROVIDER=smtp`, dane dedykowanego Gmail SMTP i sekret `SMTP_PASS`, następnie sprawdzić `recoveryEmailConfigured: true` oraz wykonać rzeczywisty test wysyłki i pełny proces resetu na koncie testowym.

**Wniosek:** kod zawiera solidne mechanizmy uwierzytelniania, kontroli ról, transakcji i ochrony sesji, ale przed przekazaniem aplikacji uczniom pozostają istotne kwestie prywatności i operacyjnego bezpieczeństwa. PR nr 7 nie powinien być scalany do `main`, dopóki kryteria powyżej nie zostaną spełnione i zatwierdzone.


## 7. Zmiana modelu logowania administratora — 28.11.2026

W gałęzi `feat/pwa-installability` aktualizowana jest ścieżka uwierzytelniania administratora:

- **Administrator:** e-mail + hasło do konta, jeden ekran i jedno wysłanie formularza. Brak enrolmentu TOTP, kodu z aplikacji uwierzytelniającej oraz kodów awaryjnych.
- **Uczeń:** bez zmian — kod ucznia lub przypisany e-mail oraz numeryczny PIN.
- Po 5 błędnych próbach konto jest blokowane na 15 minut; sesja administratora wygasa maksymalnie po 12 godzinach i nie obsługuje długiej opcji „Pamiętaj mnie”.
- Nowe hasło administratora ma 12–128 znaków. Jest przechowywane jako hash bcrypt w historycznej kolumnie `pin_hash`; jawne hasło nie jest zapisywane.
- Historyczny reset przez e-mail wykorzystywał jednorazowy link 30-minutowy. W gałęzi `feat/manual-pin-recovery` automatyczny reset PIN-u ucznia jest wyłączony; tylko administrator może zatwierdzić zgłoszenie i wysłać PIN tymczasowy przez SMTP.
- Po pierwszym poprawnym logowaniu administratora w nowej wersji usuwane są stare sekrety TOTP, oczekujące wyzwania oraz kody awaryjne. Nie oznacza to czyszczenia tabel historycznych poza kontem, które zalogowało się poprawnie.
- Zgodność migracyjna zachowuje starsze wartości `BOOTSTRAP_ADMIN_PIN` / `BOOTSTRAP_ADMIN_PIN_HASH`, aby nie blokować istniejących wdrożeń. Dla nowych haseł używa się `BOOTSTRAP_ADMIN_PASSWORD`; kontrolowana rotacja wymaga `ADMIN_CREDENTIALS_RESET_ID`.

**Ocena ryzyka:** e-mail + hasło to pojedynczy składnik uwierzytelniania (wiedza o haśle), a nie MFA. Wybór upraszcza logowanie, ale zmniejsza ochronę względem dwóch niezależnych składników. Kompensujące zabezpieczenia to unikalne, długie hasło, bcrypt, limit prób, blokada konta i ograniczona sesja. Szkoła / osoba odpowiedzialna za bezpieczeństwo powinna świadomie zaakceptować tę zmianę.

**Status wdrożenia:** implementacja jest w PR #10 na gałęzi `feat/pwa-installability`. Nie jest to dowód, że zmiana działa na aktualnym stagingu. Do czasu oddzielnej akceptacji i wdrożenia staging może nadal wyświetlać poprzedni ekran TOTP.

## 8. Weryfikacja zmian logowania

Po zatwierdzeniu i wdrożeniu wymagane jest sprawdzenie na stagingu:
1. Administrator loguje się istniejącym, kontrolowanie zaktualizowanym hasłem i trafia bezpośrednio do panelu bez TOTP.
2. Uczeń nadal loguje się kodem / e-mailem oraz PIN-em.
3. Nieudane logowanie uruchamia blokadę po pięciu próbach, a sesja administratora nie przekracza 12 godzin.
4. Odzyskiwanie hasła administratora i ręczny reset PIN-u ucznia przechodzi pełny test dostarczenia SMTP; dla ucznia musi zostać sprawdzona zmiana tymczasowego PIN-u i dokładne 72 godziny.
5. Po poprawnym logowaniu administratora nie pojawia się ponownie żaden monit TOTP, a przypisane stare rekordy MFA zostały usunięte.

Testy CI nie zastępują ręcznego odbioru w przeglądarce oraz na telefonach.


## 9. Aktualizacja audytu — 29.11.2026

Poniższe informacje korygują historyczne sekcje 1, 2, 4, 5, 7 i 8; opisują stan sprawdzony na stagingu, a nie produkcyjną zgodę na uruchomienie.

### 9.1. Identyfikacja wersji

- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Gałąź staging: `feat/postgres-backend-migration`.
- Commit bazowy audytu: `95ca005fad3fa5388647c0b43f4bc602948dfef3`; aktualny kodowy HEAD i wdrożony staging: `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e`.
- Usługa: `glos-uczniow-staging`, ID `srv-dbrj47t6e07s73bsl96g`.
- Aktualny deploy: `dep-dc62pgd6e07s73ckgm40`, status `live`, uruchomiony 29.11.2026 o 13:47 UTC na commicie `fd4cc7b`.
- Auto-deploy stagingu jest wyłączony; zmiany na branchu nie są publikowane automatycznie.
- Baza `dpg-dbrj0mtbedkc73dopnk0-a`: PostgreSQL 16, status `available`, plan `0.1c-256mb`, 1 GB dysku, allowlista IP pusta. Nie została otwarta na publiczne połączenia.

### 9.2. Uwierzytelnianie i limity

- Bieżący staging używa logowania administratora e-mailem i hasłem bez drugiego składnika TOTP/MFA. Zmiana z 28.11. zastąpiła wcześniejszy przepływ TOTP; wzmianki w sekcjach 1 i 2 o wdrożonym pakiecie MFA z 26.11 opisują stan historyczny, nie obecny.
- Uczniowie logują się kodem lub przypisanym adresem e-mail oraz PIN-em.
- Backend utrzymuje blokadę konta po 5 błędnych próbach na 15 minut.
- W bazowym commicie `95ca005` limity IP wynosiły 30 logowań i 8 aktywacji na 15 minut i liczyły również sukcesy. W aktualnym stagingu (commit `fd4cc7b`; limit wprowadzono w commicie `340bf0b`) limity wynoszą 150 nieudanych żądań na 15 minut; prawidłowe próby są pomijane przez `skipSuccessfulRequests`.
- Ochrona konta nadal blokuje po 5 błędach na 15 minut. Odpowiedzi dla nieznanego, nieaktywowanego, zablokowanego i błędnego poświadczenia są ujednolicone; dla odrzuconych kont wykonywany jest dummy bcrypt compare o tym samym koszcie, aby ograniczyć timing-based enumeration.
- Limiter IP jest pamięciowy i nie współdzieli stanu pomiędzy instancjami; przed skalowaniem potrzebny będzie wspólny store (np. Redis/Valkey). Obecnie usługa ma jedną instancję.
- Test 110 kont logujących się i 110 kont aktywowanych z jednego IP przeszedł w 11 falach po 10. Nie potwierdza 110 jednoczesnych transakcji.
- Logowanie e-mail + hasło nie jest MFA i wymaga świadomej akceptacji szkoły.

### 9.3. Hosting, health check i poczta

- Usługa web staging ma plan obliczeniowy `free`, jedną instancję i automatyczne usypianie. Nie jest odpowiednia do publicznego działania dla całej szkoły.
- PostgreSQL ma osobny plan płatny `0.1c-256mb`; nie należy mylić go z planem usługi web. Nie zmieniano planów ani kosztów.
- W sprawdzonym zakresie logów Render nie znaleziono żądań HTTP 500/502/503. Powtarzające się wpisy `npm error signal SIGTERM` występowały przy zakończeniu instancji po deployach/bezczynności; sam wpis nie dowodzi błędu aplikacji.
- Po deployu `dep-dc62pgd6e07s73ckgm40` Render potwierdził `deploy_ended: succeeded`, a log aplikacji potwierdził udany start po inicjalizacji bazy i nasłuch na porcie 10000. Kod `db.init()` wykonuje inicjalizację schematu i `SELECT 1` przed nasłuchem serwera; to potwierdza udany startup z bazą, ale nie jest tym samym co ręczne pobranie odpowiedzi JSON z `/api/health`.
- Bezpośredni GET `/api/health` nie został potwierdzony przez narzędzia audytowe (publiczny URL nie był osiągalny w podglądzie web); brak request-logu dla tego endpointu. W dniu odbioru należy wykonać ręczny smoke test.
- Zewnętrzny read-only query do PostgreSQL został zablokowany przez pustą allowlistę IP. To bezpieczne ustawienie; nie otwierać bazy do `0.0.0.0/0`.
- Log startowy z 29.11.2026 jest historyczny i zgłaszał `[recovery.mail] configured: no`. Aktualny branch używa Gmail SMTP zamiast Brevo; `SMTP_PASS` nie jest ustawione na Render, więc rzeczywista dostawa nowego przepływu nie jest potwierdzona.

### 9.4. Kopia zapasowa

- 22.11.2026 zaliczono lokalne odtworzenie archiwum `pg_dump` do osobnej, pustej bazy PostgreSQL 16: suma SHA-256 poprawna, `pg_restore` zakończony kodem 0, 19/19 tabel.
- W trakcie audytu 29.11.2026 nie wykonano nowej kopii z Render ani świeżego odtworzenia; test z 22.11. jest dowodem historycznym, nie świeżym backupem.
- Nie otwierano allowlisty bazy do `0.0.0.0/0`; baza pozostała niepubliczna.

### 9.5. PWA, CSP i prywatność

- Manifest, ikony, service worker i test automatyczny PWA istnieją w repozytorium. Service worker nie cache'uje API, sesji ani danych uczniów; moduły wymagają internetu.
- CI nie zastępuje testu instalacji na fizycznym iPhonie ani Androidzie. Takiego testu nie wykonano podczas audytu.
- CSP w gałęzi integracyjnej PR #23 pozostaje `Report-Only` i nadal dopuszcza `'unsafe-inline'`; nie jest egzekwowaną ochroną przed XSS. Odbiornik raportów CSP jest dołączony do PR #23, lecz nie został wdrożony na Render ani odebrany w przeglądarkach.
- Projekt retencji i model ograniczonego powiązania ankiet nadal nie są zatwierdzone przez szkołę/IOD. Treść odpowiedzi i osobny znacznik udziału mogą umożliwić wnioskowanie o autorze; nie wolno obiecywać pełnej anonimowości.

### 9.6. Testy na aktualnym HEAD

Dla aktualnego kodowego commitu `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e` oba workflow GitHub Actions zakończyły się sukcesem 29.11.2026:
- PostgreSQL backend workflow run `46267240386`: kontrola składni, `npm test` na PostgreSQL 16, raport i próg podatności oraz build produkcyjnego obrazu Docker.
- Admin bootstrap workflow run `46267240395`: kontrola składni i test utworzenia administratora oraz ochrony istniejącego konta.
- W historycznym `npm test` zaliczono 20/20 testów dla wcześniejszego commita. Aktualny branch dodaje test SQLite ręcznego odzyskiwania i rozszerza integrację PostgreSQL; nowe wyniki CI nie zostały jeszcze uzyskane.
- `npm audit` w tym uruchomieniu wykazał 0 znanych podatności w zależnościach.

Wyniki historycznego CI nie potwierdzają rzeczywistej dostawy Gmail SMTP, ręcznego logowania w przeglądarce, instalacji na urządzeniach, świeżego backupu Render ani bezpośredniego GET `/api/health`.

**Wniosek aktualny:** staging pozostaje środowiskiem testowym. Limiter kohortowy i aktualne testy automatyczne są już zaliczone na HEAD. Brak gotowości do danych prawdziwych do czasu bezpośredniego smoke testu, konfiguracji recovery, świeżego backupu oraz formalnej akceptacji szkoły/IOD. Nie scalać Draft PR #7 ani #9 automatycznie i nie wdrażać do `main`.


### 9.7. Uwagi do próby 110 jednoczesnych aktywacji

Dwa pierwsze przebiegi testu CI 29.11.2026 pokazały, że 110 jednoczesnych aktywacji przekracza limit oczekiwania puli PostgreSQL (5 połączeń, 10 s). Asynchroniczny bcrypt ogranicza blokowanie pętli zdarzeń, ale nie oznacza, że mała baza obsłuży 110 równoczesnych transakcji. Końcowy test kohorty został zdefiniowany jako 110 kont z jednego IP w 11 falach po 10 żądań i przeszedł w CI na commicie `340bf0b`. **Nie jest to dowód obsługi 110 jednoczesnych aktywacji.** W dniu pilotażu należy monitorować czasy odpowiedzi i timeouty; przed większym ruchem wykonać osobny test wydajnościowy na zasobach o zatwierdzonym planie.
