# Głos Uczniów SLO7 — wersja webowa 1.3.0

**To jest strona internetowa, nie program do pobrania.** Uczeń otwiera jeden adres w przeglądarce na telefonie, tablecie lub komputerze. Nie ma pliku instalacyjnego, sklepu z aplikacjami ani konieczności instalowania czegokolwiek. Widok dostosowuje się do szerokości ekranu.

> **Ważne przed użyciem szkolnym:** nie deklaruj pełnej anonimowości, dopóki szkoła nie zatwierdzi modelu prywatności i nie zostaną wykonane testy. Samo ukrycie nazwiska nie chroni przed korelacją głosów z dziennikiem zdarzeń.

## Co jest w paczce

- responsywny interfejs ucznia i administratora na bazie prototypu Beta v7.5.1;
- serwer Node.js/Express i baza danych SQLite zapisywana na trwałym dysku;
- logowanie osobistym kodem i PIN-em, sesje `HttpOnly`, ograniczenie prób logowania oraz uprawnienia oddzielające ucznia i administratora;
- rejestrację/aktywację ucznia po kodzie wydanym przez szkołę: własny PIN i własny e-mail odzyskiwania; kod można wykorzystać do aktywacji tylko raz;
- opcję „Pamiętaj mnie na tym urządzeniu”: sesja do 30 dni na zaufanym urządzeniu; bez zaznaczenia sesja wygasa najpóźniej po 12 godzinach i jest przechowywana jako sesja przeglądarki;
- odzyskiwanie dostępu przez e-mail: reset PIN-u jednorazowym linkiem (30 minut) oraz przypomnienie kodu ucznia po dopasowaniu imienia, nazwiska, klasy i e-maila;
- konfigurator kodu administratora (generuje losowy kod, gdy zostawisz pole puste) i e-mail odzyskiwania dla administratora;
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
npm install
npm run setup-admin
npm start
```

Otwórz `http://localhost:3000`. Konfigurator pierwszego administratora poprosi o nazwę, kod (możesz nacisnąć Enter, aby wygenerować go automatycznie), e-mail odzyskiwania i PIN. Możesz użyć kodu/PIN-u przekazanego administratorowi w osobnej wiadomości lub samodzielnie wygenerować nowe dane. Zapisz kod i PIN w bezpiecznym miejscu; nie wpisuj ich do kodu strony. Jeśli konto administratora już istnieje, skrypt niczego nie zmienia. Aby uzupełnić jego e-mail odzyskiwania, użyj `npm run set-admin-email`. Konto administratora nie jest dodawane automatycznie.

### Aktualizacja z wersji 1.2 bez utraty danych

Zatrzymaj stary serwer i zrób kopię zapasową. W nowym folderze wersji 1.3 zachowaj własny `.env` i przenieś starą bazę `data/glos.sqlite` do folderu `data/` nowego projektu (zachowaj tę samą wartość `DB_PATH`). Przy pierwszym uruchomieniu baza wykona migrację do nowych kolumn. Nie kasuj ani nie nadpisuj jedynej kopii starej bazy. Konta uczniów ze starszej wersji będą wymagały jednorazowej rejestracji, żeby ustawić własny PIN i e-mail; istniejące konto administratora pozostaje bez zmian.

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

Kod rejestracji trzeba przekazać Natalii prywatnie. Jeśli kod zostanie utracony przed pierwszą rejestracją, pomóc może administrator (konto nie ma jeszcze przypisanego e-maila do odzyskiwania). Skrypt nie dodaje konta na produkcji, dopóki administrator świadomie go nie uruchomi.

## 2. Konfiguracja poczty do odzyskiwania dostępu

Odzyskiwanie przez e-mail wymaga działającej skrzynki SMTP, do której szkoła ma prawo wysyłać wiadomości. W konfiguracji hostingu ustaw:

- `SMTP_HOST` — adres serwera SMTP dostawcy poczty;
- `SMTP_PORT` — najczęściej `587` (STARTTLS) lub `465` (TLS);
- `SMTP_SECURE` — `false` dla portu 587, `true` dla portu 465;
- `SMTP_USER` i `SMTP_PASS` — dane skrzynki lub dedykowanego konta wysyłkowego;
- `MAIL_FROM` — adres nadawcy, np. `Głos Uczniów SLO7 <no-reply@domena-szkoly.pl>`;
- `APP_BASE_URL` — kanoniczny adres strony HTTPS po wdrożeniu; jeśli nie jest podany, link resetujący korzysta z adresu witryny, z której wysłano żądanie.

Dopóki SMTP nie jest skonfigurowane, ekran logowania nadal działa, ale formularze odzyskiwania poinformują, że funkcja nie jest gotowa. Nie umieszczaj haseł SMTP w repozytorium — przechowuj je wyłącznie w zmiennych środowiskowych hostingu.

Opcja „Pamiętaj mnie” jest przeznaczona wyłącznie dla prywatnego urządzenia. Na komputerach szkolnych lub współdzielonych pozostaw ją odznaczoną.

Reset PIN-u nie wysyła sekretu wprost: e-mail zawiera jednorazowy link ważny 30 minut. Po wykorzystaniu linku poprzednie sesje użytkownika są unieważniane. Przypomnienie kodu ucznia działa tylko dla zgodnych danych i zapisuje odpowiedź ogólną, aby nie ujawniać, czy konto istnieje. W panelu administratora można uzupełnić e-mail dla starszych kont. Po migracji ze starszej wersji konta uczniów bez `registration_completed_at` muszą przejść jednorazową aktywację, aby ustawić własny PIN i e-mail.

## 3. Publiczny serwer

Do działania dla całej szkoły potrzebny jest hosting, który uruchamia serwer Node.js i **zachowuje bazę między restartami i wdrożeniami**. Nie publikuj tej wersji jako samej statycznej strony — formularze i konta potrzebują działającego backendu.

Plik `render.yaml.example` jest przykładową konfiguracją dla Render, skonfigurowaną z trwałym dyskiem pod `/var/data`. Zmieniliśmy nazwę na `.example`, by przypadkowe wdrożenie nie utworzyło usługi ani kosztów. W tej konfiguracji usługa z trwałym dyskiem wymaga płatnego planu; zwykły dysk efemeryczny nie zachowa pliku SQLite po restarcie. Przed wdrożeniem sprawdź aktualne warunki hostingu:

- [Render: trwałe dyski](https://render.com/docs/disks)
- [Render: uruchamianie aplikacji webowych](https://render.com/docs/web-services)
- [Render: ceny](https://render.com/pricing)

### Kroki wdrożenia na Render

1. Umieść zawartość tego folderu w prywatnym repozytorium Git, do którego dostęp ma osoba odpowiedzialna za wdrożenie.
2. Dopiero po świadomym sprawdzeniu kosztów skopiuj `render.yaml.example` do `render.yaml`, a następnie połącz repozytorium z Blueprintem w Render.
3. Sprawdź wybrany plan i koszt trwałego dysku przed zatwierdzeniem. Plik bazy jest ustawiony na `/var/data/glos.sqlite`.
4. Po uruchomieniu otwórz terminal usługi i wykonaj `npm run setup-admin` dokładnie raz. Wprowadź unikalny kod i silny PIN administratora.
5. Sprawdź `https://adres-uslugi/api/health` — prawidłowa odpowiedź zawiera `ok: true`.
6. Zaloguj się, uruchom `npm run seed-test-student`, jeśli chcesz utworzyć konto testowe „Uczeń Testowy” (3B), a następnie przeprowadź testy akceptacyjne przed przekazaniem adresu uczniom.
7. Włącz kopie zapasowe bazy i ustal osobę, która będzie odpowiadać za utrzymanie serwera.

**Nie wprowadzaj prawdziwych danych uczniów przed zatwierdzeniem wdrożenia przez szkołę.** Administrator szkoły powinien zaakceptować sposób przetwarzania danych, zasady anonimowości, retencję, kopie zapasowe i procedurę odzyskiwania kont. To ważne, bo platforma przechowuje konta użytkowników, aktywność i opinie.

## 4. Podłączenie do głównej strony szkoły

Nie trzeba zmieniać ani przekierowywać całej strony szkoły. Najbezpieczniej dodać widoczny przycisk lub pozycję menu **Głos Uczniów** prowadzącą do publicznego adresu tej strony. Dzięki temu strona szkoły pozostaje bez zmian, a platforma działa pod osobnym adresem.

Przykład dla administratora strony (zastąp adres adresem po wdrożeniu):

```html
<a href="https://ADRES-PLATFORMY-PO-WDROZENIU" class="school-link">
  Głos Uczniów
</a>
```

Jeśli szkoła chce adres w swojej domenie, np. `glos.domena-szkoly.pl`, administrator domeny musi dodać rekord DNS, a hosting musi obsługiwać domenę i HTTPS. Nie znam adresu witryny ani ustawień DNS SLO7, więc nie podmieniam ich na zgadywany adres.

### Konfiguracja środowiska

1. Skopiuj `.env.example` do `.env` wyłącznie lokalnie.
2. Ustaw w hostingu losowy `APP_SECRET` (co najmniej 32 znaki). Nigdy nie commituj produkcyjnych sekretów.
3. `DB_PATH` musi wskazywać trwałe miejsce zapisu. Przy SQLite w kontenerze bez trwałego dysku dane mogą zniknąć po restarcie lub wdrożeniu.
4. Odzyskiwanie konta przez e-mail wymaga prawidłowego SMTP; przetestuj je na koncie testowym.
5. Konfiguracja kopii zapasowych nie jest potwierdzona samym kodem. Wykonaj kopię i test odtworzenia w oddzielnym środowisku.

## Konfiguracja pierwszego administratora na Renderze

Jeżeli baza jest pusta, aplikacja może utworzyć pierwsze konto administratora ze zmiennych środowiskowych. W Render → Environment dodaj:
- `BOOTSTRAP_ADMIN_CODE` — kod logowania (6–48 znaków: litery A–Z, cyfry i myślniki);
- `BOOTSTRAP_ADMIN_PIN` — PIN w postaci sekretnej zmiennej (6–12 cyfr);
- `BOOTSTRAP_ADMIN_EMAIL` — e-mail odzyskiwania;
- `BOOTSTRAP_ADMIN_NAME` — opcjonalnie, np. `Administrator SLO7`.

Przy starcie aplikacja hashuje PIN bcrypt i zapisuje w bazie wyłącznie hash. Nie zapisuje ani nie loguje PIN-u wprost. Zmienne `BOOTSTRAP_ADMIN_*` tworzą konto **wyłącznie wtedy, gdy w bazie nie ma administratora**; nie służą do resetowania istniejącego konta. Po potwierdzeniu utworzenia konta usuń `BOOTSTRAP_ADMIN_PIN` z Environment i zachowaj dane logowania w bezpiecznym miejscu. Nie wpisuj prawdziwych sekretów do repozytorium.

## 5. Ustawienia i dane

- `APP_SECRET` — długi, losowy sekret; w produkcji serwer odmawia startu bez prawidłowej wartości.
- `DB_PATH` — ścieżka do trwałego pliku bazy, domyślnie `./data/glos.sqlite` lokalnie.
- `PORT` — port przekazany przez hosting.
- odpowiedzi API mają nagłówek `Cache-Control: no-store`, a operacje zmieniające dane w produkcji muszą pochodzić z tej samej witryny.

Baza zawiera dane osobowe kont i historię działań. Ogranicz dostęp do panelu hostingowego, twórz kopie zapasowe i nie przechowuj sekretów w repozytorium.

## Co już sprawdzono w wersji 1.3

- składnia backendu, skryptu administratora i skryptu konta testowego;
- nowe pola e-mail, tabela jednorazowych tokenów resetu i migracja istniejącej bazy;
- walidacja przywracania PIN-u i kodu przez dopasowanie e-maila;
- składnia skryptu strony;
- schemat SQL uruchomiony na silniku SQLite w teście kontrolnym;
- brak przykładowych kodów i PIN-ów w interfejsie.

Nie wykonano jeszcze pełnego testu działającego serwera HTTP, bo w środowisku roboczym nie udało się pobrać zależności npm. Nie ma jeszcze publicznego wdrożenia ani skonfigurowanej domeny szkolnej. Te kroki wymagają dostępu do wybranego hostingu i zgody osoby odpowiedzialnej za stronę szkoły.
