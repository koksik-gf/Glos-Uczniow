# Instalacja Głos Uczniów jako PWA

## Android
1. Otwórz aplikację w Chrome przez adres HTTPS.
2. Użyj przycisku „Zainstaluj aplikację”, jeśli przeglądarka go pokaże.
3. Jeżeli nie pojawi się natywne okno, otwórz menu Chrome i wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.
4. Potwierdź instalację.

## iPhone
1. Otwórz stronę w Safari.
2. Użyj przycisku Udostępnij.
3. Wybierz „Dodaj do ekranu początkowego”.
4. Jeżeli jest dostępna opcja „Otwórz jako aplikację internetową”, włącz ją.
5. Naciśnij „Dodaj”.

## Zakres działania offline
Service worker przechowuje wyłącznie statyczny szkielet strony, manifest i ikony. Żadne odpowiedzi API, sesje, dane uczniów, ankiety, zapisy na wydarzenia ani treści formularzy nie są zapisywane w cache. Logowanie i korzystanie z modułów wymagają połączenia z internetem.

## Aktualizacje
Po publikacji nowej wersji service worker aktywuje nowy cache aplikacji. Nazwę cache należy zwiększać przy zmianach strategii lub zasobów pre-cache.
