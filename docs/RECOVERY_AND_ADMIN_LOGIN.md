# Logowanie administratora i ręczne odzyskiwanie PIN-u ucznia

**Aktualizacja kodu i dokumentacji:** 19 grudnia 2026 r.  
**Gałąź integracyjna:** `integrate/council-permissions-pin-recovery-2026-12-19` (PR #23, Draft).  
**Baza integracji:** `feat/manual-pin-recovery` — stos zawierający migrację PostgreSQL #7 oraz odzyskiwanie PIN-u.  
**Mapowanie środowisk Render zgodne z decyzją właściciela projektu (19.12.2026):**
- **PRODUKCJA:** usługa o technicznej nazwie `glos-uczniow-staging` (`srv-dbrj47t6e07s73bsl96g`). Mimo nazwy jest to usługa produkcyjna. Działa z gałęzi `feat/manual-pin-recovery`, ma wyłączony auto-deploy i ostatni potwierdzony deploy `dep-dcj8o53l550s73c29vpg` / commit `00c78bf`.
- **STAGING / TEST:** usługa `glos-uczniow-slo7-demo` (`srv-dbdn91mq1p3s739708u0`), gałąź `main`, auto-deploy włączony, plan Free i SQLite. Nie jest obecnie odizolowanym środowiskiem PostgreSQL i nie zawiera jeszcze kodu PR #23.
- W Render potwierdzono jedną instancję PostgreSQL; nie potwierdzono osobnej bazy PostgreSQL dla STAGING. Nie wolno używać produkcyjnej bazy do testów STAGING.
- Powiązanie domeny docelowej z usługą wymaga osobnego sprawdzenia w Custom Domains. Nie zmieniano DNS ani routingu.  
**Stan SMTP:** ostatnia kontrola usługi produkcyjnej zakończyła się `SMTP_AUTH_FAILED` / Gmail `535-5.7.8`. Nie potwierdzono dostarczenia prawdziwej wiadomości testowej. PR #18 i integracyjny PR #23 pozostają nie scalone.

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

Zmienne wymagane przez funkcję (lista konfiguracji, nie potwierdzenie ich obecności ani poprawności na którejkolwiek usłudze):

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

Kolejka ponawia przejściowe błędy z rosnącym odstępem, maksymalnie sześć prób. Błędy konfiguracji SMTP (`SMTP_AUTH_FAILED` — np. Gmail `535-5.7.8`, `SMTP_CONNECTION_FAILED`) nie zużywają tych prób: zadanie czeka (co najwyżej co 10 minut) do wygaśnięcia kolejki (24 h dla PIN-u ucznia), aby poprawienie sekretu w Render nie wymagało ponownego zatwierdzania zgłoszeń. W logach zapisywany jest wyłącznie kod błędu, nigdy PIN ani surowa odpowiedź serwera. PIN staje się aktywny dopiero po przyjęciu wiadomości przez serwer SMTP. Po trwałym błędzie zgłoszenie otrzymuje status błędu i wymaga ponownego działania administratora/zgłoszenia.

Wiadomość do administratora nie zawiera PIN-u. Wiadomość ucznia zawiera tymczasowy PIN, informację o ważności 72 godzin, konieczności zmiany oraz adres aplikacji.

## 7. Aktualny stan wdrożenia

Stan zweryfikowany 19.12.2026:

- gałąź `feat/manual-pin-recovery` znajduje się na usłudze **PRODUKCYJNEJ** `glos-uczniow-staging` (nazwa techniczna nie odpowiada mapowaniu środowisk przyjętemu przez właściciela projektu); ostatni potwierdzony deploy to commit `00c78bf`;
- integracyjny kod PR #23 nie został jeszcze wdrożony na żadną usługę Render;
- rzeczywista wysyłka Gmail SMTP **nie jest potwierdzona** — kontrola uwierzytelnienia na usłudze produkcyjnej zwróciła `SMTP_AUTH_FAILED` / Gmail `535-5.7.8`. Sam ten wynik nie rozstrzyga, czy przyczyną jest nieprawidłowy sekret, konto lub metoda uwierzytelnienia;
- właściwą usługą STAGING/TEST jest `glos-uczniow-slo7-demo`; obecnie działa ona na `main` z SQLite i nie jest odizolowanym środowiskiem PostgreSQL;
- szczegółowa diagnostyka i instrukcja: `docs/SMTP_GMAIL.md`.

Odbiór wymaga osobnego STAGING z syntetycznymi kontami, izolowanej bazy testowej, poprawnego `npm run smtp:diagnose`, dostarczenia wiadomości do kontrolowanej skrzynki, niezależnej recenzji i pełnego E2E. Nie wykonuj testów SMTP/PIN na produkcyjnych kontach uczniów.

## 8. Historyczna aktualizacja weryfikacji kodu — 18.12.2026

Poniższy stan opisuje wyłącznie weryfikację z 18.12.2026. Dla bieżącego mapowania środowisk Render i statusu wdrożenia obowiązuje nowsza sekcja 10.

Ta sekcja jest bieżącym stanem weryfikacji repozytorium i uzupełnia historyczne wpisy z 9–13.12.2026. Nie zastępuje potwierdzenia konfiguracji ani deployu w Render.

### Stan repozytorium i CI

- [x] Gałąź: `feat/manual-pin-recovery`.
- [x] Commit zweryfikowany w PR #18: `e2d87bb04a68a96dc433540248e6502c78a17f65`.
- [x] GitHub Actions `push`, run `50265709419`: success.
- [x] GitHub Actions `pull_request`, run `50265716788`: success.
- [x] Testy w workflow: 26 zaliczonych, 0 niepowodzeń, 0 pominiętych.
- [x] `npm audit`: 0 podatności; `npm audit --audit-level=high` zakończył się sukcesem.
- [x] Produkcyjny obraz Docker zbudowany poprawnie.
- [x] Starsza kolejka `recovery_mail_queue` nie zużywa limitu sześciu prób dla sklasyfikowanych błędów konfiguracji SMTP; ponawia wyłącznie do wygaśnięcia tokenu.
- [x] Przeterminowane zadania starszej kolejki czyszczą zaszyfrowany token i metadane szyfrowania.
- [x] Starszy worker potwierdza odbiorcę w `accepted`; odpowiedź z odbiorcą w `rejected` nie jest oznaczana jako wysłana.
- [x] Testy PostgreSQL obejmują 535/EAUTH, błąd połączenia, odrzucenie odbiorcy, limit sześciu prób dla błędów niekonfiguracyjnych i wygaśnięcie.
- [x] Diagnostyka SMTP nie wypisuje długości `SMTP_PASS` ani surowej odpowiedzi serwera.
- [x] Instrukcja Gmail SMTP nie przypisuje przyczyny 535 bez dowodów i nie przechowuje historii prywatnej skrzynki.

### Stan PR i środowiska

- [ ] PR #18 pozostaje Draft i nie został scalony; wymaga niezależnej recenzji.
- [ ] Nie potwierdzono, że aktualny commit `e2d87bb` działa na STAGING.
- [ ] Nie odczytano ani nie zmieniono sekretów Render. Ich obecność i poprawność wymagają sprawdzenia w potwierdzonym workspace przez uprawnionego właściciela.
- [ ] Nie wykonano rzeczywistego testu `transporter.verify()` na aktualnym deployu.
- [ ] Nie wykonano kontrolowanej wiadomości do testowej skrzynki ani pełnego E2E odzyskiwania PIN-u.
- [ ] Nie wykonano deployu produkcyjnego ani zmian danych.

**Decyzja na 18.12.2026:** warstwa kodu i CI tego etapu jest zweryfikowana pozytywnie. Etap odzyskiwania PIN-u nie może być jeszcze oznaczony jako w pełni odebrany, dopóki nie przejdzie kontrolowanego testu STAGING z prawdziwym SMTP i niezależnej recenzji PR.

## 9. Historyczna kontrola usługi produkcyjnej Render — 18.12.2026

Kontrola odczytowa została wykonana w workspace `My Workspace` (`tea-dbdmjrvb9u1s73a7hfa0`). Nie zapisujemy identyfikatora ani adresu prywatnego konta. Nie odczytywano wartości sekretów, nie zmieniano zmiennych, nie dotykano danych PostgreSQL i nie uruchamiano deployu.

- [x] Odnaleziono usługę `glos-uczniow-staging` (`srv-dbrj47t6e07s73bsl96g`), którą właściciel projektu wyznaczył jako PRODUKCJĘ mimo technicznej nazwy.
- [x] Usługa produkcyjna wskazuje repozytorium `koksik-gf/Glos-Uczniow`, gałąź `feat/manual-pin-recovery`, plan `0.5c-512mb`, region Frankfurt, jedną instancję i health check `/api/health`.
- [x] Auto-deploy jest wyłączony (`autoDeploy=no`).
- [x] Ostatni aktywny deploy: `dep-dches4e1egvs739t7g2g`, status `live`, commit `2653445249256b034211b64435e4430a3d7985c2`, uruchomiony 16.12.2026.
- [x] Render loguje start aplikacji na porcie 10000 i status usługi `live`.
- [x] Logi z 18.12.2026 nadal zawierają odpowiedzi Gmail `535-5.7.8 Username and Password not accepted`; nie jest to dowód, że poprawiony kod z bieżącej gałęzi działa już na Render.
- [x] Log aplikacji wymienia `https://xn--gos-uczniw-obb35g.pl` oraz dwa aliasy. To nie jest potwierdzenie konfiguracji Custom Domains w Render; metadane usługi zwracają URL `https://glos-uczniow-staging.onrender.com`.

### Blokada wdrożenia

- [ ] Nie uruchomiono deployu nowego commita. Log aplikacji zawiera domenę publiczną i aliasy, ale nie dowodzi ich przypięcia do usługi. Przed deployem trzeba zweryfikować routing domen niestandardowych.
- [ ] Nie odczytano wartości sekretów i nie potwierdzono poprawności `SMTP_PASS`; historia błędu 535 dowodzi tylko odrzucenia uwierzytelnienia przez Gmail.
- [ ] Nie wykonano `npm run smtp:diagnose` na aktualnym wdrożeniu ani wiadomości do kontrolowanej skrzynki.
- [ ] Nie wykonano pełnego E2E odzyskiwania PIN-u na fikcyjnym koncie w Render.

**Decyzja:** przed wdrożeniem trzeba potwierdzić routing domen niestandardowych. W tej rundzie nie było deployu, zmiany sekretów, migracji ani operacji na danych. 


## 10. Aktualizacja kontroli Render — 19.12.2026

Kontrola odczytowa usługi PRODUKCYJNEJ, usługi STAGING/TEST i repozytorium została powtórzona 19.12.2026. Poniższe wyniki zastępują wcześniejsze statusy wdrożenia opisane w sekcjach historycznych.

- Usługa: `glos-uczniow-staging` (`srv-dbrj47t6e07s73bsl96g`), Frankfurt, plan `0.5c-512mb`, jedna instancja, health check `/api/health`.
- Gałąź: `feat/manual-pin-recovery`; auto-deploy pozostaje wyłączony.
- Najnowszy deploy: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`, zakończony statusem `LIVE` 19.12.2026 o 13:52:51 UTC.
- Logi aktualnego uruchomienia potwierdzają start serwera na porcie 10000 i uruchomienie kolejki SMTP. Aplikacja zgłosiła `recovery.mail configured: yes`, ale kontrola `mailer.verify()` zakończyła się `SMTP_AUTH_FAILED`, `responseCode=535`. Sama obecność kluczy zmiennych środowiskowych nie dowodzi poprawności ich wartości; wartości sekretów nie były odczytywane.
- Wykresy Render pokazują pojedyncze żądanie HTTP z kodem 200 w badanym oknie; nie jest to dowód pełnego scenariusza API/E2E ani potwierdzenie dostarczenia poczty.
- PostgreSQL 16 `glos_uczniow` pozostaje w stanie `available`. Zewnętrzne zapytanie audytowe zostało zablokowane przez pustą allowlistę IP. Nie zmieniano tej listy ani dostępu do bazy.
- GitHub Actions dla commita `00c78bf`: workflow `Testy PostgreSQL backendu` zakończony sukcesem dla `push` i `pull_request`; historyczny log testów raportuje 26 zaliczonych, 0 błędów, `npm audit` — 0 wykrytych podatności, a obraz Docker zbudowano poprawnie.
- PR #18 nadal ma status Draft i nie jest scalony. PR #23 integrujący role samorządu, odzyskiwanie PIN-u i poprawki backupu również pozostaje Draft; nie został wdrożony.
- Usługą STAGING/TEST jest `glos-uczniow-slo7-demo` (`srv-dbdn91mq1p3s739708u0`), gałąź `main`, auto-deploy włączony, plan Free i SQLite. Nie jest to odizolowane środowisko PostgreSQL.
- Nie znaleziono oddzielnej bazy PostgreSQL dla STAGING. Nie wolno podłączać usługi testowej do jedynej bazy produkcyjnej.
- Powiązanie domeny docelowej z usługą nie zostało potwierdzone w Custom Domains; nie zmieniano DNS, domen ani ruchu.
- Nie wykonano świeżego eksportu PostgreSQL ani nowego odtworzenia. Udokumentowany test z 22.11.2026 pozostaje dowodem historycznym, nie odbiorem świeżej kopii.
- Nie zmieniano zmiennych środowiskowych, danych bazy, konfiguracji DNS ani ustawień usługi produkcyjnej.

**Wniosek:** usługa produkcyjna działa, ale integracja SMTP nie przechodzi uwierzytelnienia. PR #23 nie jest jeszcze wdrożony. Nie można uznać odzyskiwania PIN-u, uprawnień samorządu ani testów całej aplikacji za odebrane, dopóki kod nie zostanie sprawdzony na odizolowanym STAGING, SMTP nie dostarczy wiadomości do kontrolowanej skrzynki i test E2E nie zakończy się powodzeniem.
