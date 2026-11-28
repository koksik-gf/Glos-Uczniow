# Odzyskiwanie PIN-u i logowanie administratora

**Zakres:** gałąź `feat/pwa-installability`, 28.11.2026. Dokument opisuje bieżący kierunek aplikacji; rzeczywiste środowisko staging pozostaje na dotychczasowym wdrożeniu do czasu zatwierdzenia i wdrożenia PR.

## 1. Poczta odzyskiwania PIN-u przez Brevo

W środowisku Render Free poczta odzyskiwania korzysta z Brevo HTTPS API, a nie ze standardowych portów SMTP.

### Wymagania

- konto Brevo kontrolowane przez szkołę lub osobę przez nią upoważnioną;
- zweryfikowany adres nadawcy;
- klucz API Brevo z prawem wysyłania wiadomości transakcyjnych;
- kanoniczny publiczny adres strony HTTPS ustawiony jako `APP_BASE_URL`.

Nie wklejaj klucza API do czatu, issue ani repozytorium. Wprowadź go wyłącznie w Render → Environment jako sekret.

### Zmienne środowiskowe

W Render Dashboard → usługa staging → Environment ustaw lub potwierdź:

| Zmienna | Wartość |
|---|---|
| `RECOVERY_EMAIL_PROVIDER` | `brevo` |
| `BREVO_API_KEY` | klucz API Brevo — sekret |
| `MAIL_FROM_EMAIL` | dokładny, zweryfikowany adres nadawcy |
| `MAIL_FROM_NAME` | `Głos Uczniów SLO7` |
| `APP_BASE_URL` | kanoniczny adres HTTPS, bez ścieżki |

Nie usuwaj istniejących zmiennych wymaganych przez aplikację, zwłaszcza `DATABASE_URL` i `APP_SECRET`. Nie zmieniaj ich wartości w ramach konfiguracji poczty.

### Test odzyskiwania PIN-u

1. Użyj dedykowanego konta testowego i kontrolowanej skrzynki.
2. Zgłoś reset PIN-u z ekranu logowania.
3. Potwierdź dostarczenie wiadomości, poprawnego nadawcy i linku HTTPS do właściwego środowiska.
4. Ustaw nowy PIN, zaloguj się nim i sprawdź, że stary PIN nie działa.
5. Otwórz ten sam link ponownie i sprawdź, że jest odrzucony jako jednorazowy.

Link resetujący wygasa po 30 minutach. W bazie przechowywany jest hash tokenu, a kolejka przechowuje token zaszyfrowany. Reset unieważnia poprzednie sesje. Odpowiedzi API nie ujawniają, czy dane konto istnieje. Testuj wyłącznie na kontrolowanych kontach.

### Ograniczenia operacyjne

Samo `recoveryEmailConfigured: true` potwierdza konfigurację, ale nie gwarantuje dostarczenia wiadomości. Wymagany jest rzeczywisty test na skrzynce kontrolnej.

## 2. Bieżące logowanie administratora — e-mail i PIN

W aktualnej gałęzi rozwojowej logowanie administratora ma jeden etap:

1. Wybierz rolę **Administrator**.
2. Wpisz przypisany adres e-mail administratora.
3. Wpisz PIN (6–12 cyfr).
4. Po poprawnym uwierzytelnieniu aplikacja otwiera panel administratora.

Nie ma obowiązkowego ekranu konfiguracji aplikacji uwierzytelniającej, kodu TOTP ani kodów awaryjnych.

### Zabezpieczenia pozostawione przy logowaniu

- Po 5 nieudanych próbach PIN-u konto jest blokowane na 15 minut.
- E-mail administratora musi należeć do aktywnego konta administratora.
- Sesja administratora trwa maksymalnie 12 godzin.
- Opcja „Pamiętaj mnie” nie tworzy długiej sesji administratora.
- Endpointy logowania MFA administratora i zarządzania kodami awaryjnymi zostały usunięte z bieżącej ścieżki aplikacji.

**Uwaga dotycząca bezpieczeństwa:** e-mail i PIN to jeden składnik wiedzy, więc ochrona jest słabsza niż przy MFA. Wybierz nieoczywisty PIN, nie używaj prostych sekwencji ani PIN-u wykorzystywanego w innych usługach. Rezygnacja z MFA powinna być świadomą decyzją osoby odpowiedzialnej za bezpieczeństwo po stronie szkoły.

### Sprzątnięcie starej konfiguracji MFA

Po wdrożeniu tej wersji pierwsze poprawne logowanie administratora usuwa przypisane do jego konta stare rekordy sekretu TOTP, wyzwania logowania i kody awaryjne. Nie oznacza to natychmiastowej zmiany aktywnego środowiska: dopóki PR nie zostanie zatwierdzony i wdrożony, staging może nadal działać według wcześniejszej wersji.

Sekret TOTP ujawniony poza zaufanym kanałem należy uznać za skompromitowany. Nie używaj go ponownie ani nie zapisuj w repozytorium lub dokumentacji.

## 3. Granica wdrożenia

Zmiany opisane w sekcji logowania są zapisane w gałęzi `feat/pwa-installability` i PR #10. PR pozostaje Draft. Nie należy zakładać, że aktualny staging już korzysta z e-maila i PIN-u bez TOTP, dopóki zmiana nie zostanie zatwierdzona i wdrożona.
