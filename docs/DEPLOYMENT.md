> **Aktualna procedura wydania i blokady produkcyjne:** [docs/PROJECT_STATUS.md](PROJECT_STATUS.md), sekcje 1, 3, 4, 6 i 7. Poniższe snapshoty są historią audytową; nie uruchamiaj wdrożenia na podstawie starszych commitów lub tabel, jeżeli kanoniczny rejestr podaje nowszy stan.

# Proces wdrożeń — Głos Uczniów SLO7

## Docelowa kolejność wydania

1. Zmiana trafia do PR na `staging` (bezpośrednio lub przez kontrolowaną zależność stacked PR).
2. CI musi zakończyć się sukcesem dla aktualnego HEAD.
3. Niezależny recenzent sprawdza kod, testy, zakres danych, migracje i dokumentację.
4. Zmiany zostają zintegrowane do GitHub `staging`.
5. Render STAGING wdraża wyłącznie zaakceptowany commit przeznaczony do testów i używa odizolowanej bazy z fikcyjnymi danymi.
6. Wykonaj smoke test: `GET /api/health`, logowanie kont testowych, role, ankiety, wydarzenia, zapisy, archiwum, odzyskiwanie PIN-u z kontrolowaną skrzynką oraz kontrolę logów.
7. Właściciel akceptuje kandydata do wydania.
8. Otwórz PR `staging → main`; po zatwierdzeniu wykonaj kontrolowane wdrożenie PRODUCTION.
9. Po wdrożeniu sprawdź status, health check, logi błędów i podstawowe zachowanie strony.

## Reguły PRODUCTION

- Auto-deploy głównej usługi ma pozostać wyłączony.
- Nie wywołuj deploymentu produkcji z PR ani z audytu infrastruktury.
- Przed wdrożeniem potwierdź service ID, commit, mapowanie bazy PostgreSQL, domenę, świeżą kopię zapasową i plan wycofania.
- Rollback kodu nie cofa zmian bazy ani efektów zewnętrznych; migracje muszą być addytywne i kompatybilne wstecz.
- Nigdy nie pokazuj wartości sekretów w logach, opisach PR ani dokumentacji.
- STAGING musi mieć odrębną bazę testową i wyłącznie fikcyjne dane.

## Stan kontrolny Render — 20.12.2026 po przygotowaniu testowego środowiska PR #7

### PRODUCTION — `srv-dbrj47t6e07s73bsl96g`

- Live deployment: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Gałąź `feat/manual-pin-recovery`; auto-deploy wyłączony.
- Health check skonfigurowany jako `/api/health`.
- Log z 19.12: `SMTP_AUTH_FAILED`, kod 535.
- Nie potwierdzono rzeczywistego odbioru e-maila ani bezpośredniego żądania HTTP /api/health.
- Po scaleniu PR #21 nie uruchomiono wdrożenia PRODUCTION.

### STAGING — `srv-dbdn91mq1p3s739708u0`

- Live deployment: `dep-dcjbnhbl550s73aa7e30`, commit `075c1e11c4b4fc81f461e49dc0fde2db65d117ac` (merge PR #21).
- Gałąź `main`; auto-deploy po commicie.
- Plan Free; nie ma health checka.
- Używa `DB_PATH` (SQLite), nie `DATABASE_URL` (PostgreSQL).
- Stara usługa STAGING nadal używa SQLite. Osobną testową bazę PostgreSQL PR #7 opisano w sekcji poniżej; nie jest ona podłączona do starej usługi STAGING.
- GitHub Actions dla scalonego commita #21: Project checks i admin bootstrap — success.
- Log startowy potwierdza utworzenie początkowego administratora z konfiguracji STAGING; wartości poświadczeń nie były odczytywane. Przed testami potwierdź, że bootstrap STAGING używa danych odrębnych od produkcyjnych.
- Bieżące logi błędów po deployu nie wykazały wpisów; bezpośredni HTTP smoke test nie został potwierdzony.

### Tymczasowe środowisko akceptacyjne PR #7

- Web service: `srv-dcjtboeq1p3s738aio1g`; URL `https://glos-uczniow-pr7-staging-app-5fzp.onrender.com`.
- Branch: `feat/postgres-backend-migration`; plan Free; Frankfurt; auto-deploy OFF; health check `/api/health`.
- Live deploy: `dep-dcjtbove40os73ethu6g`, commit `56b2221f1542ebc0fd29a1692e5987224c83fa26`.
- Oddzielna baza: `dpg-dcjsv3dbedkc738pgnvg-a`, PostgreSQL 16, Free; expiry `2027-01-19`; brak backupów.
- Logi potwierdzają start aplikacji i utworzenie syntetycznego administratora. Recovery e-mail nie jest skonfigurowany. Bezpośredni ręczny GET `/api/health` i logowanie w przeglądarce nie zostały jeszcze potwierdzone.

### Decyzja wdrożeniowa

Po scaleniu PR #21 stara usługa STAGING nadal jest SQLite. Nowe środowisko PR #7 jest oddzielne i używa osobnej bazy PostgreSQL; produkcja, domeny, sekrety i produkcyjna baza nie zostały zmienione.

Nie podłączaj starej usługi STAGING do produkcyjnej bazy. Nie wdrażaj PR #7 na PRODUCTION. Tymczasowego środowiska Free używaj tylko do danych syntetycznych i ręcznego odbioru; nie jest ono docelowym trwałym STAGING dla szkoły.

## Weryfikacja wdrożenia

Render deploy jest asynchroniczny. Za zakończony odbiór uznawaj go dopiero wtedy, gdy:
- status deploymentu to `live`;
- `/api/health` zwraca prawidłowy status;
- aplikacja obsługuje testowe żądania na właściwej bazie;
- testy ról, zapisów, ankiet, wydarzeń i odzyskiwania PIN-u przechodzą;
- po deployu nie pojawiają się nowe krytyczne błędy w logach.


## Aktualny stan kontrolny — 19.12.2026 (wieczór)

### PRODUCTION
- Usługa `srv-dbrj47t6e07s73bsl96g` jest aktywna; ostatni live deploy to `dep-dcj8o53l550s73c29vpg` / commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Gałąź `feat/manual-pin-recovery` ma HEAD `87945fa2e0e1187afb3c13518db1908abfdb3c29`; jest 6 commitów przed wdrożonym SHA, ale porównanie wykazało tylko zmianę workflow CI (4 linie w `.github/workflows/postgres-integration.yml`). Kod aplikacji nie różni się — nie uruchamiać deployu tylko w celu aktualizacji tego pliku.
- Auto-deploy nadal wyłączony. Pozostawienie tej kontroli ręcznej jest celowe.
- SMTP jest skonfigurowane na poziomie obecności zmiennych, ale aplikacja nadal raportuje `SMTP_AUTH_FAILED` / 535. Nie uznawaj odzyskiwania PIN-u przez e-mail za odebrane, dopóki kontrolowana skrzynka nie otrzyma wiadomości i test jednorazowego PIN-u nie przejdzie.
- Podczas wygaszania poprzedniej instancji po deployu 19.12 logi zawierały `npm error signal SIGTERM`. PR #23 zawiera poprawkę uruchamiania Node bez pośredniego procesu npm oraz test czystego zamknięcia; poprawka pozostaje w nie scalonym PR i nie jest jeszcze częścią produkcji.
- Log ostatniego deployu Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako primary URL (`+ 2 more domains`). To potwierdza wpis w logu deployu, ale nie niezależny test HTTP/HTTPS hosta ani certyfikatu; wykonaj smoke test przeglądarkowy przed odbiorem domeny.

### PR #23 — preview i granice odbioru
- CI PR i push dla `086ed540d0f44ebbd3461c2c8f1bed0850c4d919` zakończone sukcesem: 38/38 testów, 0 failures, 0 skipped, audit bez wykrytych podatności, Docker build success.
- Preview `srv-dcjd2v8u01pc73c26ck0` jest live, ale na Free + SQLite (`DB_PATH`), bez `DATABASE_URL` i SMTP. Służy wyłącznie do syntetycznych testów; nie jest docelowym STAGING PostgreSQL ani miejscem na rzeczywiste dane.
- PR #23 pozostaje Draft. Przed merge wymagane są niezależne review oraz smoke test administratora, członka Samorządu i ucznia. CI nie potwierdza jeszcze ręcznego odbioru na Render.

### Zasada przed kolejnym wdrożeniem
Nie zmieniaj gałęzi usługi głównej, nie włączaj auto-deploy, nie przełączaj bazy i nie wdrażaj PR #7/#23 na PRODUCTION jako skrótu do testów. Najpierw należy przygotować odizolowane STAGING PostgreSQL, potwierdzić SMTP, backup/restore, domenę oraz odbiór przeglądarkowy.
