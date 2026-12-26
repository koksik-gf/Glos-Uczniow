# ADR-001: Istniejący płatny PostgreSQL Render jest główną bazą Głosu Uczniów

- **Status:** ACCEPTED — decyzja właściciela projektu
- **Data:** 23.12.2026
- **Zakres:** wybór i zapewnienie głównej, trwałej instancji PostgreSQL

## Kontekst

Właściciel projektu wyjaśnił, że wcześniej wykupił i opłaca Render PostgreSQL specjalnie dla Głosu Uczniów. Serwer od początku miał być głównym i docelowym środowiskiem danych aplikacji. W bieżącym workspace Render `My Workspace` istnieje następująca instancja:

| Parametr | Wartość |
|---|---|
| Render Postgres ID | `dpg-dbrj0mtbedkc73dopnk0-a` |
| Nazwa Render | `glos-uczniów` |
| Nazwa bazy | `glos_uczniow` |
| Wersja | PostgreSQL 16 |
| Region | Frankfurt |
| Plan | `0.1c-256mb` |
| Dysk | 1 GB |
| Status | `available` |
| Workspace | `My Workspace` |

Główna usługa aplikacji wskazana przez właściciela to Render Service `srv-dbrj47t6e07s73bsl96g`, z adresem uczniowskim `https://xn--gos-uczniw-obb35g.pl/`.

## Decyzja

1. Istniejąca instancja `dpg-dbrj0mtbedkc73dopnk0-a` jest główną, trwałą bazą danych projektu i pozostaje zasobem, na którym opiera się główna aplikacja.
2. Nie kupujemy ani nie tworzymy kolejnej płatnej instancji PostgreSQL tylko po to, aby spełnić wcześniejszy punkt „trwały PostgreSQL STAGING”.
3. Etap „zapewnienie trwałego głównego serwera PostgreSQL” uznaje się za **ZAMKNIĘTY**. Wymóg osobnej, trwałej bazy STAGING uznaje się za **NIE DOTYCZY / NIE WYMAGANY** w aktualnym modelu projektu.
4. Darmowa baza PR #7 `dpg-dcjsv3dbedkc738pgnvg-a` i testowa usługa `srv-dcjtboeq1p3s738aio1g` pozostają osobnym, tymczasowym środowiskiem na dane syntetyczne, bez danych uczniów.
5. CI i testy migracji mają używać odizolowanego PostgreSQL CI lub tymczasowej bazy testowej. Nie wolno używać głównej bazy do testów destrukcyjnych, resetów, testów migracji, seedingów ani preview.

## Ograniczenia i dowody

- Odczyt Render z 23.12.2026 potwierdził instancję, workspace, plan, wersję, rozmiar dysku i status.
- Metryki Render dla bazy wykazały aktywne połączenia w zakresie 2–3 w badanym oknie; potwierdzają używanie zasobu, ale nie identyfikują aplikacji-klienta.
- Próba SQL przez zewnętrzne narzędzie diagnostyczne została zablokowana przez pustą allowlistę IP. Allowlista pozostała niezmieniona; nie otwierano publicznego dostępu.
- Nie odczytywano wartości sekretu `DATABASE_URL`, nie modyfikowano konfiguracji usług ani danych. Dlatego ta decyzja określa kanoniczną rolę instancji, ale nie stanowi niezależnego audytu rzeczywistego mapowania runtime `DATABASE_URL`.
- Nie wykonano nowego backupu ani odtworzenia. To osobny, nadal otwarty etap.

## Konsekwencje

- Nie ponosimy dodatkowego kosztu kolejnej płatnej bazy.
- Nie przenosimy danych ani nie zmieniamy konfiguracji produkcji w ramach tej decyzji.
- Stare wpisy wymagające utworzenia osobnej płatnej bazy STAGING są historyczne i ustępują tej decyzji.
- Niezależne review PR #7, kontrolowany test syntetyczny, świeży backup i test restore pozostają odrębnymi warunkami wydania.
