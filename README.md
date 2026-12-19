# Głos Uczniów SLO7 — wersja webowa 1.3.0

**To instalowalna aplikacja internetowa PWA, a nie natywny program ze sklepu.** Uczeń otwiera jeden adres w przeglądarce na telefonie, tablecie lub komputerze. Na obsługiwanych urządzeniach może dodać ją do ekranu początkowego i uruchamiać w trybie aplikacji; nie potrzeba pliku APK ani instalacji ze sklepu. Widok dostosowuje się do szerokości ekranu.

## Co jest w paczce

- responsywny interfejs ucznia i administratora na bazie prototypu Beta v7.5.1;
- serwer Node.js/Express; PostgreSQL w produkcji oraz lokalne SQLite wyłącznie do developmentu;
- logowanie administratora adresem e-mail i hasłem (bez dodatkowego etapu TOTP) oraz logowanie ucznia osobistym kodem **lub e-mailem przypisanym podczas aktywacji**, zawsze z tym samym PIN-em; oba identyfikatory prowadzą do jednego konta; w przypadku współdzielonego e-maila uczeń korzysta z indywidualnego kodu; sesje `HttpOnly`, ograniczenie prób logowania i oddzielne uprawnienia ról;
- rejestrację/aktywację ucznia po kodzie wydanym przez szkołę: własny PIN i własny e-mail odzyskiwania; kod można wykorzystać do aktywacji tylko raz;
- opcję „Pamiętaj mnie na tym urządzeniu”: sesja do 30 dni na zaufanym urządzeniu; bez zaznaczenia sesja wygasa najpóźniej po 12 godzinach i jest przechowywana jako sesja przeglądarki;
- odzyskiwanie dostępu przez e-mail: administrator ustawia nowe hasło, uczeń resetuje PIN jednorazowym linkiem (30 minut); dla ucznia wystarczy e-mail przypisany podczas aktywacji (przy współdzielonym adresie reset jest blokowany), dostępne jest też przypomnienie kodu po dopasowaniu imienia, nazwiska, klasy i e-maila;
- konfigurator konta administratora korzystający z e-maila i hasła (12–128 znaków); wewnętrzny identyfikator techniczny generuje się automatycznie;
- tworzenie uczniowi kodu rejestracyjnego w panelu administratora; uczniowie ustawiają PIN podczas rejestracji, więc PIN nie jest przekazywany przez administratora;
- konto testowe „Uczeń Testowy” z klasy 3B tworzone osobnym poleceniem i gotowe do pierwszej rejestracji;
- ankiety; jeden moduł „Wydarzenia” łączący listę wydarzeń, zapisy, limity miejsc, listy uczestników i powiązane opinie; formularze informacji zwrotnej, pomysły i ich statusy, Tablica wpływu, punkty, ranking klas i dziennik zmian;
- komunikaty stanu połączenia, żeby awaria serwera nie wyglądała jak zwykły ekran logowania;
- konfiguracja wdrożenia (`render.yaml.example`, `Dockerfile`) i instrukcje.

Brak fikcyjnych kont i danych demonstracyjnych. To osobna implementacja backendu, nie kopia kodu Floot. Nie importuje automatycznie żadnych danych z poprzednich prototypów.

## 1. Uruchomienie lokalne

Wymagany Node.js 20 lub nowszy.

Windows: uruchom `start-windows.bat`.

macOS/Linux:

```bash
cp .env.example .env
npm ci
npm run setup-admin
npm start
```

Otwórz `http://localhost:3000`. Konfigurator pierwszego administratora poprosi o nazwę, adres e-mail i unikalne hasło (12–128 znaków). Administrator loguje się później właśnie adresem e-mail i hasłem; wewnętrzny identyfikator techniczny jest generowany automatycznie i nie trzeba go zapamiętywać. Jeśli konto administratora już istnieje, skrypt niczego nie zmienia. Aby zmienić dane logowania, użyj `npm run set-admin-credentials`. Konto administratora nie jest dodawane automatycznie.

### Aktualizacja lokalnej bazy SQLite (development)

Ten opis dotyczy wyłącznie lokalnego środowiska developerskiego, które nadal może używać SQLite. Stara usługa demo zawierała wyłącznie wpisy testowe/demo i nigdy nie była źródłem prawdziwych danych uczniów (potwierdzenie właściciela projektu z 26.11.2026, opisane w `docs/POSTGRES_BACKUP_RUNBOOK.md`). Nie należy importować jej testowych rekordów do szkolnej bazy. Bieżący staging korzysta z PostgreSQL 16; nowa instalacja produkcyjna nadal wymaga oddzielnej zgody, backupu, testu odtworzenia i odbioru szkoły.

Aby sprawdzić składnię projektu przed uruchomieniem:

```bash
npm run check
```

### Konto testowe: Uczeń Testowy · 3B

Po utworzeniu konta administratora uruchom w tej samej bazie danych:

```bash
npm run seed-test-student
```

Skrypt zapyta o kod rejestracyjny. Wpisz kod przekazany przez administratora (możesz pozostawić puste pole, aby wygenerować nowy). Następnie podaj e-mail ucznia testowego lub naciśnij Enter, aby podał go sam podczas rejestracji. Skrypt utworzy konto `Uczeń Testowy` w klasie `3B`, wyświetli kod rejestracyjny i nie wygeneruje znanego PIN-u startowego. Uczeń testowy otwiera stronę, wybiera **Zarejestruj się**, wpisuje przydzielony kod, tworzy PIN i podaje swój e-mail dwukrotnie.

Kod rejestracji należy przekazać konkretnemu uczniowi bezpiecznym, prywatnym kanałem. Jeśli kod zostanie utracony przed pierwszą rejestracją, pomóc może administrator (konto nie ma jeszcze przypisanego e-maila do odzyskiwania). Skrypt nie dodaje konta na produkcji, dopóki administrator świadomie go nie uruchomi.

## 2. Odzyskiwanie dostępu i logowanie administratora

**Odzyskiwanie PIN-u ucznia w gałęzi `feat/manual-pin-recovery` jest ręczne.** Uczeń podaje imię, nazwisko i klasę — nie wybiera adresu e-mail. Administrator weryfikuje zgłoszenie w panelu i zatwierdza lub odrzuca. Po zatwierdzeniu system generuje 12-cyfrowy PIN tymczasowy i wysyła go wyłącznie na adres e-mail zapisany na koncie ucznia.

PIN tymczasowy:
- jest przechowywany jako hash bcrypt; w kolejce wysyłkowej jego wartość jest dodatkowo szyfrowana AES-256-GCM;
- staje się aktywny dopiero po przyjęciu wiadomości przez SMTP;
- jest ważny dokładnie 72 godziny od przyjęcia wiadomości przez SMTP;
- wymaga ustawienia własnego PIN-u przed wejściem do aplikacji;
- jest unieważniany po ustawieniu nowego PIN-u, ponownym zatwierdzeniu resetu lub anulowaniu przez administratora.

W Render → Environment usługi skonfiguruj Gmail SMTP:

| Zmienna | Wartość |
|---|---|
| `RECOVERY_EMAIL_PROVIDER` | `smtp` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | dedykowany adres Gmail |
| `SMTP_PASS` | hasło aplikacji Google — sekret Render |
| `MAIL_FROM` | `Głos Uczniów SLO7 <ten-sam-adres@gmail.com>` |
| `APP_BASE_URL` | kanoniczny adres HTTPS aplikacji |
| `RECOVERY_ADMIN_EMAIL` | opcjonalny adres powiadomień administratora |

Dla Gmaila należy włączyć weryfikację dwuetapową na dedykowanym koncie, a następnie utworzyć hasło aplikacji, jeśli Google udostępnia tę opcję. Hasła Google ani hasła aplikacji nie wolno wklejać do repozytorium lub czatu — należy je ustawić wyłącznie jako sekret Render. Skopiowane hasło aplikacji można wkleić z odstępami; aplikacja usuwa białe znaki przed uwierzytelnieniem SMTP.

Jeśli SMTP nie jest skonfigurowane, zgłoszenie nadal jest zapisywane i widoczne administratorowi. Wiadomość do administratora nie zawiera PIN-u. Status zgłoszenia odróżnia oczekiwanie, wysyłkę i potwierdzenie przyjęcia przez SMTP.

**Logowanie administratora:** adres e-mail + hasło, zgodnie z obecnym mechanizmem projektu. Zalecane hasło ma co najmniej 12 znaków. Po 5 błędnych próbach konto jest blokowane na 15 minut. Sesja administratora wygasa maksymalnie po 12 godzinach; „Pamiętaj mnie” nie wydłuża sesji administratora. Nowy mechanizm odzyskiwania PIN-u nie zmienia formularza ani ścieżki logowania administratora.

Szczegóły procesu, statusu wdrożenia i konfiguracji SMTP: [docs/RECOVERY_AND_ADMIN_LOGIN.md](docs/RECOVERY_AND_ADMIN_LOGIN.md). Dawna instrukcja TOTP pozostaje dokumentem historycznym: [docs/RECOVERY_AND_ADMIN_MFA.md](docs/RECOVERY_AND_ADMIN_MFA.md).

**Stan weryfikacji kodu i Render — 18.12.2026:** kod aplikacji z commita `e2d87bb04a68a96dc433540248e6502c78a17f65` przeszedł CI dla `push` i `pull_request`: 26/26 testów, 0 błędów, 0 pominiętych; `npm audit` wykazał 0 podatności, a obraz Docker zbudował się poprawnie. PR #18 pozostaje Draft i nie jest scalony. Usługa Render `glos-uczniow-staging` w `My Workspace` wskazuje gałąź `feat/manual-pin-recovery`, ale jej ostatni aktywny deploy (`dep-dches4e1egvs739t7g2g`) działa na starszym commicie `2653445249256b034211b64435e4430a3d7985c2` z 16.12.2026; auto-deploy jest wyłączony. Logi z 18.12 pokazują błąd Gmail SMTP `535-5.7.8`. Log aplikacji wymienia `https://xn--gos-uczniw-obb35g.pl` oraz dwa dodatkowe aliasy, ale metadane usługi Render nie potwierdzają przypięcia tych domen. Render zwraca URL `https://glos-uczniow-staging.onrender.com`; routing domen niestandardowych trzeba zweryfikować niezależnie. Nie wykonano deployu, zmian sekretów ani operacji na danych. Szczegóły: `docs/RECOVERY_AND_ADMIN_LOGIN.md`.

  ## 3. Publiczny serwer

Do działania dla całej szkoły potrzebny jest hosting uruchamiający backend Node.js oraz zarządzana baza PostgreSQL. SQLite służy już tylko do lokalnego developmentu. Nie publikuj tej wersji jako samej statycznej strony — formularze i konta potrzebują działającego backendu.

Plik `render.yaml.example` jest wyłącznie przykładem dla nowej usługi web. Nie tworzy bazy danych i nie modyfikuje automatycznie istniejącej usługi. Najpierw utwórz PostgreSQL w Render Dashboard, a następnie ustaw jego **Internal Database URL** jako sekret `DATABASE_URL` w usłudze. Aplikacja w trybie produkcyjnym odmówi uruchomienia bez prawidłowego połączenia PostgreSQL. Wybór planu PostgreSQL może wiązać się z opłatą — przed utworzeniem zasobu potwierdź cenę i zgodę opiekuna. Przed wdrożeniem sprawdź aktualne warunki hostingu:

- [Render: trwałe dyski](https://render.com/docs/disks)
- [Render: uruchamianie aplikacji webowych](https://render.com/docs/web-services)
- [Render: ceny](https://render.com/pricing)

### Dane pierwszego administratora na Renderze

W Render → Environment ustaw:
- `BOOTSTRAP_ADMIN_PASSWORD` — unikalne hasło administratora (12–128 znaków);
- `BOOTSTRAP_ADMIN_EMAIL` — adres e-mail administratora używany do logowania i odzyskiwania dostępu;
- `BOOTSTRAP_ADMIN_NAME` — opcjonalnie `Administrator SLO7`.

Aplikacja automatycznie wygeneruje wewnętrzny identyfikator administratora, zahashuje hasło przez bcrypt i zapisze w bazie wyłącznie hash. Ta konfiguracja tworzy konto tylko wtedy, gdy baza nie zawiera administratora; nie zmienia istniejącego konta. Nie wpisuj tych wartości do repozytorium ani do logów. Zgodność ze starszymi wdrożeniami zachowuje `BOOTSTRAP_ADMIN_PIN` i `BOOTSTRAP_ADMIN_PIN_HASH`, ale nie są one zalecanym sposobem tworzenia nowego konta.

**Jednorazowa aktualizacja istniejącego administratora** (np. przejście ze starego PIN-u na hasło):
- Ustaw docelowe wartości `BOOTSTRAP_ADMIN_PASSWORD` i `BOOTSTRAP_ADMIN_EMAIL` w środowisku usługi.
- Dodaj `ADMIN_CREDENTIALS_RESET_ID` z nową, unikalną wartością (np. `admin-reset-2026-11-13-01`) i wykonaj wdrożenie.
- Przy starcie aplikacja zastosuje e-mail i hasło tylko wtedy, gdy istnieje dokładnie jedno konto administratora. Zresetuje licznik błędnych prób, wyczyści blokadę i unieważni stare sesje. Nie zmieni wydarzeń, ankiet, pomysłów ani kont uczniów.
- Identyfikator operacji zapisuje się w bazie, więc ponowne uruchomienie z tym samym ID nie powtórzy resetu. Każda kolejna świadoma zmiana wymaga nowego ID. Po potwierdzeniu logowania usuń z ustawień hostingu `BOOTSTRAP_ADMIN_PASSWORD`; nie przechowuj go tam dłużej, niż jest to potrzebne.

**Uwaga dotycząca przełączenia:** nie ustawiaj `DATABASE_URL` w aktywnej usłudze przed utworzeniem i sprawdzeniem nowej bazy oraz przygotowaniem testowego wdrożenia. Ustawienie produkcyjnego `NODE_ENV` bez PostgreSQL zatrzyma start aplikacji — to celowe zabezpieczenie przed cichym zapisem do efemerycznego SQLite.

### Kroki wdrożenia na Render

1. W Render Dashboard utwórz nową instancję PostgreSQL w tym samym workspace i regionie co usługa aplikacji (obecnie Frankfurt). Nie twórz jej bez sprawdzenia planu, kosztu, retencji i zgody opiekuna.
2. Skopiuj **Internal Database URL** nowej bazy. Nie umieszczaj go w plikach repozytorium ani w czacie.
3. W ustawieniach Render Environment usługi testowej dodaj `DATABASE_URL` jako sekret, `DB_POOL_MAX=5`, `APP_SECRET` (losowy, co najmniej 32 znaki) i wymagane zmienne początkowego administratora.
4. Wdróż gałąź migracyjną na osobnej usłudze/stagingu; ustaw `healthCheckPath` na `/api/health` i sprawdź, czy odpowiedź zawiera `ok: true` oraz `database: "ok"`.
5. Sprawdź logowanie, role, ankiety, wydarzenia, zapisy, punkty i opinie. Testy CI używają tymczasowego PostgreSQL, ale nie zastępują smoke testu na Render.
6. Po utworzeniu konta administratora usuń `BOOTSTRAP_ADMIN_PASSWORD` z Environment. Nie uruchamiaj konta „Uczeń Testowy” na produkcji bez świadomej potrzeby.
7. Przed użyciem szkolnym wykonaj próbny `pg_dump` i odtworzenie na oddzielnej bazie. Dopiero po akceptacji wyników można zaplanować osobne przełączenie produkcji.

**Nie wprowadzaj prawdziwych danych uczniów przed zatwierdzeniem wdrożenia przez szkołę.** Administrator szkoły i IOD (jeżeli został wyznaczony) powinni zatwierdzić sposób przetwarzania danych, okresy retencji, komunikaty o ograniczonym powiązaniu odpowiedzi, kopie zapasowe i procedurę odzyskiwania kont. Projekt do zatwierdzenia i inwentaryzację danych opisuje [`docs/DATA_RETENTION_AND_ANONYMITY.md`](docs/DATA_RETENTION_AND_ANONYMITY.md).

## 4. Podłączenie do głównej strony szkoły

Nie trzeba zmieniać ani przekierowywać całej strony szkoły. Najbezpieczniej dodać widoczny przycisk lub pozycję menu **Głos Uczniów** prowadzącą do publicznego adresu tej strony. Dzięki temu strona szkoły pozostaje bez zmian, a platforma działa pod osobnym adresem.

Przykład dla administratora strony (zastąp adres adresem po wdrożeniu):

```html
<a href="https://ADRES-PLATFORMY-PO-WDROZENIU" class="school-link">
  Głos Uczniów
</a>
```

Jeśli szkoła chce adres w swojej domenie, np. `glos.domena-szkoly.pl`, administrator domeny musi dodać rekord DNS, a hosting musi obsługiwać domenę i HTTPS. Nie znam adresu witryny ani ustawień DNS SLO7, więc nie podmieniam ich na zgadywany adres.

## 5. Ustawienia i dane

- `APP_SECRET` — długi, losowy sekret; w produkcji serwer odmawia startu bez prawidłowej wartości.
- `DATABASE_URL` — wymagany w produkcji, najlepiej wewnętrzny adres PostgreSQL Render; nie zapisuj go w repozytorium.
- `DB_POOL_MAX` — maksymalna liczba połączeń aplikacji (domyślnie 5).
- `DATABASE_SSL` — ustaw `true` wyłącznie dla połączeń zewnętrznych wymagających TLS; połączenia wewnętrzne Render w tym samym regionie nie wymagają tej opcji.
- `DB_PATH` — ścieżka do lokalnej bazy SQLite używanej tylko w development/testach.
- `PORT` — port przekazany przez hosting.
- odpowiedzi API mają nagłówek `Cache-Control: no-store`, a operacje zmieniające dane w produkcji muszą pochodzić z tej samej witryny.

Baza zawiera dane osobowe kont i historię działań. Ogranicz dostęp do panelu hostingowego, twórz kopie zapasowe i nie przechowuj sekretów w repozytorium.

## Co sprawdzono w gałęzi migracyjnej

- test integracyjny na tymczasowym PostgreSQL 16 w GitHub Actions: schemat, rollback, logowanie, role, głosowanie tylko raz, równoczesne zapisy i punkty;
- test bootstrapu administratora na PostgreSQL: pierwsze utworzenie konta i brak nadpisania istniejącego konta;
- kontrola składni backendu i frontendu;
- health check sprawdza dostępność bazy;
- brak importu ze starej bazy SQLite oraz brak zmian w produkcyjnym Render.

### Stan środowiska staging — 29.11.2026

- Staging: Render web `free`, jedna instancja, auto-deploy wyłączony. Usługa Free usypia się po 15 minutach bez ruchu; nie jest odpowiednim planem do całodziennej dostępności dla szkoły.
- Baza: PostgreSQL 16, status `available`, plan `0.1c-256mb`, dysk 1 GB, prywatna pusta allowlista IP. Nie otwieraj jej publicznie.
- Najnowszy deploy stagingu: `dep-dc62pgd6e07s73ckgm40`, commit `fd4cc7bd1818e8a1926e12ac10adb2ccb121294e`, status `live` (29.11.2026, 13:47 UTC). Gałąź: `feat/postgres-backend-migration`; auto-deploy jest wyłączony.
- Po starcie log potwierdził `db.init()` i rozpoczęcie nasłuchu na porcie 10000. `db.init()` wykonuje inicjalizację schematu oraz `SELECT 1`, więc wewnętrzna inicjalizacja połączenia z bazą zakończyła się przed startem serwera. Bezpośrednia odpowiedź JSON z `/api/health` nie została pobrana przez narzędzie audytowe; nie należy twierdzić, że ręczny GET został wykonany.
- Próba zewnętrznego połączenia kontrolnego do PostgreSQL została odrzucona, ponieważ allowlista IP jest pusta. To prawidłowe ustawienie ochronne; nie należy dodawać `0.0.0.0/0`.
- Log startowy z 29.11 nadal pokazuje `[recovery.mail] configured: no`; linkowe odzyskiwanie PIN-u i hasła pozostaje wyłączone.
- Dla aktualnego HEAD `fd4cc7b` GitHub Actions potwierdził: `npm test` — 20/20 testów, 0 błędów; `npm audit` — 0 wykrytych podatności; build produkcyjnego obrazu Docker — sukces; test bootstrapu administratora — 1/1. Test 110 logowań i 110 aktywacji jest wykonywany w 11 falach po 10 żądań z jednego IP, a nie jako 110 równoczesnych transakcji.
- Manifest, ikony, service worker i automatyczny test PWA istnieją. Ręczna instalacja i testy na fizycznym iPhonie oraz Androidzie nadal nie zostały wykonane.

Nie udostępniaj prawdziwych danych uczniów przed spełnieniem blokad z raportu odbiorowego oraz uzyskaniem decyzji szkoły/IOD.
