# Głos Uczniów SLO7 — wersja webowa 1.3.0

**To jest strona internetowa, nie program do pobrania.** Uczeń otwiera jeden adres w przeglądarce na telefonie, tablecie lub komputerze. Nie ma pliku instalacyjnego, sklepu z aplikacjami ani konieczności instalowania czegokolwiek. Widok dostosowuje się do szerokości ekranu.

## Co jest w paczce

- responsywny interfejs ucznia i administratora na bazie prototypu Beta v7.5.1;
- serwer Node.js/Express; PostgreSQL w produkcji oraz lokalne SQLite wyłącznie do developmentu;
- logowanie administratora adresem e-mail i PIN-em oraz logowanie ucznia osobistym kodem **lub e-mailem przypisanym podczas aktywacji**, zawsze z tym samym PIN-em; oba identyfikatory prowadzą do jednego konta; w przypadku współdzielonego e-maila uczeń korzysta z indywidualnego kodu; sesje `HttpOnly`, ograniczenie prób logowania i oddzielne uprawnienia ról;
- rejestrację/aktywację ucznia po kodzie wydanym przez szkołę: własny PIN i własny e-mail odzyskiwania; kod można wykorzystać do aktywacji tylko raz;
- opcję „Pamiętaj mnie na tym urządzeniu”: sesja do 30 dni na zaufanym urządzeniu; bez zaznaczenia sesja wygasa najpóźniej po 12 godzinach i jest przechowywana jako sesja przeglądarki;
- odzyskiwanie dostępu przez e-mail: reset PIN-u jednorazowym linkiem (30 minut), dla ucznia wystarczy e-mail przypisany podczas aktywacji (przy współdzielonym adresie reset jest blokowany, aby nie wybrać niewłaściwego konta), oraz przypomnienie kodu ucznia po dopasowaniu imienia, nazwiska, klasy i e-maila;
- konfigurator konta administratora korzystający z e-maila i PIN-u; wewnętrzny identyfikator techniczny generuje się automatycznie;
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

Otwórz `http://localhost:3000`. Konfigurator pierwszego administratora poprosi o nazwę, adres e-mail i PIN składający się z 6–12 cyfr. Administrator loguje się później właśnie adresem e-mail i PIN-em; wewnętrzny identyfikator techniczny jest generowany automatycznie i nie trzeba go zapamiętywać. Jeśli konto administratora już istnieje, skrypt niczego nie zmienia. Aby zmienić e-mail logowania i odzyskiwania, użyj `npm run set-admin-email`. Konto administratora nie jest dodawane automatycznie.

### Aktualizacja lokalnej bazy SQLite (development)

Ten opis dotyczy wyłącznie lokalnego środowiska developerskiego, które nadal może używać SQLite. Aktualna gałąź migracyjna tworzy schemat PostgreSQL bez importu danych, ale nie oznacza to decyzji o porzuceniu istniejących rekordów. Przed przełączeniem należy wykonać kopię starej bazy, sprawdzić metadane tabel i ustalić zakres przenoszonych danych. Do czasu zatwierdzenia tej decyzji oraz przetestowania importu nie wolno uruchamiać produkcji na pustej bazie.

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

## 2. Konfiguracja poczty do odzyskiwania dostępu

Odzyskiwanie przez e-mail wymaga działającej skrzynki SMTP, do której szkoła ma prawo wysyłać wiadomości. W konfiguracji hostingu ustaw:

- `SMTP_HOST` — adres serwera SMTP dostawcy poczty;
- `SMTP_PORT` — najczęściej `587` (STARTTLS) lub `465` (TLS);
- `SMTP_SECURE` — `false` dla portu 587, `true` dla portu 465;
- `SMTP_USER` i `SMTP_PASS` — dane skrzynki lub dedykowanego konta wysyłkowego;
- `MAIL_FROM` — adres nadawcy, np. `Głos Uczniów SLO7 <no-reply@domena-szkoly.pl>`;
- `APP_BASE_URL` — wymagany w produkcji kanoniczny adres strony HTTPS (sam origin, bez ścieżki), np. `https://glos.domena-szkoly.pl`. Serwer odrzuca uruchomienie produkcyjne bez prawidłowej wartości; linki odzyskiwania i kontrola `Origin` korzystają wyłącznie z tego stałego adresu, a nie z nagłówka `Host` żądania. W development może pozostać pusty.

Dopóki SMTP nie jest skonfigurowane, ekran logowania nadal działa, ale formularze odzyskiwania poinformują, że funkcja nie jest gotowa. Nie umieszczaj haseł SMTP w repozytorium — przechowuj je wyłącznie w zmiennych środowiskowych hostingu.

Opcja „Pamiętaj mnie” jest przeznaczona wyłącznie dla prywatnego urządzenia. Na komputerach szkolnych lub współdzielonych pozostaw ją odznaczoną.

Reset PIN-u nie wysyła sekretu wprost: e-mail zawiera jednorazowy link ważny 30 minut. Po wykorzystaniu linku poprzednie sesje użytkownika są unieważniane.\n\nZgłoszenia resetu PIN-u są zapisywane w trwałej tabeli `recovery_mail_queue` w PostgreSQL. Worker pobiera zadania z blokadą `FOR UPDATE SKIP LOCKED`, wysyła je partiami (domyślnie do 5 wiadomości na cykl co 2 sekundy) i ponawia przejściowe błędy z narastającym opóźnieniem; po 6 nieudanych próbach zadanie kończy się statusem `failed`. Token w kolejce jest szyfrowany AES-256-GCM kluczem wyprowadzonym z `APP_SECRET`, a po wysłaniu szyfrogram jest usuwany. Link pozostaje jednorazowy i wygasa po 30 minutach.\n\nLimity dla PIN recovery są rozdzielone: do 250 zgłoszeń na godzinę z jednego IP oraz do 350 prób zatwierdzenia resetu na godzinę z jednego IP. Dodatkowo pojedyncze konto może otrzymać maksymalnie 5 wiadomości w ciągu godziny, z co najmniej 60-sekundowym odstępem. Limity IP uwzględniają wspólne szkolne Wi-Fi, ale nadal ograniczają nadużycia; limit konta jest sprawdzany transakcyjnie w bazie. Dostawca SMTP musi mieć odpowiedni limit wysyłki dla liczby uczniów. SMTP działa w modelu ponawiania dostarczenia, więc awaria procesu w krytycznym momencie może wyjątkowo spowodować ponowne wysłanie tego samego, nadal jednorazowego linku.\n\n Przypomnienie kodu ucznia działa tylko dla zgodnych danych i zapisuje odpowiedź ogólną, aby nie ujawniać, czy konto istnieje. W panelu administratora można uzupełnić e-mail dla starszych kont. Po migracji ze starszej wersji konta uczniów bez `registration_completed_at` muszą przejść jednorazową aktywację, aby ustawić własny PIN i e-mail.

## 3. Publiczny serwer

Do działania dla całej szkoły potrzebny jest hosting uruchamiający backend Node.js oraz zarządzana baza PostgreSQL. SQLite służy już tylko do lokalnego developmentu. Nie publikuj tej wersji jako samej statycznej strony — formularze i konta potrzebują działającego backendu.

Plik `render.yaml.example` jest wyłącznie przykładem dla nowej usługi web. Nie tworzy bazy danych i nie modyfikuje automatycznie istniejącej usługi. Najpierw utwórz PostgreSQL w Render Dashboard, a następnie ustaw jego **Internal Database URL** jako sekret `DATABASE_URL` w usłudze. Aplikacja w trybie produkcyjnym odmówi uruchomienia bez prawidłowego połączenia PostgreSQL. Wybór planu PostgreSQL może wiązać się z opłatą — przed utworzeniem zasobu potwierdź cenę i zgodę opiekuna. Przed wdrożeniem sprawdź aktualne warunki hostingu:

- [Render: trwałe dyski](https://render.com/docs/disks)
- [Render: uruchamianie aplikacji webowych](https://render.com/docs/web-services)
- [Render: ceny](https://render.com/pricing)

### Dane pierwszego administratora na Renderze

W Render → Environment ustaw:
- `BOOTSTRAP_ADMIN_PIN` — PIN administratora (6–12 cyfr);
- `BOOTSTRAP_ADMIN_EMAIL` — adres e-mail administratora używany do logowania i odzyskiwania dostępu;
- `BOOTSTRAP_ADMIN_NAME` — opcjonalnie `Administrator SLO7`.

Aplikacja automatycznie wygeneruje wewnętrzny identyfikator administratora, zaszyfruje PIN bcrypt i zapisze w bazie wyłącznie hash. Nie trzeba samodzielnie generować `BOOTSTRAP_ADMIN_PIN_HASH`. Ta konfiguracja tworzy konto tylko wtedy, gdy baza nie zawiera administratora; nie zmienia istniejącego konta. Nie wpisuj tych wartości do repozytorium ani do logów.

**Jednorazowa aktualizacja istniejącego administratora** (np. po zmianie PIN-u w ustawieniach hostingu):
- Ustaw docelowe wartości `BOOTSTRAP_ADMIN_PIN` i `BOOTSTRAP_ADMIN_EMAIL` w środowisku usługi.
- Dodaj `ADMIN_CREDENTIALS_RESET_ID` z nową, unikalną wartością (np. `admin-reset-2026-11-13-01`) i wykonaj wdrożenie.
- Przy starcie aplikacja zastosuje e-mail i PIN tylko wtedy, gdy istnieje dokładnie jedno konto administratora. Zresetuje licznik błędnych prób, wyczyści blokadę i unieważni stare sesje. Nie zmieni wydarzeń, ankiet, pomysłów ani kont uczniów.
- Identyfikator operacji zapisuje się w bazie, więc ponowne uruchomienie z tym samym ID nie powtórzy resetu. Każda kolejna świadoma zmiana wymaga nowego ID. Po potwierdzeniu logowania usuń z ustawień hostingu `BOOTSTRAP_ADMIN_PIN`; nie przechowuj go tam dłużej, niż jest to potrzebne.

**Uwaga dotycząca przełączenia:** nie ustawiaj `DATABASE_URL` w aktywnej usłudze przed utworzeniem i sprawdzeniem nowej bazy oraz przygotowaniem testowego wdrożenia. Ustawienie produkcyjnego `NODE_ENV` bez PostgreSQL zatrzyma start aplikacji — to celowe zabezpieczenie przed cichym zapisem do efemerycznego SQLite.

### Kroki wdrożenia na Render

1. W Render Dashboard utwórz nową instancję PostgreSQL w tym samym workspace i regionie co usługa aplikacji (obecnie Frankfurt). Nie twórz jej bez sprawdzenia planu, kosztu, retencji i zgody opiekuna.
2. Skopiuj **Internal Database URL** nowej bazy. Nie umieszczaj go w plikach repozytorium ani w czacie.
3. W ustawieniach Render Environment usługi testowej dodaj `DATABASE_URL` jako sekret, `DB_POOL_MAX=5`, `APP_SECRET` (losowy, co najmniej 32 znaki) i wymagane zmienne początkowego administratora.
4. Wdróż gałąź migracyjną na osobnej usłudze/stagingu; ustaw `healthCheckPath` na `/api/health` i sprawdź, czy odpowiedź zawiera `ok: true` oraz `database: "ok"`.
5. Sprawdź logowanie, role, ankiety, wydarzenia, zapisy, punkty i opinie. Testy CI używają tymczasowego PostgreSQL, ale nie zastępują smoke testu na Render.
6. Po utworzeniu konta administratora usuń `BOOTSTRAP_ADMIN_PIN` z Environment. Nie uruchamiaj konta „Uczeń Testowy” na produkcji bez świadomej potrzeby.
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

Testy CI nie są jeszcze testem wdrożenia na Render. Nie utworzono jeszcze produkcyjnej instancji PostgreSQL, nie ustawiono `DATABASE_URL` w usłudze, nie wykonano testu kopii i odtworzenia na Render ani przełączenia produkcji. Wymagane są również przegląd techniczny PR oraz zgoda szkoły na zasady prywatności i retencji danych.
