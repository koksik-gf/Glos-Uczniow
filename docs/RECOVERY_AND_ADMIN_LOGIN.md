# Logowanie administratora i odzyskiwanie dostępu

**Zakres:** aktualny staging `glos-uczniow-staging`, branch `feat/postgres-backend-migration`. Najnowszy deploy `dep-dc63av8u01pc73b3forg` zakończył się statusem `live` 29.11.2026 o 14:24:09 UTC na commicie `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e`. Administrator loguje się e-mailem i hasłem; uczniowie kodem lub przypisanym e-mailem i PIN-em.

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

Na gałęzi `feat/postgres-backend-migration` limiter logowania i aktywacji ucznia jest ustawiony na maksymalnie 150 nieudanych żądań w ciągu 15 minut z jednego IP. Poprawne logowania i aktywacje nie obciążają tego limitu (`skipSuccessfulRequests`). Dodatkowo każde konto jest blokowane po 5 błędnych próbach na 15 minut; licznik jest przechowywany w PostgreSQL. Odpowiedź dla konta nieistniejącego, nieaktywowanego, zablokowanego i z błędnym PIN-em jest ujednolicona. Dodatkowo odrzucane konta używają porównania bcrypt z losowym hashem o tym samym koszcie, aby ograniczyć wyciek przez różnice czasu odpowiedzi.

Limit IP korzysta obecnie z pamięci procesu Express. Resetuje się po restarcie i nie współdzieli stanu pomiędzy wieloma instancjami. Przed skalowaniem lub uruchomieniem wielu instancji potrzebny będzie współdzielony magazyn limitów (np. Redis/Valkey). Obecnie usługa ma jedną instancję.

Na aktualnym kodzie stagingu (`fd4cc7b`, deploy `dep-dc63av8u01pc73b3forg`) workflow PostgreSQL na GitHub Actions zakończył się sukcesem: test kohortowy potwierdził 110 logowań i 110 aktywacji z jednego IP w 11 falach po 10 żądań. Nie jest to dowód obsługi 110 równoczesnych transakcji; ograniczenie puli PostgreSQL do 5 połączeń pozostaje istotne.

## 5. Status odzyskiwania e-mail na stagingu

W logach najnowszego deployu `dep-dc63av8u01pc73b3forg` z 29.11.2026 o 14:24:08 UTC występuje `[recovery.mail] configured: no`. Transport Brevo jest w kodzie, ale staging nie ma aktywnej konfiguracji poczty. Upoważniona osoba musi ustawić `RECOVERY_EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` oraz prawidłowy `APP_BASE_URL` w Render Environment. Nie przekazuj klucza API w czacie ani repozytorium. Po konfiguracji wymagany jest rzeczywisty test dostarczenia wiadomości i jednorazowego resetu na kontach testowych.

## 6. Granica wdrożenia

Staging działa na gałęzi `feat/postgres-backend-migration`, z wyłączonym auto-deploy. Najnowszy deploy to `dep-dc63av8u01pc73b3forg` (commit `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e`), status `live` od 29.11.2026, 14:24:09 UTC. Log potwierdza inicjalizację bazy i nasłuch serwera na porcie 10000; wpisy `[recovery.mail] configured: no` potwierdzają brak skonfigurowanej poczty. Nie udało się potwierdzić bezpośredniego odczytu JSON z `/api/health` narzędziem audytowym; wymagany jest ręczny smoke test w przeglądarce.
