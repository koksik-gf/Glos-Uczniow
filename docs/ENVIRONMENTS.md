# Środowiska Render — Głos Uczniów SLO7

**Właściciel określił role usług 19.12.2026.** Ten dokument rozdziela role docelowe od faktycznej konfiguracji odczytanej z Render. Nie wolno uznawać samej nazwy usługi ani adresu `onrender.com` za dowód roli.

## Role docelowe

| Rola | Service ID | Kanoniczny adres |
|---|---|---|
| PRODUCTION — główna strona | `srv-dbrj47t6e07s73bsl96g` | `https://xn--gos-uczniw-obb35g.pl` |
| STAGING — testy | `srv-dbdn91mq1p3s739708u0` | techniczny adres Render; domena testowa do potwierdzenia |

ID usług i role powyżej są decyzją właściciela projektu. Nie zmieniaj ich na podstawie nazw slugów.

## Stan faktyczny odczytany 19.12.2026

### PRODUCTION — usługa wskazana przez właściciela jako główna

- Service ID: `srv-dbrj47t6e07s73bsl96g`
- Workspace Render: `My Workspace`, region Frankfurt.
- Nazwa/slug techniczny: `glos-uczniow` / `glos-uczniow-staging`.
- Adres techniczny zwracany przez Render: `https://glos-uczniow-staging.onrender.com`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Aktualna gałąź: `feat/manual-pin-recovery`.
- Auto-deploy: wyłączony (`off`).
- Plan usługi: `0.5c-512mb`, jedna instancja.
- Health check: `/api/health`.
- Ostatni live deploy w chwili audytu: `dep-dcj8o53l550s73c29vpg`, commit `00c78bfdeb11525ea1d02a1462d2543523c56e5a`.
- Klucze zmiennych środowiskowych obejmują m.in. `DATABASE_URL`, `APP_BASE_URL`, `APP_SECRET` i konfigurację SMTP. Wartości nie są dokumentowane.
- Logi z 19.12 potwierdzają start serwera i kolejki SMTP, ale kontrola SMTP zwraca `SMTP_AUTH_FAILED` / kod 535. Rzeczywista dostawa e-maila nie jest potwierdzona.
- Render nie zwrócił w metadanych potwierdzenia przypięcia domeny niestandardowej. Domeny i DNS nie były zmieniane.

**Wniosek:** usługa działa, ale techniczne oznaczenia wskazują na staging. Nie zmieniaj gałęzi, sluga, domen ani konfiguracji bazy bez osobnego planu i potwierdzenia routingu.

### STAGING — usługa wskazana przez właściciela jako testowa

- Service ID: `srv-dbdn91mq1p3s739708u0`.
- Nazwa/slug: `glos-uczniow-slo7-demo`.
- Repozytorium: `koksik-gf/Glos-Uczniow`.
- Aktualna gałąź: `main`.
- Auto-deploy: włączony po commicie.
- Plan: `free`, jedna instancja, Frankfurt.
- Health check: brak skonfigurowanej ścieżki.
- Klucze zmiennych środowiskowych obejmują `DB_PATH`, `NODE_ENV` i `APP_SECRET`; nie ma klucza `DATABASE_URL`.
- Ostatni live deploy odczytany w audycie: `dep-dc5k7smtlv9c739gmn1g`, commit `d1ded4601d279c6f64cc034c12955d5201540806`.

**Wniosek:** obecna konfiguracja nie spełnia docelowej roli izolowanego STAGING na PostgreSQL. Nie podłączaj tej usługi do bazy produkcyjnej ani nie kopiuj do niej danych uczniów.

### PostgreSQL

W workspace `My Workspace` znaleziono jedną instancję PostgreSQL:

- ID: `dpg-dbrj0mtbedkc73dopnk0-a`.
- PostgreSQL 16, Frankfurt, status `available`.
- Plan: `0.1c-256mb`, dysk 1 GB.
- Nazwa logiczna: `glos_uczniow`.
- Allowlista zewnętrznych adresów IP jest pusta.

Nie znaleziono odrębnej instancji PostgreSQL dla STAGING. Nie udało się potwierdzić dokładnego mapowania `DATABASE_URL` z usługi web do tej instancji — wartości sekretów nie były odczytywane. Zewnętrzny konektor SQL był blokowany przez pustą allowlistę; nie dodano adresów ani nie otwarto dostępu.

## Warunki przed dalszą konfiguracją

1. Potwierdzić w Render, że domena `xn--gos-uczniw-obb35g.pl` jest przypisana do usługi PRODUCTION wskazanej przez właściciela.
2. Ustalić osobną bazę PostgreSQL dla STAGING albo zatwierdzić inne odizolowane rozwiązanie testowe.
3. Potwierdzić powiązanie produkcyjnego `DATABASE_URL` z właściwą bazą bez ujawniania wartości sekretu.
4. Przełączyć STAGING na gałąź `staging` dopiero wtedy, gdy gałąź zawiera kod zgodny z PostgreSQL i po potwierdzeniu izolacji bazy.
5. Ustalić, czy nazwa/slug techniczny głównej usługi może zostać bezpiecznie zmieniony. Do tego czasu pozostawić bez zmian.

## Operacje zabronione bez odrębnej zgody

Nie zmieniać DNS ani domen, nie przełączać produkcji na inną gałąź, nie zmieniać sekretów, nie usuwać usług lub baz, nie wykonywać migracji destrukcyjnych i nie kopiować prawdziwych danych na STAGING.
