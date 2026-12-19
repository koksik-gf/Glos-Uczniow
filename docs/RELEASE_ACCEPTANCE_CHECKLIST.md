# Lista odbioru technicznego i gotowości do uruchomienia — Głos Uczniów SLO7

**Wersja:** 19.12.2026  
**Gałąź kodu:** `integrate/council-permissions-pin-recovery-2026-12-19`  
**PR integracyjny:** #23  
**Status dokumentu:** kryteria odbioru; nie jest potwierdzeniem wykonania testów ręcznych ani zgodą szkoły na przetwarzanie prawdziwych danych.

## 1A. Bezpieczeństwo konfiguracji Render

- [x] Usunięto błędny root `render.yaml`, który nazywał produkcyjną usługę STAGING i wskazywał jedyną produkcyjną bazę PostgreSQL jako bazę STAGING.
- [x] Dodano `docs/RENDER_ENVIRONMENT_SAFETY.md` z aktualnym mapowaniem service ID, regułami izolacji i zasadami przyszłych Blueprintów.
- [x] Nie wykonano Blueprint sync, nie zmieniono usług, domen, sekretów ani baz.
- [ ] Przed testami PostgreSQL zapewnić odrębną bazę STAGING i ponownie zweryfikować konfigurację usługi.

## 1. Zasady bezpieczeństwa środowisk

Mapowanie usług zgodne z decyzją właściciela projektu:

| Rola | Usługa Render | Stan i ograniczenia |
|---|---|---|
| Produkcja | `glos-uczniow-staging` — `srv-dbrj47t6e07s73bsl96g` | Produkcja mimo nazwy technicznej; gałąź `feat/manual-pin-recovery`, auto-deploy wyłączony. Nie używać do testowych kont ani testowych wiadomości. |
| STAGING / TEST | `glos-uczniow-slo7-demo` — `srv-dbdn91mq1p3s739708u0` | Obecnie `main`, SQLite, plan Free, auto-deploy włączony. Nie jest jeszcze odizolowanym środowiskiem PostgreSQL ani nie zawiera PR #23. |

**Bezwzględne warunki przed testami funkcjonalnymi:**

- [ ] Potwierdzić właściwy workspace Render oraz ID każdej usługi przed zmianami.
- [ ] Przygotować odrębną bazę PostgreSQL dla STAGING. Nie wolno łączyć STAGING z jedyną bazą produkcyjną.
- [ ] Ustawić na STAGING odrębne `APP_SECRET` oraz oddzielne, testowe dane bootstrap administratora. Nie mogą być takie same jak w produkcji.
- [ ] Upewnić się, że STAGING nie ma domeny produkcyjnej ani ruchu prawdziwych uczniów.
- [ ] Wykorzystywać wyłącznie syntetyczne konta i kontrolowaną skrzynkę pocztową.
- [ ] Nie wklejać sekretów do GitHub, logów, dokumentacji ani czatu.

## 2. Kontrole GitHub i automatycznego CI

- [ ] PR #20: niezależny review dokumentacji i strategii środowisk; potwierdzić, że warunkowo pominięte testy PostgreSQL nie są raportowane jako zaliczone.
- [ ] PR #7: pełne CI PostgreSQL i Docker; niezależny review; odbiór migracji na odizolowanej bazie STAGING.
- [ ] PR #23: pełne CI na najnowszym HEAD, w tym składnia, audyt npm, wszystkie testy SQLite/PostgreSQL, testy PIN-u, uprawnień, backupu, CSP oraz build obrazu Docker.
- [ ] Kontrolowane zamknięcie po `SIGTERM`: zakończenie aktywnych żądań i zadań kolejki, zatrzymanie timerów oraz zamknięcie puli PostgreSQL.
- [ ] Niezależny review PR #23 i rozwiązanie wszystkich uwag.
- [ ] PR #15 / obowiązkowe TOTP MFA pozostaje poza zakresem wdrożenia do czasu osobnej zgody szkoły i właściciela.

Zielone CI potwierdza testowalność kodu w środowisku automatycznym. Nie zastępuje testu na Render, testu przeglądarkowego, odbioru szkoły ani testu rzeczywistej dostawy poczty.

## 3. Testy administratora

Na STAGING, używając syntetycznego konta administratora:

- [ ] Logowanie i wylogowanie.
- [ ] Utworzenie, publikacja, zamknięcie i odczyt ankiety.
- [ ] Utworzenie wydarzenia, walidacja daty/godziny, publikacja i zamknięcie zapisów.
- [ ] Odczyt i obsługa zgłoszeń/feedbacku, archiwizacja oraz przywracanie, jeżeli funkcja jest dostępna.
- [ ] Aktywacja i dezaktywacja konta ucznia.
- [ ] Nadanie i odebranie członkostwa Samorządu; sprawdzenie unieważnienia istniejących sesji.
- [ ] Weryfikacja, że dezaktywacja ucznia automatycznie odbiera członkostwo Samorządu i że ponowna aktywacja nie przywraca go samoczynnie.
- [ ] Otworzenie i obsługa zgłoszenia odzyskania PIN-u; kontrola kolejki i statusów e-maila.

## 4. Testy ucznia i Samorządu

Na STAGING, używając odrębnych syntetycznych kont:

**Uczeń**
- [ ] Aktywacja konta i logowanie kodem ucznia/e-mailem oraz własnym PIN-em.
- [ ] Odczyt ankiet i wydarzeń, zapis na wydarzenie, wysłanie opinii oraz udział w dostępnych aktywnościach.
- [ ] Wylogowanie i ponowne logowanie; sprawdzenie, że konto nie widzi danych innych uczniów.

**Samorząd**
- [ ] Konto z aktywnym członkostwem otrzymuje rolę Samorządu po ponownym logowaniu.
- [ ] Może zarządzać wyłącznie dozwolonymi obszarami: wydarzeniami, ankietami, feedbackiem, pomysłami i wpływem/projektami zgodnie z mapą uprawnień.
- [ ] Nie może przeglądać listy uczniów, danych logowania, adresów e-mail, PIN-ów, panelu administratora ani dziennika audytowego.
- [ ] Nie otrzymuje zbędnych danych identyfikujących autorów zapisów i odpowiedzi. Małe grupy oraz treści odpowiedzi objęte ograniczeniem prywatności nie mogą być ujawniane.
- [ ] Po odebraniu członkostwa stara sesja przestaje działać; po ponownym logowaniu konto ma zwykłą rolę ucznia.

**Przypadek łączony — odzyskiwanie PIN-u i Samorząd**
- [ ] Uczeń należący do Samorządu loguje się jednorazowym PIN-em tymczasowym.
- [ ] Do czasu zmiany PIN-u pozostaje w ograniczonej sesji i nie uzyskuje dostępu do panelu Samorządu.
- [ ] Po ustawieniu własnego PIN-u uzyskuje właściwą rolę Samorządu; kolejny login osobistym PIN-em zachowuje tę rolę.
- [ ] Ponowne użycie tymczasowego PIN-u jest odrzucane.

## 5. SMTP i ręczne odzyskiwanie PIN-u

- [ ] W środowisku STAGING ustawić konfigurację SMTP bezpiecznie w Render Environment; nie zmieniać sekretów usługi produkcyjnej w ramach testu.
- [ ] Uruchomić `npm run smtp:diagnose` na właściwej usłudze testowej i sprawdzić pozytywny wynik transportu.
- [ ] Wysłać wiadomość wyłącznie do kontrolowanej skrzynki testowej.
- [ ] Wykonać pełny przepływ: zgłoszenie ucznia → powiadomienie administratora → akceptacja → wiadomość na adres z konta testowego → logowanie tymczasowym PIN-em → zmiana PIN-u.
- [ ] Potwierdzić ważność tymczasowego PIN-u dokładnie przez 72 godziny od akceptacji wiadomości przez SMTP, bez przedłużania przy logowaniu.
- [ ] Potwierdzić jednorazowe użycie, wygaśnięcie, ponowne zatwierdzenie i unieważnienie.
- [ ] Sprawdzić błędy SMTP (w szczególności 535/EAUTH i błędy połączenia): PIN nie może stać się aktywny bez potwierdzenia przyjęcia wiadomości.
- [ ] Potwierdzić, że logi nie zawierają jawnego PIN-u, sekretów, surowych odpowiedzi SMTP ani pełnych adresów odbiorców.

**Aktualny bloker:** w ostatnim audycie usługa produkcyjna otrzymywała Gmail `535-5.7.8` / `SMTP_AUTH_FAILED`. Nie jest to dowód błędu kodu, ale uniemożliwia uznanie wysyłki za odebraną. Wymaga poprawnej konfiguracji poświadczeń po stronie właściciela konta, a następnie kontrolowanego testu STAGING.

## 6. Backup i odtworzenie PostgreSQL

- [ ] Wykonać nowy eksport aktualnej bazy PostgreSQL zgodnie z `docs/POSTGRES_BACKUP_RUNBOOK.md`.
- [ ] Przechowywać archiwum i sumę SHA-256 w zatwierdzonej, kontrolowanej lokalizacji; nie umieszczać kopii ani connection string w repozytorium lub GitHub Actions artefaktach.
- [ ] Odtworzyć archiwum do osobnej, pustej, lokalnej bazy testowej, której nazwa zawiera `test`.
- [ ] Zweryfikować zgodność SHA-256, kod wyjścia narzędzi i pełny zestaw **26/26** tabel.
- [ ] Potwierdzić, że operacja nie używa `DROP`, `--clean`, publicznej allowlisty ani produkcyjnego celu odtworzenia.
- [ ] Zachować protokół z datą, wersją PostgreSQL, nazwą archiwum (bez haseł), sumą, wynikiem i liczbą tabel.

Historyczny test odtworzenia z 22.11.2026 nie zastępuje nowej kopii i nowego odtworzenia.

## 7. PWA, przeglądarki i prywatność

- [ ] Przetestować instalację PWA i nawigację na Androidzie.
- [ ] Przetestować instalację PWA i nawigację na iPhonie/iOS.
- [ ] Sprawdzić widok ucznia, Samorządu i administratora na telefonie oraz komputerze.
- [ ] Sprawdzić brak błędów w konsoli i brak regresji układu desktop/mobile.
- [ ] Potwierdzić, że API i dane sesji nie są cache'owane przez service worker.
- [ ] Sprawdzić odbiornik CSP: przyjęcie raportu, limit 16 KB, limit żądań oraz brak URL-i, referrerów, próbek skryptów i tokenów w logach.
- [ ] Pamiętać, że CSP pozostaje `Report-Only` i nadal dopuszcza `'unsafe-inline'`; nie wolno opisywać tego jako pełnej ochrony XSS.

## 8. Warunki uruchomienia dla prawdziwych uczniów

Przed dopuszczeniem prawdziwych danych potrzebne są odrębne decyzje szkoły i osoby odpowiedzialnej za ochronę danych:

- [ ] Zatwierdzona informacja o przetwarzaniu danych i wskazanie administratora danych/właściciela procesu.
- [ ] Zatwierdzony harmonogram retencji i usuwania danych oraz backupów.
- [ ] Akceptacja modelu „ograniczonego powiązania” ankiet; nie deklarować pełnej anonimowości.
- [ ] Uzgodnione role, uprawnienia, procedura obsługi zgłoszeń i dostęp administratorów.
- [ ] Zatwierdzona domena i routing produkcyjny w Render/DNS.
- [ ] Udokumentowany test odtworzenia i procedura reagowania na awarie.
- [ ] Podpisany odbiór ręczny oraz zgoda właściciela projektu i szkoły.

## 9. Wynik odbioru

Każdy punkt należy oznaczyć jako **zaliczony**, **niezaliczony** albo **zablokowany**, wskazując datę, środowisko, commit i dowód. Test pominięty lub niemożliwy do wykonania nie jest zaliczony.

Status gotowości 100% można nadać dopiero wtedy, gdy wszystkie techniczne testy i wymagane decyzje są potwierdzone. Zielone CI, działający deploy albo ukończony PR osobno nie spełniają tego warunku.
