# Odzyskiwanie PIN-u przez e-mail i MFA administratora

**Zakres:** gałąź `feat/postgres-backend-migration`. Ta instrukcja opisuje konfigurację Brevo przez HTTPS API i dodatkowe uwierzytelnianie administratora TOTP.

## 1. Poczta odzyskiwania przez Brevo

Usługa staging działa na planie Render Free. Dlatego do wysyłania wiadomości używamy HTTPS API dostawcy, a nie standardowych portów SMTP.

### Wymagania

- konto Brevo pozostające pod kontrolą szkoły lub osoby wyraźnie przez szkołę upoważnionej;
- zweryfikowany adres nadawcy w Brevo; docelowo adres w domenie kontrolowanej przez szkołę;
- klucz API Brevo o uprawnieniach wystarczających do wysyłania wiadomości transakcyjnych;
- kanoniczny publiczny adres strony HTTPS ustawiony jako `APP_BASE_URL`.

Nie wklejaj klucza API do czatu, issue ani repozytorium. Wprowadź go wyłącznie w Render → Environment jako sekret.

### Zmienne środowiskowe usługi staging

W Render Dashboard → usługa `glos-uczniow-staging` → Environment ustaw lub dodaj:

| Zmienna | Wartość |
|---|---|
| `RECOVERY_EMAIL_PROVIDER` | `brevo` |
| `BREVO_API_KEY` | klucz API Brevo — sekret |
| `MAIL_FROM_EMAIL` | dokładny, zweryfikowany adres nadawcy |
| `MAIL_FROM_NAME` | `Głos Uczniów SLO7` |
| `APP_BASE_URL` | kanoniczny adres strony w HTTPS, bez ścieżki |

Nie usuwaj istniejących zmiennych wymaganych przez aplikację, takich jak `DATABASE_URL` i `APP_SECRET`. Nie zmieniaj ich wartości podczas tej konfiguracji.

Po zapisaniu ustawień wykonaj deploy stagingu i sprawdź log startowy. Oczekiwany komunikat to:

```text
[recovery.mail] configured: yes
[recovery.queue] worker started
```

Endpoint `/api/health` powinien zwracać `recoveryEmailConfigured: true`. To potwierdza konfigurację, ale samo w sobie nie dowodzi, że odbiorca otrzymał wiadomość.

### Test dostarczenia i odzyskania PIN-u

1. Użyj wyłącznie dedykowanego konta testowego z adresem e-mail, do którego masz uprawniony dostęp.
2. Otwórz logowanie ucznia i wybierz „Zapomniałem hasła / PIN-u”.
3. Zgłoś reset na e-mail przypisany do tego konta.
4. Sprawdź, czy wiadomość dotarła, nadawca jest poprawny, a link prowadzi do kanonicznego adresu HTTPS.
5. Ustaw nowy PIN z linku.
6. Zaloguj się nowym PIN-em. Sprawdź, że stary PIN nie działa.
7. Otwórz ten sam link ponownie — musi być odrzucony. Link wygasa po 30 minutach i może zostać użyty tylko raz.
8. Wykonaj analogiczny test resetu PIN-u administratora, a następnie potwierdź, że logowanie administratora nadal wymaga kodu TOTP.

Nie testuj dostarczania na prawdziwych kontach uczniów bez zgody szkoły.

### Zasady działania

- Token resetujący jest losowy; w bazie przechowywany jest jego hash.
- Kolejka przechowuje token zaszyfrowany AES-256-GCM kluczem zależnym od `APP_SECRET`.
- Wiadomości są wysyłane przez Brevo HTTPS API, a nie SMTP.
- Po wysłaniu szyfrogram tokenu jest usuwany.
- Reset PIN-u unieważnia poprzednie sesje.
- W odpowiedziach API nie ujawniamy, czy dane konto istnieje.
- Jedno konto może otrzymać maksymalnie 5 wiadomości resetujących na godzinę, z odstępem co najmniej 60 sekund. Pozostałe ograniczenia IP są opisane w kodzie i monitorowane testami.

## 2. Uwierzytelnianie dwuskładnikowe administratora (TOTP)

Administrator loguje się w dwóch etapach:
1. e-mail i PIN;
2. aktualny sześciocyfrowy kod z aplikacji uwierzytelniającej lub jednorazowy kod awaryjny.

### Pierwsze logowanie po wdrożeniu MFA

1. Otwórz stronę i wybierz rolę Administrator.
2. Wpisz dotychczasowy e-mail administratora oraz PIN.
3. Aplikacja pokaże jednorazowy sekret TOTP. Dodaj go ręcznie do aplikacji uwierzytelniającej, np. Google Authenticator, Microsoft Authenticator lub 1Password.
4. Wpisz aktualny sześciocyfrowy kod wygenerowany przez aplikację.
5. Po poprawnej weryfikacji MFA zostanie aktywowane i zostanie utworzonych 10 jednorazowych kodów awaryjnych.
6. Zapisz kody awaryjne w miejscu zatwierdzonym przez szkołę. Każdy kod działa tylko jeden raz. Ekran z kodami pojawia się tylko przy ich wydaniu.

Sekret TOTP jest przechowywany w bazie w postaci szyfrowanej AES-256-GCM. Weryfikacja toleruje ograniczone odchylenie zegara, ale blokuje ponowne użycie tego samego kroku czasowego.

### Kolejne logowania

Po poprawnym e-mailu i PIN-ie wpisz kod TOTP z aplikacji. Administrator nie może użyć opcji „Pamiętaj mnie”; sesje administratora wygasają maksymalnie po 12 godzinach.

### Kody awaryjne

- Każdy kod jest jednorazowy.
- W bazie przechowywany jest HMAC kodu, a nie sam kod.
- Z poziomu panelu administratora można wygenerować nowy zestaw, potwierdzając operację aktualnym kodem TOTP.
- Wygenerowanie nowego zestawu unieważnia cały poprzedni zestaw.
- Utrata urządzenia uwierzytelniającego i wszystkich kodów awaryjnych wymaga kontrolowanej pomocy uprawnionego opiekuna technicznego. Nie ma publicznego ani uczniowskiego mechanizmu obejścia MFA.

### Testy bezpieczeństwa

Testy automatyczne sprawdzają:
- wektor TOTP RFC 6238 i poprawność Base32;
- szyfrowanie oraz wykrywanie modyfikacji sekretu;
- losowość i hashowanie kodów awaryjnych;
- wymuszenie MFA dla sesji administratora;
- brak możliwości ponownego użycia kodu awaryjnego;
- maksymalny czas sesji administratora 12 godzin nawet przy przesłaniu `rememberMe: true`;
- dostępność endpointów MFA wyłącznie dla administratora i z limitami żądań.

## 3. Co należy potwierdzić po stronie hostingu

Kod i testy nie zastępują konfiguracji sekretów ani rzeczywistego testu dostarczenia. Przed uznaniem tego etapu za w pełni działający na stagingu trzeba potwierdzić:

- klucz Brevo i nadawca zostały skonfigurowane przez upoważnioną osobę w Render Environment;
- Render zgłasza `recoveryEmailConfigured: true`;
- prawdziwa wiadomość testowa dotarła;
- link PIN reset działa i jest jednorazowy;
- administrator przeszedł konfigurację TOTP i poprawnie zalogował się ponownie po wylogowaniu;
- kody awaryjne działają jednorazowo i nie działają ponownie.

Nie udostępniaj klucza API, sekretu TOTP, PIN-u ani kodów awaryjnych w GitHub lub czacie.
