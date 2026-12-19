# Render — mapa środowisk i bezpieczeństwo konfiguracji

**Data weryfikacji:** 19.12.2026  
**Cel:** zapobiec przypadkowemu podłączeniu środowiska testowego do usługi lub bazy produkcyjnej.

## Zweryfikowane środowiska

| Rola | Usługa | Gałąź | Konfiguracja |
|---|---|---|---|
| Produkcja (tak oznaczył ją właściciel projektu) | `glos-uczniow-staging` — `srv-dbrj47t6e07s73bsl96g` | `feat/manual-pin-recovery` | Plan `0.5c-512mb`, Frankfurt, auto-deploy wyłączony, health check `/api/health`. Właściciel wskazuje domenę kanoniczną `https://xn--gos-uczniw-obb35g.pl`; przypięcie domeny nie zostało potwierdzone w odczytanych metadanych Render. |
| STAGING / DEMO | `glos-uczniow-slo7-demo` — `srv-dbdn91mq1p3s739708u0` | `main` | Plan Free, SQLite, auto-deploy włączony. To środowisko nie ma obecnie osobnej bazy PostgreSQL. |

W workspace istnieje jedna instancja PostgreSQL: `dpg-dbrj0mtbedkc73dopnk0-a`, baza `glos_uczniow`, PostgreSQL 16, Frankfurt. Jest traktowana jako baza produkcyjna. Zewnętrzna allowlista IP jest pusta; zapytanie audytowe z Render MCP zostało zablokowane. Nie poszerzano allowlisty ani nie odczytywano connection string.

## Dlaczego usunięto root `render.yaml`

Poprzedni plik `render.yaml` opisywał usługę o nazwie `glos-uczniow-staging` jako środowisko STAGING i wskazywał bazę `glos-uczniow` przez `fromDatabase`. To nie odpowiada aktualnemu mapowaniu: usługa o tym slugu jest produkcją, a wskazana baza jest jedyną bazą PostgreSQL w workspace.

Aby nie pozostawić niebezpiecznej deklaracji infrastruktury, root `render.yaml` został usunięty z gałęzi migracyjnej i gałęzi integracyjnej. Ta zmiana dotyczy wyłącznie repozytorium GitHub; nie wykonano Blueprint sync, nie zmieniono usług, domen, sekretów ani baz. W odczycie Render nie pojawił się żaden zatwierdzony Blueprint. Nie planowano ani nie zatwierdzano żadnego Blueprint sync.

Plik `render.yaml.example` pozostaje przykładem i wymaga oddzielnej, nowej bazy testowej przed zastosowaniem.

## Reguły dla kolejnych wdrożeń

1. Nie nazywaj usługi testową tylko na podstawie jej technicznego sluga. Przed zmianą potwierdź service ID i środowisko z właścicielem.
2. Nigdy nie kieruj STAGING, preview ani testów automatycznych do `dpg-dbrj0mtbedkc73dopnk0-a` lub `DATABASE_URL` produkcji.
3. Dla testów funkcjonalnych używaj syntetycznych kont. Nie kopiuj danych uczniów na STAGING.
4. Przed przygotowaniem aktywnego Blueprintu wymagane są osobna, odizolowana baza testowa, unikalna nazwa usługi i sprawdzony plan sync. Zmiany infrastruktury wymagają osobnego przeglądu planu przed zatwierdzeniem.
5. Nie dodawaj adresów `0.0.0.0/0` ani publicznego dostępu do bazy. Nie przechowuj connection stringów ani sekretów w repozytorium.

**Status:** konfiguracja produkcyjna pozostaje niezmieniona; bezpieczne środowisko PostgreSQL STAGING wymaga osobnego provisioningu i odbioru.
