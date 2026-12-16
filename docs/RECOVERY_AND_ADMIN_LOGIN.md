# Logowanie administratora i ręczne odzyskiwanie PIN-u ucznia

**Aktualizacja kodu:** 9 grudnia 2026 r.  
**Gałąź implementacyjna:** `feat/manual-pin-recovery`  
**Baza zgodności:** `feat/postgres-backend-migration`  
**Staging:** `glos-uczniow-staging` — kod tej gałęzi nie został jeszcze wdrożony na staging.

## 1. Logowanie

Administrator nadal loguje się przypisanym adresem e-mail i hasłem. Uczniowie logują się kodem ucznia lub przypisanym e-mailem oraz numerycznym PIN-em (6–12 cyfr). Mechanizm logowania administratora nie jest zmieniany przez funkcję odzyskiwania PIN-u.

## 2. Ręczne odzyskiwanie PIN-u ucznia

1. Uczeń wybiera na ekranie logowania **„Nie pamiętam PIN-u”** i podaje imię, nazwisko oraz klasę.
2. Serwer pokazuje neutralny komunikat niezależnie od tego, czy udało się odnaleźć konto.
3. Dla jednoznacznego dopasowania zapisuje zgłoszenie i — gdy SMTP jest skonfigurowane — dodaje krótkie powiadomienie administratora do trwałej kolejki.
4. Administrator otwiera zakładkę **„Odzyskiwanie PIN-ów”**, sprawdza imię, nazwisko, klasę i adres zapisany na koncie ucznia, a następnie zatwierdza lub odrzuca zgłoszenie.
5. Po zatwierdzeniu aplikacja generuje 12-cyfrowy PIN. Nie ma pola do wpisania innego adresu e-mail.
6. Tymczasowy PIN jest wysyłany na adres e-mail pobrany z rekordu ucznia.
7. Dopiero po potwierdzeniu przyjęcia wiadomości przez SMTP serwer zapisuje hash PIN-u, znacznik czasu wysyłki oraz termin wygaśnięcia.
8. Uczeń loguje się tymczasowym PIN-em, otrzymuje ograniczoną sesję i musi ustawić własny PIN przed otwarciem panelu.

Nie ma już automatycznego odzyskiwania PIN-u ucznia przez 30-minutowy link. Stara trasa linkowa została ograniczona do odzyskiwania hasła administratora. Nowy przepływ ucznia używa odrębnej tabeli zgłoszeń i kolejki SMTP.

## 3. Ważność tymczasowego PIN-u

- Okres wynosi dokładnie **72 godziny**.
- Czas wyliczany jest jako `sent_at_ms + 72 * 60 * 60 * 1000`, gdzie `sent_at_ms` zapisuje moment otrzymania pozytywnego wyniku SMTP.
- Termin jest zapisany w bazie jako milisekundy od epoki UTC i sprawdzany podczas logowania oraz zmiany PIN-u.
- Logowanie nie przedłuża terminu.
- Ponowne zatwierdzenie resetu unieważnia poprzedni tymczasowy PIN i poprzednie sesje.
- Administrator może unieważnić aktywny tymczasowy PIN.
- Pierwsze poprawne logowanie atomowo zapisuje `login_used_at_ms` i blokuje kolejne logowania tymczasowym PIN-em, także równoczesne. Pole jest dodawane migracją addytywną i nie zmienia istniejących ograniczeń statusów.
- Jedyna utworzona w ten sposób ograniczona sesja może ustawić własny PIN. Po zmianie poświadczenie przechodzi w stan `used`, a tymczasowy PIN przestaje działać.

## 4. Przechowywanie i sesje

- PIN jest generowany kryptograficznie i haszowany przez bcrypt (koszt 12).
- W kolejce wysyłkowej PIN jest czasowo przechowywany wyłącznie w postaci zaszyfrowanej AES-256-GCM; hash jest przechowywany oddzielnie. Po zaakceptowaniu wysyłki szyfrogram i hash z kolejki są czyszczone.
- Jawny PIN nie trafia do dziennika audytowego ani logów aplikacji.
- Sesje istniejące przed zatwierdzeniem resetu są unieważniane.
- Sesja po logowaniu tymczasowym ma flagę `must_change_pin`. Middleware dopuszcza wyłącznie sprawdzenie statusu odzyskiwania, ustawienie nowego PIN-u i wylogowanie.
- Po zmianie PIN-u sesja bieżąca zostaje odblokowana, a pozostałe sesje konta są unieważniane.

## 5. Gmail SMTP — konfiguracja Render

Wymagane zmienne usługi `glos-uczniow-staging`:

| Zmienna | Wartość |
|---|---|
| `RECOVERY_EMAIL_PROVIDER` | `smtp` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | dedykowany adres Gmail |
| `SMTP_PASS` | hasło aplikacji Google |
| `MAIL_FROM` | `Głos Uczniów SLO7 <ten-sam-adres@gmail.com>` |
| `RECOVERY_ADMIN_EMAIL` | opcjonalny adres powiadomień administratora |
| `APP_BASE_URL` | kanoniczny adres HTTPS aplikacji |

Jeżeli `RECOVERY_ADMIN_EMAIL` jest puste, system używa e-maila jedynego aktywnego administratora, o ile adres jest jednoznaczny i prawidłowy.

### Utworzenie hasła aplikacji Google

1. Zaloguj się na dedykowane konto Gmail przeznaczone wyłącznie do powiadomień aplikacji.
2. Włącz weryfikację dwuetapową konta Google.
3. W ustawieniach konta Google otwórz sekcję haseł aplikacji (jeżeli Google udostępnia ją dla tego konta).
4. Utwórz hasło aplikacji przeznaczone dla Głosu Uczniów.
5. Wklej je do pola `SMTP_PASS` jako sekret Render. Nie umieszczaj go w GitHubie, plikach repozytorium ani czacie.
6. Ustaw `SMTP_USER` i adres nadawcy `MAIL_FROM` zgodnie z dedykowanym kontem.

Nie należy wklejać hasła Google ani hasła aplikacji w rozmowie. Jeśli Google nie udostępnia haseł aplikacji, nie próbuj omijać zabezpieczeń konta — trzeba użyć innej metody SMTP zatwierdzonej przez właściciela konta.

## 6. Statusy kolejki i błędy SMTP

Zgłoszenie jest zapisywane niezależnie od dostępności poczty. Gdy SMTP nie jest skonfigurowane, administrator nadal widzi zgłoszenie w panelu. Status zgłoszenia i status e-maila są rozdzielone.

Kolejka ponawia przejściowe błędy z rosnącym odstępem, maksymalnie sześć prób. PIN staje się aktywny dopiero po przyjęciu wiadomości przez serwer SMTP. Po trwałym błędzie zgłoszenie otrzymuje status błędu i wymaga ponownego działania administratora/zgłoszenia.

Wiadomość do administratora nie zawiera PIN-u. Wiadomość ucznia zawiera tymczasowy PIN, informację o ważności 72 godzin, konieczności zmiany oraz adres aplikacji.

## 7. Aktualny stan wdrożenia

Kod i testy automatyczne są w trakcie przygotowywania na osobnej gałęzi. Na tym etapie:

- nie wykonano deployu stagingowego;
- nie zmieniono produkcyjnej bazy;
- nie zmieniono sekretów Render;
- staging ma już `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` i `SMTP_USER`, ale nie ma `SMTP_PASS`;
- nie wykonano rzeczywistego testu SMTP ani pełnego testu end-to-end na stagingu.

Funkcję można uznać za gotową dopiero po przeglądzie PR, zaliczeniu CI, kontrolowanym deployu na staging, ustawieniu hasła aplikacji jako sekretu Render i rzeczywistym teście wiadomości na kontrolowanych kontach.
