> **Aktualny stan usług Render:** [docs/PROJECT_STATUS.md](PROJECT_STATUS.md), sekcja 1. Ten rejestr jest nadrzędny wobec wcześniejszych snapshotów w tym dokumencie. Korekta z 19.12.2026: log ostatniego deployu Render wskazuje `https://xn--gos-uczniw-obb35g.pl` jako primary URL głównej usługi; samodzielny test HTTP z przeglądarki nadal należy wykonać i zapisać.

# Środowiska Render — Głos Uczniów SLO7

**Stan audytu: 19.12.2026 po scaleniu PR #21.** Role usług poniżej wynikają z jednoznacznego przypisania Service ID przez właściciela. Nazwa, slug ani adres `onrender.com` nie nadpisują tego przypisania.

## Role docelowe

| Rola | Render Service ID | Adres kanoniczny zadeklarowany przez właściciela |
|---|---|---|
| PRODUCTION — główna strona | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl` |
| STAGING — środowisko testowe | `srv-dbdn91mq1p3s739708u0` | `https://glos-uczniow-slo7-demo.onrender.com` |

## PRODUCTION — usługa wskazana przez właściciela jako główna

- Service ID: `srv-dbrj47t6e07s73bsl96g`.
- Workspace: `My Workspace`; region Frankfurt.
- Nazwa/slug zwrócony przez Render: `glos-uczniow` / `glos-uczniow-staging`.
- Adres techniczny Render: `https://glos-uczniow-staging.onrender.com`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Gałąź: `feat/manual-pin-recovery`.
- Auto-deploy: wyłączony.
- Plan usługi: `0.5c-512mb`.
- Health check: `/api/health`.
- Ostatni potwierdzony live deployment: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Nazwy kluczy środowiskowych obejmują `DATABASE_URL`, `APP_BASE_URL`, `APP_SECRET` oraz ustawienia SMTP. Wartości sekretów nie były odczytywane.
- Log z 19.12.2026: `[smtp] verify failed: SMTP_AUTH_FAILED responseCode=535`. Dostawa wiadomości nie jest potwierdzona.
- Log ostatniego wdrożenia Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako primary URL głównej usługi (`+ 2 more domains`). Nie wykonano jednak niezależnego testu HTTP/HTTPS z przeglądarki ani ręcznej kontroli certyfikatu. Nie zmieniano domen ani DNS.

**Ocena:** usługa jest `live`, ale nie ma odbioru wydaniowego. Nie zmieniaj gałęzi, sluga, domen, sekretów ani bazy bez osobnego planu i zgody właściciela.

## STAGING — usługa wskazana przez właściciela jako testowa

- Service ID: `srv-dbdn91mq1p3s739708u0`.
- Nazwa/slug: `glos-uczniow-slo7-demo`.
- Adres techniczny: `https://glos-uczniow-slo7-demo.onrender.com`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Gałąź: `main`.
- Auto-deploy: włączony po commicie.
- Plan: `free`, jedna instancja, Frankfurt.
- Health check: brak skonfigurowanej ścieżki.
- Klucze środowiskowe obejmują `DB_PATH`, `NODE_ENV`, `APP_SECRET` oraz `BOOTSTRAP_ADMIN_CODE`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PIN` i `BOOTSTRAP_ADMIN_PIN_HASH`; nie ma `DATABASE_URL` ani skonfigurowanego transportu SMTP. Odczytano wyłącznie nazwy kluczy, nie ich wartości.
- Log startowy po wdrożeniu #21 potwierdził utworzenie początkowego konta administratora z konfiguracji usługi. Przed testami należy potwierdzić w panelu Render, że dane bootstrap administratora STAGING są odrębne od produkcyjnych; nie kopiować ani nie publikować ich wartości.
- Ostatni potwierdzony live deployment: `dep-dcjbnhbl550s73aa7e30`, commit `075c1e11c4b4fc81f461e49dc0fde2db65d117ac` (merge PR #21).

**Ocena:** wdrożenie techniczne po merge #21 jest `live`, ale nie jest odbiorem aplikacji ani architektury PostgreSQL. W kodzie `main` istnieje handler `GET /api/health`, lecz bezpośrednia odpowiedź endpointu nie została niezależnie potwierdzona i Render nie ma ustawionej ścieżki HTTP health check.

## PostgreSQL

W workspace znaleziono jedną instancję:

- ID: `dpg-dbrj0mtbedkc73dopnk0-a`.
- PostgreSQL 16, Frankfurt, status `available`.
- Plan: `0.1c-256mb`, dysk 1 GB.
- Zewnętrzna allowlista IP: pusta.
- Brak read replicas i High Availability.

Nie potwierdzono odrębnej instancji PostgreSQL dla STAGING ani bezpiecznego mapowania jednej instancji do środowisk. Odczytowe zapytanie przez Render MCP zostało zablokowane przez pustą allowlistę. Nie dodano żadnych adresów IP ani nie otwarto dostępu. Wartości `DATABASE_URL` nie odczytywano.

## Kontrole, których nie zaliczono

- Bezpośrednia odpowiedź HTTP `GET /api/health` nie została niezależnie potwierdzona.
- Nie wykonano świeżego eksportu logicznego z Render Recovery w tym audycie.
- Nie wykonano nowego odtworzenia świeżej kopii na odizolowanej bazie testowej.
- Nie potwierdzono dostarczenia wiadomości SMTP do kontrolowanej skrzynki.
- Nie wykonano manualnego testu Android/iPhone/PWA na aktualnym kandydacie.
- Nie wykonano odbioru migracji PostgreSQL i uprawnień na rzeczywistym STAGING.

Historyczny lokalny test odtworzenia archiwum z 21.11.2026, zakończony 19/19 tabelami, nie jest dowodem wykonania świeżej kopii ani aktualnego testu odtworzenia.

## Warunki przed dalszą konfiguracją

1. Wykonać zewnętrzny test HTTPS domeny `xn--gos-uczniw-obb35g.pl` oraz `GET /api/health`; log Render wskazuje tę domenę jako primary URL, ale to nie zastępuje niezależnego testu hosta i certyfikatu.
2. Zapewnić odizolowaną bazę PostgreSQL dla STAGING albo zatwierdzić równoważny bezpieczny sposób izolacji; nie podłączać STAGING do jedynej bazy bez potwierdzenia separacji.
3. Potwierdzić mapowanie produkcyjnego `DATABASE_URL` bez odczytywania ani publikowania jego wartości.
4. Przełączyć STAGING na zaakceptowaną gałąź PostgreSQL dopiero po potwierdzeniu izolacji bazy i ścieżki wycofania.
5. Naprawić SMTP i przetestować odzyskiwanie PIN-u na fikcyjnym koncie oraz kontrolowanej skrzynce.
6. Wykonać świeży backup i test odtworzenia na oddzielnej bazie.

## Operacje zabronione bez odrębnej zgody

Nie zmieniać DNS ani domen, nie przełączać produkcji na inną gałąź, nie zmieniać sekretów, nie usuwać usług lub baz, nie wykonywać migracji destrukcyjnych i nie kopiować prawdziwych danych na STAGING.


## Dodatkowa usługa preview PR #23

- Service ID: `srv-dcjd2v8u01pc73c26ck0`; nazwa: `glos-uczniow-pr23-preview`.
- URL techniczny: `https://glos-uczniow-pr23-preview.onrender.com`.
- Gałąź: `integrate/council-permissions-pin-recovery-2026-12-19`; ostatni sprawdzony commit: `086ed540d0f44ebbd3461c2c8f1bed0850c4d919`.
- Plan: Free; runtime Docker; region Frankfurt; health check `/api/health`; deploy status: `live`.
- Konfiguracja wskazuje `DB_PATH` (SQLite); nie ma `DATABASE_URL`, SMTP ani sekretów produkcyjnych.
- Jest to krótkotrwałe preview do testów interfejsu i syntetycznych kont. Nie zastępuje formalnego STAGING PostgreSQL; dane na Free/SQLite są nietrwałe i nie wolno wprowadzać tu prawdziwych danych uczniów.

## Aktualizacja PRODUCTION — kontrola 19.12.2026

- Gałąź GitHub `feat/manual-pin-recovery` ma obecnie HEAD `87945fa2e0e1187afb3c13518db1908abfdb3c29`.
- Usługa PRODUCTION nadal obsługuje ostatni deploy `dep-dcj8o53l550s73c29vpg` z commitem `00c78bfdeb11525ea1d02a1462d2543523c56e5a`; auto-deploy jest wyłączony.
- Porównanie HEAD gałęzi z live commitem: 6 commitów ahead, ale jedyna różnica w plikach to 4 dodatnie linie w `.github/workflows/postgres-integration.yml`. Nie zmieniono kodu runtime — brak potrzeby wymuszonego deployu wyłącznie dla tej zmiany CI.
- Ostatni start aplikacji potwierdził `[recovery.mail] configured: yes`, ale SMTP verification i kolejka nadal raportują `SMTP_AUTH_FAILED` / odpowiedź 535. Dostawa e-maila jest niepotwierdzona.
- Log ostatniego deployu Render wskazał `https://xn--gos-uczniw-obb35g.pl` jako primary URL (`+ 2 more domains`). Nadal brak niezależnego testu HTTP/HTTPS i potwierdzenia certyfikatu z przeglądarki; nie zmieniano ustawień domeny.
