# Logowanie administratora i odzyskiwanie dostępu

**Zakres:** gałąź `feat/pwa-installability`, 28.11.2026. Dokument opisuje kod w PR #10; zmiana zacznie działać na środowisku dopiero po zatwierdzeniu i wdrożeniu.

## 1. Logowanie administratora — e-mail i hasło

Administrator loguje się w jednym kroku:
1. Wybiera rolę **Administrator**.
2. Wpisuje adres e-mail przypisany do konta.
3. Wpisuje hasło do konta.
4. Po poprawnym uwierzytelnieniu trafia bezpośrednio do panelu.

Nie ma obowiązkowego ekranu aplikacji uwierzytelniającej, kodu TOTP ani kodów awaryjnych. Uczniowie zachowują własny przepływ: kod ucznia lub przypisany e-mail oraz numeryczny PIN.

### Zabezpieczenia

- Hasło administratora powinno być unikalne, długie i mieć co najmniej 12 znaków.
- Po 5 nieudanych próbach konto zostaje zablokowane na 15 minut.
- Hasło jest porównywane z hashem bcrypt; jawne hasło nie jest przechowywane w bazie.
- Sesja administratora wygasa maksymalnie po 12 godzinach; nie ma opcji długiej sesji „Pamiętaj mnie”.
- Stare rekordy TOTP, wyzwania oraz kody awaryjne danego administratora są usuwane po pierwszym poprawnym logowaniu nową ścieżką.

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

## 4. Granica wdrożenia

Zmiany są w gałęzi `feat/pwa-installability` i PR #10. Dopóki PR nie zostanie zatwierdzony i wdrożony, działające środowisko może nadal wyświetlać poprzedni ekran MFA. Sama aktualizacja kodu w GitHub nie zmienia jeszcze aplikacji widocznej uczniom.
