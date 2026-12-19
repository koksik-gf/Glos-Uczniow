# Środowiska Render — Głos Uczniów SLO7

**Stan audytu: 19.12.2026.** Role usług poniżej wynikają z jednoznacznego przypisania Service ID przez właściciela. Nazwa, slug ani adres `onrender.com` nie nadpisują tego przypisania.

## Role docelowe

| Rola | Render Service ID | Adres kanoniczny zadeklarowany przez właściciela |
|---|---|---|
| PRODUCTION — główna strona | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl` |
| STAGING — środowisko testowe | `srv-dbdn91mq1p3s739708u0` | adres techniczny Render; domena testowa niepotwierdzona |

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
- Render nie potwierdził w metadanych mapowania domeny niestandardowej. Nie zmieniano domen ani DNS.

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
- Klucze środowiskowe obejmują `DB_PATH`, `NODE_ENV` i `APP_SECRET`; nie ma `DATABASE_URL` ani skonfigurowanego transportu SMTP.
- Ostatni potwierdzony live deployment: `dep-dc5k7smtlv9c739gmn1g`, commit `d1ded4601d279c6f64cc034c12955d5201540806`.

**Ocena:** ta usługa nie testuje architektury PostgreSQL z kandydata wydania. Nie podłączaj jej do produkcyjnej bazy i nie kopiuj do niej danych uczniów. Nie wdrażaj tam kodu wymagającego PostgreSQL przed zapewnieniem izolowanej bazy testowej.

## PostgreSQL

W workspace znaleziono jedną instancję:

- ID: `dpg-dbrj0mtbedkc73dopnk0-a`.
- PostgreSQL 16, Frankfurt, status `available`.
- Plan: `0.1c-256mb`, dysk 1 GB.
- Zewnętrzna allowlista IP: pusta.
- Brak read replicas i High Availability.

Nie potwierdzono odrębnej instancji PostgreSQL dla STAGING. Odczytowe zapytanie przez Render MCP zostało zablokowane przez pustą allowlistę. Nie dodano żadnych adresów IP ani nie otwarto dostępu. Wartość `DATABASE_URL` nie była odczytywana, więc dokładne mapowanie usługi do instancji pozostaje niepotwierdzone.

## Kontrole, których nie zaliczono

- Bezpośrednia odpowiedź HTTP `GET /api/health` nie została niezależnie potwierdzona.
- Nie wykonano świeżego eksportu logicznego z Render Recovery w tym audycie.
- Nie wykonano nowego odtworzenia świeżej kopii na odizolowanej bazie testowej.
- Nie potwierdzono dostarczenia wiadomości SMTP do kontrolowanej skrzynki.
- Nie wykonano manualnego testu Android/iPhone/PWA na aktualnym kandydacie.

Historyczny lokalny test odtworzenia archiwum z 21.11.2026, zakończony 19/19 tabelami, nie jest dowodem wykonania świeżej kopii ani aktualnego testu odtworzenia.

## Warunki przed dalszą konfiguracją

1. Potwierdzić w Render, że domena `xn--gos-uczniw-obb35g.pl` jest przypisana do usługi PRODUCTION wskazanej przez właściciela.
2. Zapewnić osobną, odizolowaną bazę PostgreSQL dla STAGING albo zatwierdzić równoważne bezpieczne środowisko testowe.
3. Potwierdzić mapowanie produkcyjnego `DATABASE_URL` bez odczytywania ani publikowania jego wartości.
4. Przełączyć STAGING na zaakceptowaną gałąź PostgreSQL dopiero po potwierdzeniu izolacji bazy i ścieżki wycofania.
5. Ustalić, czy nazwa/slug techniczny głównej usługi może zostać zmieniony. Do tego czasu pozostawić bez zmian.

## Operacje zabronione bez odrębnej zgody

Nie zmieniać DNS ani domen, nie przełączać produkcji na inną gałąź, nie zmieniać sekretów, nie usuwać usług lub baz, nie wykonywać migracji destrukcyjnych i nie kopiować prawdziwych danych na STAGING.
