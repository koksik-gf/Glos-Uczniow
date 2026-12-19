# Odbiór stagingu — Głos Uczniów SLO7

**Data przygotowania:** 27.11.2026  
**Środowisko:** `https://glos-uczniow-staging.onrender.com`  
**Gałąź:** `feat/postgres-backend-migration`  
**Cel:** kontrolowany odbiór logowania administratora e-mail + hasło, recovery e-mail i podstawowych modułów przed decyzją o produkcyjnym wdrożeniu.

> Testy należy wykonywać wyłącznie na stagingu i na kontrolowanych kontach testowych. Nie używać prawdziwych danych uczniów ani skrzynek uczniów bez formalnej zgody szkoły. Nie przekazywać haseł, PIN-ów ani kluczy API przez czat lub GitHub.

## 1. Stan początkowy — zweryfikowany technicznie

- [x] Staging ma usługę Render `glos-uczniow-staging`, region Frankfurt, jedną instancję, plan obliczeniowy Free i wyłączony auto-deploy.
- [x] Deploy `dep-dc47jih7lnhs73fkkn90` osiągnął status `live` 26.11.2026; proces wykonał `db.init()` i zaczął nasłuchiwać na porcie 10000.
- [x] PostgreSQL Render `glos-uczniow` (PostgreSQL 16) zgłasza status `available`.
- [x] Historyczne workflowy CI dla pierwszej wersji MFA/Brevo zakończyły się sukcesem; nie oznacza to, że TOTP nadal jest wymagane w bieżącej gałęzi.
- [ ] Bezpośrednia odpowiedź aktualnego `/api/health` nie została jeszcze potwierdzona z przeglądarki.
- [ ] Bezpośrednie logowanie administratora e-mail + hasło należy potwierdzić na stagingu po wdrożeniu aktualnej gałęzi; rzeczywista dostawa e-maila nadal wymaga testu.

## 2. Warunki wstępne

- [ ] Upoważniona osoba ze szkoły zakłada / udostępnia kontrolowane konto Brevo i weryfikuje adres nadawcy.
- [ ] Upoważniona osoba wpisuje w Render → `glos-uczniow-staging` → Environment: `RECOVERY_EMAIL_PROVIDER=brevo`, `BREVO_API_KEY` (jako sekret), `MAIL_FROM_EMAIL` (zweryfikowany nadawca), `MAIL_FROM_NAME=Głos Uczniów SLO7` oraz prawidłowy `APP_BASE_URL`.
- [ ] Przy zmianie Environment nie usuwa się istniejących zmiennych, w szczególności `DATABASE_URL` i `APP_SECRET`; nie podmienia się ich wartości.
- [ ] Ustalono kontrolowaną skrzynkę testową oraz dedykowane konto testowego ucznia. Testy nie korzystają z kont prawdziwych uczniów.
- [ ] Po zapisaniu Environment upoważniona osoba uruchamia standardowy deploy stagingu i zapisuje identyfikator deployu.

## 3. Health check i poczta

- [ ] Otworzyć `https://glos-uczniow-staging.onrender.com/api/health` po zakończeniu deployu.
- [ ] Oczekiwać HTTP 200 oraz JSON z `ok: true`, `database: "ok"` i `recoveryEmailConfigured: true`.
- [ ] W logach startowych potwierdzić `[recovery.mail] configured: yes` oraz `[recovery.queue] worker started`.
- [ ] Z kontrolowanego konta administratora wysłać prośbę o reset hasła; z konta ucznia — prośbę o reset PIN-u.
- [ ] Sprawdzić dostarczenie obu rodzajów wiadomości, poprawnego nadawcy, adres stagingu i działający HTTPS link.
- [ ] Ustawić nowe hasło administratora (co najmniej 12 znaków) i nowy PIN ucznia (6–12 cyfr); sprawdzić, że stare dane nie działają.
- [ ] Otworzyć każdy z użytych linków ponownie i potwierdzić, że zostaje odrzucony jako jednorazowy.
- [ ] Sprawdzić, że błędna konfiguracja / błąd dostawcy nie ujawnia klucza API, tokenu resetu ani danych konta w logach.

## 4. Logowanie administratora — e-mail + hasło

Poniższe testy dotyczą aktualnie wdrożonej wersji gałęzi `feat/postgres-backend-migration` (deploy `dep-dc62pgd6e07s73ckgm40`, commit `fd4cc7b`). Wykonaj je wyłącznie na kontrolowanym koncie administratora.

- [ ] Administrator otwiera staging, wybiera rolę Administrator i loguje się przypisanym adresem e-mail oraz hasłem (zalecane co najmniej 12 znaków).
- [ ] Po poprawnym e-mailu i haśle panel otwiera się bez ekranu konfiguracji TOTP, kodu z aplikacji uwierzytelniającej ani kodów awaryjnych.
- [ ] Po 5 nieudanych próbach hasła konto jest blokowane na 15 minut.
- [ ] Opcja `rememberMe: true` nie nadaje administratorowi trwałej sesji; odpowiedź nie zawiera `Max-Age`.
- [ ] Sesja administratora wygasa maksymalnie po 12 godzinach.
- [ ] Stare endpointy logowania MFA i zarządzania kodami awaryjnymi nie są dostępne.
- [ ] Po pierwszym poprawnym logowaniu po wdrożeniu nowej wersji stare rekordy TOTP, oczekujące wyzwania i kody awaryjne administratora są usunięte.

## 5. Smoke testy modułów ucznia i administratora

Używać tylko testowego konta i przykładowych, nieosobowych treści.

- [ ] Uczeń aktywuje konto jednorazowym kodem wydanym dla testowego konta, ustawia PIN i e-mail testowy.
- [ ] Uczeń loguje się zarówno indywidualnym kodem, jak i przypisanym e-mailem + PIN-em.
- [ ] „Pamiętaj mnie” działa wyłącznie dla ucznia; nie jest dostępne dla administratora.
- [ ] Uczeń widzi aktywne ankiety, oddaje głos, a ponowne oddanie głosu jest odrzucane.
- [ ] Dla ankiety „ograniczone powiązanie” UI jasno wyjaśnia ograniczenia; odpowiedź nie tworzy indywidualnych punktów ani wpisu audytowego.
- [ ] Uczeń widzi wydarzenia i może zapisać się tylko raz; po osiągnięciu limitu miejsc kolejny zapis jest odrzucany.
- [ ] Opinię o wydarzeniu może wysłać wyłącznie zapisany uczestnik.
- [ ] Pomysły, formularze opinii i Tablica wpływu zapisują się i odświeżają poprawnie.
- [ ] Administrator może tworzyć, edytować i archiwizować testowe ankiety, wydarzenia i pomysły; archiwizacja jest odwracalna.
- [ ] Role są rozdzielone: uczeń nie może otworzyć endpointów / panelu administratora ani wykonywać działań administracyjnych.
- [ ] Wylogowanie usuwa aktywną sesję; ponowne wejście wymaga logowania.

## 6. Wynik, dowody i decyzja

| Pozycja | Wynik / data / identyfikator |
|---|---|
| Deploy po konfiguracji Brevo | ______________________________ |
| Health check HTTP 200 | ______________________________ |
| Dostarczenie wiadomości testowej | ______________________________ |
| Reset hasła admin / PIN ucznia i unieważnienie linków | ______________________________ |
| Logowanie e-mail + hasło bez drugiego kroku | ______________________________ |
| Blokada prób i limit sesji administratora | ______________________________ |
| Usunięcie starych rekordów MFA | ______________________________ |
| Smoke test modułów ucznia/admina | ______________________________ |
| Osoba wykonująca test / rola | ______________________________ |

**Decyzja odbiorowa stagingu:**

- [ ] ZALICZONY — wszystkie wymagane testy wykonane, brak otwartych błędów blokujących.
- [ ] WARUNKOWO ZALICZONY — lista znanych problemów i właścicieli została zaakceptowana.
- [ ] NIEZALICZONY — testy przerwane lub znaleziono błędy blokujące.

**Ten dokument nie zatwierdza uruchomienia produkcyjnego.** Osobno wymagane są akceptacje szkoły/IOD dotyczące celów i zakresu danych, informacji dla uczniów/rodziców, retencji danych aplikacji, ograniczonego powiązania, ról i incydentów; wybór produkcyjnego planu hostingu; świeży backup PostgreSQL, test odtworzenia i potwierdzenie okna PITR; oraz zamknięcie CSP z trybu Report-Only albo udokumentowana decyzja akceptująca ryzyko.

## 7. Uwagi operacyjne

- Render Free usypia web service po 15 minutach bez przychodzącego ruchu i nie jest przeznaczony do aplikacji produkcyjnych. Po teście nie interpretować opóźnionego pierwszego wejścia jako błędu funkcji aplikacji bez sprawdzenia logów i stanu deployu.
- Nie wykonywać testów na bazie produkcyjnej ani nie otwierać publicznej allowlisty PostgreSQL (`0.0.0.0/0`).
- Nie wykonywać restartów, zmian sekretów, migracji ani czyszczenia danych w ramach samego smoke testu.

## 8. Aktualizacja zakresu — 28.11.2026

Od 28.11.2026 bieżący przepływ administratora to e-mail + hasło (bez TOTP/MFA), a ucznia — kod lub przypisany e-mail oraz PIN. Ta ścieżka jest już wdrożona na stagingu wskazanym w sekcji 9; nie należy stosować archiwalnych instrukcji TOTP. Logowanie e-mail + hasło jest jednym składnikiem, dlatego szkoła powinna świadomie zaakceptować to ryzyko.


## 9. Aktualizacja stanu po deployu — 29.11.2026

- [x] Aktualny HEAD gałęzi `feat/postgres-backend-migration`: `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e`.
- [x] Wdrożenie stagingu `dep-dc62pgd6e07s73ckgm40` zakończone statusem `live`; Render potwierdził sukces builda i deployu.
- [x] Logi potwierdzają start serwera na porcie 10000 po inicjalizacji bazy.
- [x] GitHub Actions: PostgreSQL integration `46267240386` — `npm test` 20/20, `npm audit` 0 podatności, build Docker sukces; admin bootstrap `46267240395` — 1/1 test zaliczony.
- [ ] Bezpośredni GET `/api/health` i odczyt JSON HTTP 200 nie zostały potwierdzone z narzędzi audytowych; wymagają sprawdzenia w przeglądarce.
- [ ] Log startowy nadal pokazuje `[recovery.mail] configured: no`; wymagana jest konfiguracja Brevo przez upoważnioną osobę oraz rzeczywisty test dostarczenia i użycia linku.
- [ ] Ręczne logowanie konta administratora i test całego przepływu ucznia nie zostały jeszcze wykonane w tej rundzie odbiorowej.
- [ ] Smoke test ankiet, wydarzeń, zapisów, pomysłów, opinii, punktów, ról i wylogowania wymaga wykonania na kontrolowanych kontach testowych.
- [ ] Instalacja PWA na fizycznym iPhonie i Androidzie oraz testy szerokości ekranu wymagają ręcznego odbioru.
- [ ] Nie wykonano świeżego eksportu Render i odtworzenia z aktualnej bazy; test z 22.11.2026 pozostaje historycznym dowodem.
- [ ] Test kohortowy obejmuje 110 logowań i 110 aktywacji w 11 falach po 10; nie potwierdza 110 jednoczesnych transakcji ani p95 dla pełnego obciążenia.
- [ ] CSP pozostaje w trybie `Report-Only`; projekt retencji i ograniczonego powiązania nadal wymagają zatwierdzenia szkoły/IOD.

**Decyzja na podstawie obecnych dowodów: NIEZALICZONY odbiór produkcyjny.** Staging jest wdrożony i testy CI są zielone, ale powyższe punkty pozostają warunkami przed użyciem prawdziwych danych uczniów.
