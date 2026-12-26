# Render — mapa środowisk i bezpieczeństwo konfiguracji

**Data weryfikacji:** 26.12.2026  
**Cel:** zapobiec przypadkowemu podłączeniu środowiska testowego do usługi lub bazy produkcyjnej.

## Zweryfikowane środowiska

| Rola | Usługa | Gałąź | Konfiguracja |
|---|---|---|---|
| PRODUKCJA (rola potwierdzona przez właściciela) | `glos-uczniow` — `srv-dbrj47t6e07s73bsl96g` | `feat/manual-pin-recovery` | Plan `0.5c-512mb`, Frankfurt, auto-deploy OFF, health check `/api/health`; URL techniczny `https://glos-uczniow-staging.onrender.com`. Właściciel wskazuje domenę kanoniczną `https://xn--gos-uczniw-obb35g.pl`; przypięcia domeny nie potwierdzono w metadanych tego odczytu. |
| TEST PR #7 | `glos-uczniow-pr7-staging-app-5fzp` — `srv-dcjtboeq1p3s738aio1g` | `feat/postgres-backend-migration` | Plan Free, Frankfurt, auto-deploy OFF, health check `/api/health`; URL `https://glos-uczniow-pr7-staging-app-5fzp.onrender.com`. Wyłącznie dane syntetyczne. |
| LEGACY / DEMO | `glos-uczniow-slo7-demo` — `srv-dbdn91mq1p3s739708u0` | `main` | Plan Free, SQLite; nie jest środowiskiem odbioru migracji PostgreSQL. |
| PREVIEW PR #23 | `srv-dcjd2v8u01pc73c26ck0` | `integrate/council-permissions-pin-recovery-2026-12-19` | Plan Free + SQLite; wyłącznie testy syntetyczne/UI. |

## Zweryfikowane bazy PostgreSQL

W workspace istnieją obecnie **dwie** instancje PostgreSQL 16 w regionie Frankfurt:

| Rola | Render DB ID | Nazwa bazy | Plan / stan |
|---|---|---|---|
| GŁÓWNA / PRODUKCJA | `dpg-dbrj0mtbedkc73dopnk0-a` | `glos_uczniow` | `0.1c-256mb`, 1 GB, available |
| TEST PR #7 | `dpg-dcjsv3dbedkc738pgnvg-a` | `glos_uczniow_pr7_staging_test` | Free, available, wygasa 19.01.2027, bez backupów |

Baza PR #7 jest tymczasowa i przeznaczona wyłącznie do danych syntetycznych. Nie jest trwałym STAGING ani miejscem przechowywania danych uczniów. Nie podłączaj do niej produkcyjnego serwisu.

## Zasady bezpieczeństwa

1. Przed każdą zmianą potwierdź service ID i DB ID; nie polegaj wyłącznie na nazwach/slugs.
2. Nigdy nie kieruj testów, preview ani seedów do `dpg-dbrj0mtbedkc73dopnk0-a` ani do produkcyjnego `DATABASE_URL`.
3. Dla testów używaj wyłącznie syntetycznych kont. Nie kopiuj danych uczniów do testowego Render.
4. Skrypt `npm run seed-test-student` przy połączeniu PostgreSQL wymaga łącznie: dokładnej nazwy bazy `glos_uczniow_pr7_staging_test`, `NODE_ENV=test` oraz `GLOS_TEST_DATABASE_HOST` równego hostowi z testowego `DATABASE_URL`. Host należy odczytać z konfiguracji testowej bazy i ustawić jako nie-sekretną zmienną środowiskową wyłącznie w lokalnym procesie uruchamiającym skrypt. Skrypt jest przeznaczony do kontrolowanego uruchomienia lokalnego z `NODE_ENV=test`; nie uruchamiaj go w usłudze Render, gdzie `NODE_ENV=production`. Brak lub niezgodność hosta oznacza odmowę działania. Nie zmieniaj `NODE_ENV` usługi Render w celu obejścia tej blokady.
5. Nie ujawniaj ani nie loguj wartości `DATABASE_URL`, haseł ani innych sekretów.
6. Preferuj Internal Database URL dla usług w tym samym workspace i regionie. Dla połączeń zewnętrznych wymagaj TLS.
7. Nie dodawaj publicznych wpisów allowlist typu `0.0.0.0/0` do baz danych.
8. Nie twórz kolejnej płatnej bazy STAGING bez osobnej decyzji właściciela; główny płatny PostgreSQL już istnieje.
9. Przed aktywnym Blueprint sync wymagane są odizolowana baza testowa, unikalna nazwa usługi i przegląd planu sync. Nie zatwierdzaj nieprzejrzanego planu.

## Granice weryfikacji 26.12.2026

Odczytano metadane obu usług, obu instancji PostgreSQL, nazwy zmiennych środowiskowych usługi testowej i historię jej deployów. Najnowszy testowy deploy `dep-dcnpim59fdbs73eni75g` jest LIVE na commit `7dfacd164379dbba88872aae478100d58774e0e2`. Auto-deploy testowej i produkcyjnej usługi pozostaje OFF.

Nie odczytywano wartości sekretów, nie łączono się z bazami, nie zmieniano konfiguracji usług, DNS, domen, allowlist, planów ani danych. Nie wykonano deployu produkcyjnego.

**Status:** mapa środowisk zaktualizowana; produkcja pozostaje poza zakresem PR #7. Świeży backup/restore i niezależne formalne review nadal wymagają osobnego dowodu.
