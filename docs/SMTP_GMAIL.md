# Gmail SMTP — diagnostyka, konfiguracja i odbiór

## 1. Co potwierdza błąd 535

Komunikat **535-5.7.8 Username and Password not accepted** oznacza, że serwer Gmail odrzucił uwierzytelnienie SMTP. Sam kod 535 nie ustala przyczyny.

Na podstawie samego 535 nie wolno wnioskować, że:
- weryfikacja dwuetapowa jest wyłączona lub włączona;
- hasło aplikacji nie istnieje, jest nieprawidłowe albo zostało unieważnione;
- użytkownik SMTP wpisał zwykłe hasło zamiast hasła aplikacji;
- problemem jest port lub ustawienie TLS;
- konkretna zmiana w koncie Google spowodowała błąd.

Brak wiadomości z alertem Google nie jest dowodem stanu ustawień konta. Długość sekretu SMTP również nie potwierdza jego poprawności. Nie zapisujemy ani nie udostępniamy historii prywatnej skrzynki w dokumentacji projektu.

Dla każdego incydentu zapisuj osobno: datę i godzinę logu, identyfikator deployu, stabilny kod diagnostyczny oraz wynik kontrolowanego testu. Nie kopiuj pełnych odpowiedzi dostawcy, sekretów, PIN-ów, tokenów ani adresów uczniów.

## 2. Konfiguracja transportu

Dla Gmail SMTP używaj ustawień zgodnych z wybranym portem:

| Port | TLS | SMTP_SECURE |
|---|---|---|
| 465 | TLS od początku połączenia (implicit TLS) | true |
| 587 | STARTTLS po nawiązaniu połączenia | false |

W aplikacji jawna wartość SMTP_SECURE ma pierwszeństwo. Gdy nie jest ustawiona, kod przyjmuje true dla portu 465 i false dla 587.

Wartości do kontrolowanego testu należy ustawiać wyłącznie w Environment usługi **STAGING**, po wcześniejszym potwierdzeniu, że wdrożono tam gałąź z funkcją odzyskiwania PIN-u i że usługa korzysta z odizolowanej bazy testowej.

**Mapowanie Render przyjęte przez właściciela projektu (19.12.2026):**
- `glos-uczniow-slo7-demo` (`srv-dbdn91mq1p3s739708u0`) jest STAGING/TEST; obecnie działa z gałęzi `main`, SQLite i auto-deploy włączonym. Dopóki nie zostanie tam wdrożony kod tej funkcji i zapewniona izolacja danych, nie wykonuj na tej usłudze testu E2E PIN-u ani SMTP.
- `glos-uczniow-staging` (`srv-dbrj47t6e07s73bsl96g`) jest według właściciela **PRODUKCJĄ**, mimo technicznej nazwy; działa z gałęzi `feat/manual-pin-recovery` i ma auto-deploy wyłączony. Nie używaj tej usługi do testowych wiadomości ani testowych kont.

SMTP_PASS musi pozostać sekretem. Właściciel konta sam zarządza poświadczeniami Google i wprowadza sekret bezpośrednio w Render — nie należy wklejać go do czatu, GitHuba, plików projektu ani logów. Nie podłączaj STAGING do jedynej bazy produkcyjnej PostgreSQL.

| Zmienna | Ustawienie |
|---|---|
| RECOVERY_EMAIL_PROVIDER | smtp |
| SMTP_HOST | smtp.gmail.com |
| SMTP_PORT | 465 |
| SMTP_SECURE | true |
| SMTP_USER | pełny adres konta nadawcy |
| SMTP_PASS | sekret SMTP w Render |
| MAIL_FROM | nazwa aplikacji i adres nadawcy zgodny z kontem lub zatwierdzonym aliasem |
| APP_BASE_URL | kanoniczny adres HTTPS aplikacji |
| RECOVERY_ADMIN_EMAIL | opcjonalny adres administratora powiadomień |

Zmiana zmiennych środowiskowych może uruchomić nowy deploy. W tym projekcie auto-deploy STAGING/TEST (`glos-uczniow-slo7-demo`) jest włączony, a auto-deploy PRODUKCJI (`glos-uczniow-staging`) jest wyłączony. Przed każdą zmianą sprawdź nazwę i ID usługi w Render Dashboard; nie wykonuj restartu ani deployu produkcji w ramach testu. Po zapisaniu ustawień na STAGING zaplanuj świadomy deploy tej gałęzi testowej.

## 3. Bezpieczna diagnostyka

Uruchomienie bez adresata wykonuje kontrolę kompletności ustawień, połączenia TLS i uwierzytelnienia:

    npm run smtp:diagnose

Skrypt używa Nodemailera i transporter.verify(). Wynik verify potwierdza, że serwer przyjął połączenie i uwierzytelnienie w danym momencie. Nie potwierdza przyjęcia konkretnej wiadomości ani dostarczenia jej do skrzynki.

Diagnostyka wypisuje tylko zamaskowane adresy, informację o kompletności konfiguracji i stabilny kod błędu. Nie wypisuje wartości SMTP_PASS ani jej długości. Nie zakłada też, że określona długość sekretu dowodzi jego poprawności.

Najważniejsze kody:
- SMTP_AUTH_FAILED — odrzucone uwierzytelnienie; sprawdź po stronie właściciela, czy SMTP_USER i sekret w Render odpowiadają kontu nadawcy oraz czy konto dopuszcza wybraną metodę uwierzytelniania.
- SMTP_CONNECTION_FAILED — problem z połączeniem, DNS, gniazdem lub TLS; sprawdź host, port i zgodność ustawień TLS.
- SMTP_RECIPIENT_REJECTED — serwer odrzucił adres odbiorcy; zweryfikuj go bez ujawniania go w logach.
- SMTP_TEMPORARY_FAILURE — przejściowa odpowiedź serwera; zadanie może być ponowione zgodnie z polityką kolejki.
- SMTP_ERROR — pozostały, nierozpoznany błąd; diagnozuj go bez kopiowania surowej treści odpowiedzi.

Jednorazową wiadomość kontrolną wolno wysłać wyłącznie po uzgodnieniu z właścicielem projektu i na wskazany przez niego adres testowy:

    npm run smtp:diagnose -- --to=ADRES_TESTOWY

Wiadomość nie zawiera PIN-u. Po odpowiedzi Nodemailera trzeba rozróżnić:
1. verify OK — połączenie i uwierzytelnienie zostały przyjęte;
2. accepted przez SMTP — serwer przyjął wiadomość do dalszego przetwarzania;
3. odebrana w skrzynce — człowiek potwierdził obecność wiadomości w kontrolowanej skrzynce, także po sprawdzeniu folderu Spam.

Tylko ostatni punkt potwierdza dostarczenie do skrzynki. Nie wykonuj polecenia z parametrem --to bez zgody i wskazanego adresu.

## 4. Zachowanie kolejek

Aplikacja ma dwie odrębne kolejki:

- recovery_mail_queue — starszy mechanizm linku resetującego hasło administratora; zachowuje limit sześciu prób dla błędów innych niż konfiguracyjne i ograniczony czas życia tokenu. Wiadomość jest uznawana za przyjętą tylko wtedy, gdy adres odbiorcy znajduje się w polu accepted odpowiedzi Nodemailera.
- pin_recovery_mail_queue — kolejka ręcznego odzyskiwania PIN-u ucznia; PIN aktywuje się dopiero po przyjęciu przez SMTP dokładnie adresu pobranego z konta ucznia.

Błędy uwierzytelnienia i połączenia SMTP są klasyfikowane jako problemy konfiguracji. Nie zużywają zwykłego limitu sześciu prób, ale ponowienia są ograniczone czasem życia zadania i kontrolowanym backoffem. Zadania nie są ponawiane bez końca. Błędy odbiorcy i inne błędy niekonfiguracyjne podlegają zwykłym limitom prób.

Dla nowego PIN-u czas życia zadania wysyłkowego wynosi 24 godziny. Po zaakceptowaniu wiadomości przez SMTP PIN tymczasowy jest ważny dokładnie 72 godziny od chwili zapisanej jako sent_at_ms. PIN nie jest aktywowany na podstawie samego verify().

W logach i polach last_error zapisujemy wyłącznie stabilny kod błędu. Nie zapisujemy jawnego PIN-u, surowych sekretów SMTP ani pełnych odpowiedzi serwera.

## 5. Kryterium odbioru

Etap SMTP nie jest zakończony na podstawie samych testów mockujących, zielonego CI ani wyniku verify(). Odbiór rzeczywistej integracji wymaga:
- pozytywnego verify na aktualnym deployu STAGING;
- świadomie zatwierdzonej wiadomości do kontrolowanej skrzynki testowej;
- potwierdzenia jej odbioru w tej skrzynce;
- osobnego testu procesu PIN-u na fikcyjnym koncie testowym, bez danych prawdziwych uczniów.

Jeśli Gmail nadal zwraca 535, pozostaw kolejkę w stanie bezpiecznym, nie zmieniaj zasad logowania i nie oznaczaj integracji SMTP jako zakończonej. Właściciel konta powinien sprawdzić konfigurację uwierzytelniania po swojej stronie i wprowadzić zatwierdzony sekret bezpośrednio do Render.
