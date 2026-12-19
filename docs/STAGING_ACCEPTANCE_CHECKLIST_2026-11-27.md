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

## 10. Aktualizacja stanu — 13.12.2026

Ta sekcja uzupełnia historyczne wpisy powyżej. Nie usuwa wcześniejszych dowodów ani nie oznacza testów ręcznych jako zaliczonych bez potwierdzenia.

### Potwierdzone po ostatniej rundzie prac

- [x] Właściciel projektu potwierdził, że domena `https://głos-uczniów.pl` działa.
- [x] Właściciel projektu potwierdził, że logowanie administratora działa po ustawieniu kanonicznego `APP_BASE_URL` na `https://xn--gos-uczniw-obb35g.pl` w usłudze Render.
- [x] Render potwierdził udany deploy konfiguracyjny `dep-dcfe36i9lscs738l1ovg` (status `live`, 13.12.2026, 18:19 UTC).
- [x] Usługa PostgreSQL 16 `glos-uczniow` ma status `available`.
- [x] Gałąź `feat/manual-pin-recovery`, commit `75a9d9de77102eb426e99d28003c5162d26a2791`, ma pozytywny workflow CI `48634233480` (testy PostgreSQL, audyt zależności i build obrazu Docker).

### Aktualny stan stagingu po zmianie APP_BASE_URL

- [x] Usługa `glos-uczniow-staging` działa na płatnym planie `0.5c-512mb`, w regionie Frankfurt; auto-deploy pozostaje wyłączony.
- [ ] **Gałąź wdrożona na stagingu wymaga ponownego ustawienia.** Po aktualizacji zmiennych Render usługa nadal wskazuje `feat/postgres-backend-migration`; deploy `dep-dcfe36i9lscs738l1ovg` uruchomił commit `4ff08e141eaae57d085fe77a049039bd9af879ee`. Nowsza implementacja ręcznego odzyskiwania PIN-u z gałęzi `feat/manual-pin-recovery` nie jest obecnie aktywną wersją stagingu.
- [ ] Przed kolejnym deployem należy uzgodnić gałąź usługi Render z docelową gałęzią wdrożeniową oraz dopasować do niej `render.yaml`. Nie wykonywać synchronizacji Blueprint bez sprawdzenia planu zmian.
- [ ] Log startowy i status `live` nie zastępują osobnego, bezpośredniego sprawdzenia `/api/health` i ręcznego smoke testu na aktualnie wdrożonym commicie.
- [ ] Logi Render pokazują, że domena główna była zgłaszana jako adres tej usługi stagingowej. Przed produkcyjnym udostępnieniem trzeba jednoznacznie ustalić i udokumentować, czy domena publiczna ma wskazywać na staging, czy na osobną usługę produkcyjną. Nie traktować działającej domeny jako dowodu istnienia odrębnego środowiska produkcyjnego.

### Poczta — blocker przekazany do programisty

- [ ] Rzeczywista wysyłka Gmail SMTP nie jest potwierdzona. W logach Render z 13.12.2026 pojawił się błąd SMTP `535-5.7.8 Username and Password not accepted`; zadania kolejki kończyły się ponawianiem prób.
- [ ] Nazwy zmiennych SMTP są obecne w środowisku Render, ale sama obecność kluczy nie potwierdza prawidłowych wartości ani dostarczenia wiadomości. Wartości sekretów nie są kopiowane do tego dokumentu.
- [ ] Programista ma potwierdzić prawidłowe uwierzytelnienie SMTP oraz pełny test wiadomości na kontrolowanej skrzynce. Nie wykonywać testów na prawdziwych kontach uczniów.
- [ ] PR #18 nadal wymaga przeglądu i scalenia; implementacja 72-godzinnego tymczasowego PIN-u jest w gałęzi `feat/manual-pin-recovery`, nie należy jej mylić ze starszym przepływem linku resetującego.

### Pozostałe warunki przed produkcją

- [ ] Zakończyć przegląd i uzgodnić scalenie PR #7 oraz PR #18; oba były oznaczone jako Draft w chwili aktualizacji.
- [ ] Wykonać świeży backup aktualnej bazy i odtworzenie do oddzielnej, pustej bazy PostgreSQL 16; historyczny test z 22.11 nie zastępuje testu przed cutover.
- [ ] Przeprowadzić pełny smoke test ucznia i administratora na kontrolowanych kontach po wdrożeniu docelowego commita.
- [ ] Uzyskać wymagane zatwierdzenia szkoły/IOD dotyczące zakresu danych, informacji dla uczniów i rodziców, retencji, ról oraz obsługi incydentów.
- [ ] Podjąć świadomą decyzję dotyczącą CSP: zakończyć przejście z `Report-Only` lub udokumentować zaakceptowane ryzyko.
- [ ] Udokumentować docelowy plan produkcyjny, domenę produkcyjną, procedurę rollbacku i termin uruchomienia.

**Decyzja na 13.12.2026: odbiór produkcyjny nadal NIEZALICZONY.** Potwierdzono działanie domeny i logowania administratora na aktualnie wskazanej usłudze, ale nie potwierdzono końcowego wdrożenia gałęzi z ręcznym odzyskiwaniem PIN-u, rzeczywistej wysyłki SMTP ani pełnego odbioru produkcyjnego.

## 11. Aktualizacja inspekcji Render — 18.12.2026

Kontrola odczytowa usługi docelowej została wykonana w workspace `My Workspace` (`kozapro10@gmail.com`).

- [x] Usługa `glos-uczniow-staging` (`srv-dbrj47t6e07s73bsl96g`) istnieje i wskazuje gałąź `feat/manual-pin-recovery`.
- [x] Auto-deploy wyłączony; plan `0.5c-512mb`, Frankfurt; health check `/api/health`.
- [x] Ostatni deploy `dep-dches4e1egvs739t7g2g` ma status `live`, ale działa na starszym commicie `2653445249256b034211b64435e4430a3d7985c2` z 16.12.2026.
- [x] Logi z 18.12 pokazują, że Gmail odrzuca uwierzytelnienie SMTP kodem `535-5.7.8`; kolejne zadania starszej kolejki resetu administratora kończyły się statusem trwałej porażki.
- [x] Log aplikacji wymienia `https://xn--gos-uczniw-obb35g.pl` i dwa aliasy; metadane Render zwracają URL `https://glos-uczniow-staging.onrender.com` i nie potwierdzają przypięcia domen niestandardowych.
- [ ] Nie wykonano deployu nowego kodu, ponieważ routing domen niestandardowych nie został jednoznacznie zweryfikowany. Log aplikacji wymienia domenę publiczną, ale nie dowodzi jej przypięcia w Render. Nie traktować samej etykiety STAGING ani logu aplikacji jako dowodu izolacji.
- [ ] Nie odczytano ani nie zmieniono sekretów. Nie wykonano operacji na bazie danych.
- [ ] Nowy commit musi zostać wdrożony dopiero po potwierdzeniu izolacji domen i zatwierdzeniu okna wdrożenia. Po deployu wymagane są health check, SMTP verify, wiadomość na kontrolowaną skrzynkę i E2E odzyskiwania PIN-u.

**Decyzja na 18.12.2026: kod i CI poprawione; staging nie został zaktualizowany.** Przed deployem należy potwierdzić routing domen niestandardowych.