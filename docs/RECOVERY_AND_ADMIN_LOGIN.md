# Logowanie administratora i odzyskiwanie dostępu

**Zakres:** bieżący staging `glos-uczniow-staging`, branch `feat/postgres-backend-migration`. Jednoetapowe logowanie administratora e-mail + hasło jest już obecne w deployu `dep-dc5kdpd6e07s73b3tq6g` (commit bazowy `95ca005fad3fa5388647c0b43f4bc602948dfef3`); nie jest to już wyłącznie zmiana oczekująca na PR #10. Aktualizacja limiterów współdzielonej sieci opisana poniżej jest zmianą kodową na gałęzi i wymaga osobnego wdrożenia stagingu.

## 1. Logowanie administratora — e-mail i hasło

Administrator loguje się w jednym kroku:
1. Wybiera rolę **Administrator**.
2. Wpisuje adres e-mail przypisany do konta.
3. Wpisuje hasło do konta.
4. Po poprawnym uwierzytelnieniu trafia bezpośrednio do panelu.

Nie ma obowiązkowego ekranu aplikacji uwierzytelniającej, kodu TOTP ani kodów awaryjnych. Uczniowie zachowują własny przepływ: kod ucznia lub przypisany e-mail oraz numeryczny PIN.

### Zabezpieczenia

- Hasło administratora powinno być unikalne, długie i mieć co najmniej 12 znaków.
- Po 5 nieudanych próbach konto zostaje zablokowane na 15 minut; licznik jest przechowywany w bazie.
- Hasło jest porównywane z hashem bcrypt; jawne hasło nie jest przechowywane w bazie.
- Nowe hasło przy bootstrapie i resecie ma 12–128 znaków. Endpoint logowania zachowuje zgodność ze starszymi kontami i akceptuje minimum 6 znaków, dlatego istniejące krótkie hasło należy zmienić na silniejsze.
- Sesja administratora wygasa maksymalnie po 12 godzinach; nie ma opcji długiej sesji „Pamiętaj mnie”.
- Po pierwszym poprawnym logowaniu nową ścieżką usuwane są stare rekordy TOTP, wyzwania oraz kody awaryjne dla danego administratora.
- **Nie ma MFA.** E-mail + hasło to jeden składnik uwierzytelniania; szkoła musi świadomie zaakceptować to ryzyko przed użyciem prawdziwych danych.

**Uwaga:** logowanie e-mail + hasło nie jest MFA. To prostszy model, ale ma słabszą ochronę niż dwa niezależne składniki. Należy używać unikalnego hasła i nie udostępniać go uczniom.

## 2. Konfiguracja początkowa administratora

Dla nowych instalacji zalecane są zmienne Render:

| Zmienna | Znaczenie |
|---|---|
| `BOOTSTRAP_ADMIN_EMAIL` | adres e-mail administratora |
| `BOOTSTRAP_ADMIN_PASSWORD` | unikalne hasło administratora, 12–128 znaków |
| `BOOTSTRAP_ADMIN_NAME` | nazwa wyświetlana |

Zmienne bootstrap tworzą konto tylko wtedy, gdy administrator jeszcze nie istnieje. Nie zmieniają istniejącego konta przy zwykłym restarcie.

Dla zgodności ze starszymi wdrożeniami nadal obsługiwane są `BOOTSTRAP_ADMIN_PIN` (6–12 cyfr) oraz `BOOTSTRAP_ADMIN_PIN_HASH`. Te zmienne nie są zalecanym sposobem tworzenia nowego konta. Wewnętrzna kolumna bazy `pin_hash` nadal przechowuje hash poświadczenia; jej nazwa jest historyczna i nie oznacza, że hasło administratora musi być PIN-em.

Kontrolowana, jednorazowa rotacja istniejącego konta wymaga zarówno `ADMIN_CREDENTIALS_RESET_ID` (nowa, unikalna wartość), jak i właściwego `BOOTSTRAP_ADMIN_PASSWORD` oraz `BOOTSTRAP_ADMIN_EMAIL`. Po rotacji sesje są unieważniane. Nie zmieniaj tych zmiennych bez planu i potwierdzenia konta docelowego.

## 3. Odzyskiwanie dostępu

Administrator może poprosić o link do ustawienia nowego hasła. Hasło ustawiane z linku musi mieć 12–128 znaków. Uczeń może ustawić nowy PIN składający się z 6–12 cyfr. W obu przypadkach link jest jednorazowy, wygasa po 30 minutach, a po zmianie poświadczenia wszystkie dotychczasowe sesje są unieważniane.

Poczta odzyskiwania może korzystać z Brevo HTTPS API:
- `RECOVERY_EMAIL_PROVIDER=brevo`
- `BREVO_API_KEY` — sekret w Render Environment
- `MAIL_FROM_EMAIL` — zweryfikowany adres nadawcy
- `MAIL_FROM_NAME=Głos Uczniów SLO7`
- `APP_BASE_URL` — kanoniczny adres HTTPS

Nie wklejaj klucza API ani hasła do czatu, issue ani repozytorium. Sam stan `recoveryEmailConfigured: true` nie gwarantuje dostarczenia wiadomości; potrzebny jest rzeczywisty test skrzynki kontrolnej.

## 4. Limity prób z jednej sieci szkolnej

Na gałęzi `feat/postgres-backend-migration` limiter logowania i aktywacji ucznia jest ustawiony na maksymalnie 150 nieudanych żądań w ciągu 15 minut z jednego IP. Poprawne logowania i aktywacje nie obciążają tego limitu (`skipSuccessfulRequests`). Dodatkowo każde konto jest blokowane po 5 błędnych próbach na 15 minut; licznik jest przechowywany w PostgreSQL. Odpowiedź dla konta nieistniejącego, nieaktywowanego, zablokowanego i z błędnym PIN-em jest ujednolicona, aby nie ujawniać, czy identyfikator istnieje.

Limit IP korzysta obecnie z pamięci procesu Express. Resetuje się po restarcie i nie współdzieli stanu pomiędzy wieloma instancjami. Przed skalowaniem lub uruchomieniem wielu instancji potrzebny będzie współdzielony magazyn limitów (np. Redis/Valkey). Obecnie usługa ma jedną instancję.

W gałęzi dodano test integracyjny, w którym 110 kont testowych wykonuje logowania, a 110 innych kont przechodzi aktywację z jednego adresu IP — w 11 kontrolowanych falach po 10 żądań. Dzięki temu test obejmuje całą szkolną kohortę i współdzielony adres sieciowy, nie zakładając 110 równoczesnych transakcji przy puli PostgreSQL ograniczonej do 5 połączeń. Test musi przejść w CI przed wdrożeniem tej zmiany na staging.

## 5. Status odzyskiwania e-mail na stagingu

W logach uruchomionej usługi najnowszy sprawdzony wpis z 28.11.2026 nadal zawiera `[recovery.mail] configured: no`. Transport Brevo jest w kodzie, ale staging nie ma aktywnej konfiguracji poczty. Upoważniona osoba musi ustawić `RECOVERY_EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` oraz prawidłowy `APP_BASE_URL` w Render Environment. Nie przekazuj klucza API w czacie ani repozytorium. Po konfiguracji wymagany jest rzeczywisty test dostarczenia wiadomości i jednorazowego resetu na kontach testowych.

## 6. Granica wdrożenia

Staging jest usługą testową na gałęzi `feat/postgres-backend-migration`, z wyłączonym auto-deploy. Ostatni potwierdzony deploy bazowy to `dep-dc5kdpd6e07s73b3tq6g` (commit `95ca005fad3fa5388647c0b43f4bc602948dfef3`). Zmiana kodu w GitHub nie zmienia automatycznie działającego stagingu. Każdy nowy deploy wymaga osobnego sprawdzenia statusu `live`, odpowiedzi `/api/health` i smoke testu w przeglądarce.
