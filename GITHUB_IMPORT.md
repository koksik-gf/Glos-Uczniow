# Informacje o imporcie do GitHub

To jest paczka źródłowa aplikacji Głos Uczniów SLO7 web v1.3.0, przygotowana do dodania do osobnego repozytorium GitHub.

- Repozytorium docelowe: **prywatne** (projekt dotyczy środowiska szkolnego).
- Pakiet nie zawiera pliku `.env`, bazy SQLite produkcyjnej ani kont uczniów z rzeczywistej instancji.
- Przykładowe konto testowe zostało uogólnione do „Uczeń Testowy”.
- `render.yaml` ma celowo nazwę `render.yaml.example`: przykładowa konfiguracja używa planu Starter i trwałego dysku, co może generować opłaty. Nie aktywowano żadnego nowego wdrożenia.
- Istniejąca usługa Render nie została zmieniona.
- Kontrola `npm run check` zakończyła się pomyślnie 19.10.2026.

Po utworzeniu prywatnego repozytorium dodaj **zawartość** archiwum (pliki i folder `scripts/` oraz `public/`), a nie samo ZIP jako jedyny plik repozytorium. Nie publikuj sekretów, plików `.env`, danych uczniów ani produkcyjnej bazy.
