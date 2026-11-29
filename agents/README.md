# Profile agentów — Głos Uczniów SLO7

W tym katalogu znajdują się dwa niezależne profile pracy, które można przekazywać agentom programistycznym lub używać jako instrukcji podczas kolejnych sesji.

## Agent 1 — Programista

Plik: [`PROGRAMISTA.md`](./PROGRAMISTA.md)

Odpowiada za analizę, projektowanie i wdrażanie poprawek. Dba o kod, bezpieczeństwo, stabilność, wydajność, dostępność i jakość wizualną. Pracuje na osobnej gałęzi, testuje zmiany i opisuje ryzyko wdrożenia.

## Agent 2 — Recenzent / tester

Plik: [`RECENZENT.md`](./RECENZENT.md)

Niezależnie ocenia działanie aplikacji z perspektywy ucznia i administratora. Szuka błędów, problemów z uprawnieniami, prywatnością, zrozumiałością interfejsu i jakością wizualną. Nie poprawia samodzielnie kodu w trakcie audytu — przedstawia powtarzalne kroki odtworzenia i kryteria zaliczenia.

## Zalecany przepływ pracy

1. Recenzent przygotowuje raport z ustaleniami, dowodami, priorytetami i warunkami akceptacji.
2. Programista wdraża poprawki na osobnej gałęzi, dodaje testy i opisuje zakres zmiany.
3. Recenzent sprawdza poprawkę ponownie, najlepiej bez polegania wyłącznie na opisie programisty.
4. Zmiana trafia do głównej gałęzi dopiero po ocenie wyników testów i sprawdzeniu planu wdrożenia.
5. Wdrożenie produkcyjne i praca na rzeczywistych danych uczniów wymagają osobnego zatwierdzenia przez człowieka odpowiedzialnego za projekt.

## Ważne ograniczenie

Pliki definiują role i sposób pracy; same w sobie nie uruchamiają dwóch niezależnych procesów ani nie dają agentom dostępu do działającej strony. Aby wykonać zadanie, agent musi otrzymać dostęp do repozytorium oraz — jeśli test tego wymaga — jawnie wskazane środowisko testowe. Nigdy nie wolno twierdzić, że przeprowadzono test przeglądarkowy lub produkcyjny, jeśli faktycznie go nie wykonano.
