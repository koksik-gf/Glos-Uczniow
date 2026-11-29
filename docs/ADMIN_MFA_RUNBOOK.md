# Procedura MFA administratora — TOTP i kody awaryjne

**Status:** implementacja w gałęzi `feat/admin-mfa-enforcement`; nie jest wdrożona na stagingu ani produkcji.  
**Zależność:** PR #14 (oddzielna rola samorządu) oraz osobny PR MFA.  
**Zakres:** administratorzy systemu. Rola ucznia i samorządu nie korzysta z MFA administratora.

## 1. Przepływ logowania

1. Administrator podaje dotychczasowy e-mail i hasło.
2. Serwer sprawdza hasło i nie tworzy jeszcze sesji.
3. Jeżeli MFA nie jest skonfigurowane, serwer tworzy wyzwanie konfiguracji ważne 10 minut i pokazuje jednorazowy sekret TOTP.
4. Administrator dodaje konto ręcznie w aplikacji uwierzytelniającej, wybierając TOTP, sześć cyfr i okres 30 sekund.
5. Administrator wpisuje aktualny kod. Dopiero po jego poprawnym sprawdzeniu serwer włącza MFA i tworzy sesję.
6. Przy kolejnych logowaniach po haśle wymagany jest kod TOTP lub jednorazowy kod awaryjny.
7. Sesja administratora trwa maksymalnie 12 godzin. Parametr `rememberMe` nie wydłuża sesji administratora.

Weryfikacja TOTP akceptuje niewielkie okno tolerancji zegara. Ten sam krok TOTP nie może zostać zaakceptowany drugi raz.

## 2. Sekret i kody awaryjne

- Sekret TOTP jest generowany losowo, szyfrowany AES-256-GCM i przechowywany w tabeli `admin_mfa`.
- Do szyfrowania wykorzystywany jest istniejący `APP_SECRET`. Musi on mieć co najmniej 32 znaki. Nie należy go zmieniać ani ujawniać w repozytorium lub zgłoszeniu.
- Podczas enrolmentu generowanych jest 10 losowych kodów awaryjnych.
- Kody są wyświetlane tylko raz po poprawnym potwierdzeniu TOTP.
- W bazie przechowywany jest HMAC kodu, nie jego czytelna postać.
- Użyty kod zostaje oznaczony jako wykorzystany i nie może być użyty ponownie.
- Wyzwania logowania przechowują jedynie SHA-256 tokenu, mają krótki termin ważności i limit prób.
- Błędne próby drugiego składnika zwiększają licznik nieudanych logowań administratora; pięć nieudanych prób blokuje konto na 15 minut.

Kody awaryjne należy przechowywać w bezpiecznym, niedostępnym dla innych miejscu. Nie należy umieszczać ich w GitHub, czacie, zwykłym dokumencie współdzielonym ani wysyłać e-mailem.

## 3. Co dzieje się ze starymi sesjami

Po wdrożeniu nowego przepływu middleware odrzuca sesje administratora, jeżeli konto nie ma aktywnego rekordu MFA. Dzięki temu istniejąca sesja utworzona przed wdrożeniem nie omija wymogu drugiego składnika. Administrator loguje się ponownie i przechodzi enrolment.

Zmiana nie zmienia hasła administratora, nie resetuje konta i nie modyfikuje sekretów Render.

## 4. Utrata aplikacji uwierzytelniającej

1. Użyj jednego niewykorzystanego kodu awaryjnego.
2. Po zalogowaniu przejdź do **Bezpieczeństwo → Odnów kody awaryjne**.
3. Wpisz świeży, niewykorzystany kod TOTP. Serwer odrzuci kod powtórzony lub nieaktualny.
4. Po potwierdzeniu wszystkie dotychczasowe kody zostaną unieważnione, a nowy zestaw 10 kodów zostanie pokazany tylko raz. Zapisz go w bezpiecznym miejscu.
5. Jeżeli nie ma dostępu ani do aplikacji, ani do kodów awaryjnych, nie należy ręcznie kasować rekordów MFA w bazie bez formalnej autoryzacji i udokumentowania operacji. Należy przeprowadzić kontrolowaną procedurę odzyskiwania przez uprawnionego operatora.

Nie należy wyłączać MFA ani tworzyć sesji przez bezpośrednią edycję bazy.

## 5. Weryfikacja techniczna

Testy integracyjne PostgreSQL obejmują:
- odrzucenie starej sesji administratora bez MFA;
- brak cookie sesyjnego po samym haśle;
- enrolment oraz wydanie 10 kodów awaryjnych;
- sprawdzenie, że baza przechowuje tylko HMAC-y kodów;
- poprawny TOTP;
- odrzucenie ponownego użycia kroku TOTP;
- poprawny kod awaryjny tylko raz;
- odrzucenie ponownego użycia kodu awaryjnego;
- maksymalnie 12-godzinną sesję niezależnie od `rememberMe`;
- chronioną rotację kodów awaryjnych świeżym TOTP;
- unieważnienie całego poprzedniego zestawu po rotacji i działanie nowego zestawu.

Dodatkowo biblioteka `lib/admin-mfa.js` ma testy Base32, wektorów RFC 6238, generowania TOTP, szyfrowania AES-256-GCM i HMAC kodów awaryjnych.

## 6. Granica wdrożenia

Ta procedura opisuje kod na gałęzi roboczej. Nie stanowi potwierdzenia, że MFA działa na aktualnym stagingu. Przed włączeniem na stagingu wymagane są:
- zielony CI na najnowszym commicie;
- ręczny przegląd PR;
- potwierdzenie, że `APP_SECRET` spełnia minimalną długość, bez odczytywania ani publikowania jego wartości;
- kontrolowany enrolment administratora na stagingu;
- test kolejnego logowania TOTP i jednego kodu awaryjnego;
- bezpieczne zapisanie pozostałych kodów awaryjnych.

Do czasu zakończenia tych czynności nie należy oznaczać konta administratora jako zweryfikowanego pod kątem MFA ani ogłaszać nowego przepływu jako wdrożonego.
