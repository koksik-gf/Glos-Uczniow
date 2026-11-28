# Projekt retencji danych i modelu ankiet o ograniczonej identyfikowalności

**Wersja:** 0.1 — projekt do zatwierdzenia  
**Data przeglądu technicznego:** 23 listopada 2026 r.  
**Zakres:** gałąź `feat/postgres-backend-migration`, backend PostgreSQL 16, frontend ucznia i administratora.  
**Status:** NIEZATWIERDZONY — nie jest jeszcze polityką szkoły ani opinią prawną.

## 1. Zasady i odpowiedzialność

RODO wymaga ograniczenia celu, minimalizacji danych, ograniczenia czasu przechowywania, bezpieczeństwa i rozliczalności (art. 5). Art. 25 wymaga ochrony danych w fazie projektowania i domyślnie. RODO nie wyznacza jednego, uniwersalnego okresu retencji dla całej aplikacji szkolnej. Okresy muszą być ustalone według celu i rzeczywistej potrzeby. UODO wyjaśnia, że nawet gdy przepisy szczególne nie podają liczby dni lub lat, administrator powinien określić okres przechowywania.

**Do wskazania przez szkołę:** administrator danych, inspektor ochrony danych (jeżeli został wyznaczony), podmiot obsługujący aplikację, podstawy i cele przetwarzania, odbiorcy/podmioty przetwarzające oraz osoba odpowiedzialna za realizację usunięcia danych.

Nie należy uruchamiać automatycznego kasowania rekordów szkolnych, dopóki dyrekcja i IOD nie zatwierdzą tabeli retencji poniżej oraz sposobu obsługi wyjątków (np. obowiązek prawny, spór, incydent lub uzasadnione zabezpieczenie roszczeń).

## 2. Inwentaryzacja danych w obecnym modelu

| Obszar / tabela | Dane i możliwość powiązania | Aktualny stan |
|---|---|---|
| `users` | Imię i nazwisko, klasa, e-mail, kod logowania, hash PIN-u, status konta | Dane bezpośrednio identyfikujące ucznia |
| `sessions` | Hash tokenu, ID użytkownika, termin wygaśnięcia i utworzenia | Dane powiązane z kontem; sesja bez opcji „Pamiętaj mnie” wygasa maks. po 12 h, opcja pamiętania ma limit 30 dni |
| `recovery_tokens` | Hash tokenu, ID użytkownika, cel i termin ważności | Token resetujący jest jednorazowy i ważny 30 minut |
| `recovery_mail_events` | ID użytkownika, cel i czas żądania | Stare rekordy starsze niż 90 dni są usuwane przy obsłudze kolejnego limitowanego żądania |
| `recovery_mail_queue` | ID użytkownika, adres odbiorcy, URL bazowy, zaszyfrowany token i stan wysyłki | Po wysłaniu szyfrogram tokenu jest usuwany; retencja rekordów zakończonych wymaga ustalenia |
| `survey_vote_marks` | ID ankiety, ID ucznia, znacznik jednorazowego udziału | Służy do blokowania ponownego głosowania. Dla nowych zgłoszeń w trybie ograniczonego powiązania pole czasu jest ustawiane na sentinel `0`, bez zapisywania rzeczywistego czasu |
| `survey_votes` | Treść odpowiedzi, ankieta, czas; opcjonalnie ID użytkownika | W trybie ograniczonego powiązania nowe odpowiedzi mają `user_id = NULL`; w ankiecie zwykłej odpowiedź jest powiązana z kontem |
| `feedback_submission_marks` | ID formularza, ID ucznia, znacznik jednorazowego udziału | Jak wyżej: dla nowych odpowiedzi w trybie ograniczonego powiązania `created_at = 0` |
| `feedback_responses` | Treść odpowiedzi, ocena, czas; opcjonalnie ID użytkownika | W trybie ograniczonego powiązania nowe odpowiedzi mają `user_id = NULL`; formularz zwykły jest powiązany z kontem |
| `event_registrations` | ID wydarzenia, ID ucznia i dokładny czas zapisu | Dane bezpośrednio powiązane z uczniem; administrator widzi listę zapisanych |
| `event_feedback` | ID wydarzenia, ID ucznia, ocena, notatka i czas | Dane bezpośrednio powiązane z uczniem; obecny moduł opinii po wydarzeniu nie jest anonimowy |
| `ideas`, `idea_supports` | Autor pomysłu, treść i osoby popierające | Dane powiązane z kontami; treść może sama ujawniać tożsamość |
| `points_log` | ID ucznia, rodzaj aktywności, liczba punktów i czas | Historia aktywności ucznia; nowe anonimowe ankiety i anonimowe formularze nie tworzą już indywidualnych wpisów punktowych |
| `audit_log` | Użytkownik wykonujący czynność, typ obiektu, identyfikator i czas | Dane operacyjne; nowe anonimowe głosy i odpowiedzi nie tworzą już indywidualnych wpisów dziennika |
| Kopie zapasowe | Kopia tabel i rekordów z bazy | Usunięcie rekordu z bazy bieżącej nie usuwa go natychmiast z istniejących kopii |
| Logi dostawców | Metadane żądań i uruchomień aplikacji | Retencję trzeba potwierdzić oddzielnie w ustawieniach usług hostingowych |

**Ważne:** w treści odpowiedzi otwartej uczeń może sam wpisać imię, klasę, nazwę wydarzenia lub inną informację ujawniającą tożsamość. Samo ustawienie `user_id = NULL` nie usuwa takich informacji z tekstu.

## 3. Model ankiet o ograniczonej identyfikowalności

W interfejsie tryb wcześniej opisany jako „anonimowy” jest nazywany **„ograniczone powiązanie”**. To dokładniejszy opis faktycznych właściwości systemu.

### 3.1. Co zmieniono w kodzie

Dla nowych odpowiedzi w tym trybie:

1. Rekord odpowiedzi w `survey_votes` lub `feedback_responses` nie zawiera ID użytkownika (`user_id = NULL`).
2. Osobny znacznik w `survey_vote_marks` lub `feedback_submission_marks` nadal przechowuje ID ucznia, aby zablokować ponowne głosowanie/wysłanie, ale pole czasu jest ustawiane na `0`; nie zapisuje dokładnego czasu udziału.
3. Nie są tworzone indywidualne wpisy punktowe w `points_log`.
4. Nie są tworzone indywidualne wpisy w `audit_log` dla samego oddania anonimowej odpowiedzi.
5. Panel administratora nie pokazuje listy uczestników ani frekwencji według klas dla ankiety w tym trybie.
6. Tryb zwykły zachowuje powiązanie odpowiedzi z kontem, znaczniki czasu, punkty i wpis audytowy.

### 3.2. Czego ta zmiana NIE gwarantuje

- Administrator bazy nadal może odczytać oddzielną listę kont, które wzięły udział, oraz treść odpowiedzi pozbawionych bezpośredniego ID. Nie ma już prostego znacznika czasu w tabeli udziału, ale nie można obiecać, że wszelkie korelacje będą niemożliwe.
- W bardzo małej grupie, przy jednej odpowiedzi lub na podstawie informacji znanych z zewnątrz, można wywnioskować autora.
- Tekst wpisany dobrowolnie przez ucznia może ujawnić jego tożsamość.
- Kopie zapasowe, uprawnienia operatora bazy i inne źródła metadanych wymagają osobnych zabezpieczeń.
- Historyczne odpowiedzi i znaczniki utworzone przed wdrożeniem tej poprawki zachowują poprzednie metadane. Nie zostały automatycznie zmienione ani usunięte.

Dlatego nie należy opisywać tej funkcji jako gwarantowanej anonimowości wobec administratora/operatora bazy. Jest to ograniczenie możliwości bezpośredniego powiązania (pseudonimizacja / ograniczona identyfikowalność), a nie pełna anonimizacja.

### 3.3. Wymagane decyzje szkoły

- Czy szkoła akceptuje tryb ograniczonego powiązania i jego opis dla uczniów?
- Czy wymóg „jedna odpowiedź na konto” jest ważniejszy niż możliwość technicznego odłączenia znacznika udziału od konkretnego konta?
- Czy anonimowe ankiety mają przyznawać punkty? Obecna bezpieczniejsza konfiguracja nie przyznaje punktów indywidualnych, ponieważ punkty zapisane przy koncie tworzyłyby dodatkowy ślad korelacyjny.
- Kto może zarządzać dostępem do bazy i kopii zapasowych?
- Czy ankiety z pytaniami otwartymi będą poprzedzone instrukcją, by nie wpisywać danych identyfikujących?

## 4. Projekt harmonogramu retencji — do zatwierdzenia

Poniższe okresy są **propozycją techniczno-organizacyjną**, a nie terminami narzuconymi przez RODO. Szkoła/IOD musi potwierdzić je w odniesieniu do celów, podstaw prawnych i dokumentacji szkoły.

| Kategoria | Proponowany okres / moment przeglądu | Działanie po upływie okresu |
|---|---|---|
| Dane kont uczniów | Przez okres aktywnego korzystania z aplikacji; przegląd po zakończeniu nauki lub utracie uprawnienia | Dezaktywacja i unieważnienie sesji; usunięcie/anonymizacja w terminie do 90 dni od potwierdzenia odejścia, chyba że szkoła udokumentuje potrzebę dalszego przechowywania |
| Sesje | 12 h domyślnie lub maks. 30 dni przy świadomej opcji „Pamiętaj mnie” | Usunięcie po wygaśnięciu |
| Token resetu PIN-u | 30 minut lub do wcześniejszego użycia/anulowania | Usunięcie tokenu wygasłego lub wykorzystanego |
| Zakończone wiadomości kolejki e-mail | 30 dni od statusu `sent` lub `failed` (propozycja) | Usunięcie rekordu kolejki; bez przechowywania szyfrogramu tokenu |
| Ograniczniki prób odzyskiwania | Obecnie do 90 dni | Przegląd czy 30 dni wystarczy do ochrony przed nadużyciami; skrócić po zatwierdzeniu |
| Znaczniki udziału w ankietach/formularzach | Do 30 dni po formalnym zamknięciu ankiety/formularza (propozycja) | Usunięcie znacznika konta; zachowanie wyłącznie wyników, które szkoła uzna za potrzebne i odpowiednio zagregowane |
| Surowe odpowiedzi ankiet i formularzy | Do 12 miesięcy po zamknięciu (propozycja); odpowiedzi tekstowe powinny być przeglądane wcześniej | Usunięcie tekstów lub anonimizacja; pozostawienie tylko niezbędnych, odpowiednio zagregowanych wyników |
| Zapisy na wydarzenia | Do 90 dni po zakończeniu wydarzenia (propozycja) | Usunięcie powiązania z kontem; ewentualnie pozostawienie łącznej liczby uczestników |
| Oceny i komentarze po wydarzeniu | Do 90 dni po zakończeniu wydarzenia (propozycja) | Usunięcie komentarzy i identyfikatorów; pozostawienie zagregowanej oceny, o ile nie pozwala identyfikować osoby |
| Pomysły uczniów i poparcia | Do rozstrzygnięcia sprawy + 6 miesięcy (propozycja) | Usunięcie lub odłączenie autora; przed zachowaniem tekstu sprawdzenie, czy nie zawiera danych identyfikujących |
| Indywidualne punkty i ranking | Do końca roku szkolnego + 3 miesiące (propozycja) | Usunięcie historii indywidualnej lub przejście na nieidentyfikujące sumy klasowe, jeżeli szkoła uzna je za potrzebne |
| Dziennik audytowy | 180 dni (propozycja, do oceny z IOD) | Usunięcie/ograniczenie identyfikatorów oraz szczegółów, z wyjątkiem udokumentowanego incydentu lub obowiązku zachowania |
| Kopie zapasowe | 30-dniowa rotacja kopii (propozycja) | Automatyczne wygaśnięcie kopii; udokumentowany test odtworzenia i kontrola dostępu |
| Logi hostingu | Zgodnie z wybranym planem i ustawieniami dostawcy — wymaga osobnej weryfikacji | Skrócenie okresu, jeżeli platforma to umożliwia i jest to zgodne z potrzebą bezpieczeństwa |

### 4.1. Zasady wykonania usunięcia

- Najpierw należy wykonać raport liczności i zakresów dat, bez pobierania treści odpowiedzi ani danych osobowych.
- Usuwanie powinno być transakcyjne, logowane w sposób nieodtwarzający usuniętych danych i testowane na kopii staging.
- Przed skasowaniem należy sprawdzić zależności kluczy obcych, wpływ na punkty, statystyki, listy zapisów i stan kont.
- Kopie zapasowe mają osobny cykl życia; usunięcie w bazie głównej nie oznacza natychmiastowego usunięcia ze wszystkich kopii.
- Wyjątki od retencji muszą mieć podstawę, zakres i termin ponownego przeglądu.
- Nie wolno usuwać danych wyłącznie na podstawie samego wieku rekordu, jeśli nie ustalono, czy rekord jest nadal potrzebny do celu lub obowiązku prawnego.

## 5. Aktualnie wdrożone mechanizmy a brakujące elementy

**Już istnieje w kodzie:**
- sesje mają jawne limity 12 godzin / 30 dni i wygasłe sesje są usuwane podczas autoryzacji;
- token resetu PIN-u jest jednorazowy i ważny 30 minut;
- zdarzenia limitowania wiadomości odzyskiwania starsze niż 90 dni są usuwane podczas kolejnego żądania odzyskiwania;
- szyfrogram tokenu e-mail jest usuwany po wysłaniu, a oczekujące wiadomości są anulowane po zmianie PIN-u, e-maila odzyskiwania lub dezaktywacji konta;
- anonimowe treści odpowiedzi są odłączone od bezpośredniego identyfikatora konta w nowych odpowiedziach w trybie ograniczonego powiązania.

**Nie jest jeszcze wdrożone:**
- zatwierdzony przez szkołę harmonogram retencji dla kont, zapisów, wydarzeń, pomysłów, punktów, dzienników, wyników ankiet i kopii;
- automatyczne usuwanie/zatrzymywanie surowych odpowiedzi po upływie zatwierdzonego okresu;
- proces eksportu, usunięcia i anonimizacji konta ucznia z kontrolą zależnych rekordów;
- harmonogram rotacji i wygaszania kopii zapasowych zatwierdzony przez szkołę;
- raport audytowy, który potwierdza wykonanie cyklu retencji bez ujawniania treści danych.

Nie wdraża się destrukcyjnego zadania harmonogramowego, dopóki szkoła nie zatwierdzi tabeli retencji. To celowe zabezpieczenie przed nieodwracalnym usunięciem danych potrzebnych do działania szkoły.

## 6. Protokół zatwierdzenia przez szkołę

Przed uruchomieniem prawdziwych danych należy uzupełnić:

- [ ] Wskazano administratora danych i osobę odpowiedzialną za aplikację.
- [ ] IOD przejrzał cele, zakresy, podstawy przetwarzania i okresy przechowywania.
- [ ] Zatwierdzono tabelę retencji z sekcji 4 lub zapisano poprawione wartości.
- [ ] Zatwierdzono opis „ograniczonego powiązania” zamiast obietnicy pełnej anonimowości.
- [ ] Zatwierdzono, czy ankiety anonimowe mają nie przyznawać punktów indywidualnych.
- [ ] Określono informację dla uczniów i rodziców oraz sposób przekazywania informacji o przetwarzaniu.
- [ ] Określono role dostępu do bazy, kopii zapasowych i logów.
- [ ] Zatwierdzono procedurę realizacji żądań dostępu, sprostowania, ograniczenia, usunięcia i sprzeciwu — w zakresie mającym zastosowanie.
- [ ] Zatwierdzono okres retencji kopii i sposób potwierdzania usunięcia.
- [ ] Wykonano testy retencji na odizolowanym środowisku staging.

**Decyzja szkoły**

- Administrator danych / jednostka: ........................................................
- Osoba odpowiedzialna za aplikację: ........................................................
- Inspektor ochrony danych (jeżeli wyznaczony): ........................................................
- Zatwierdzona wersja tabeli retencji: ........................................................
- Data decyzji: ........................................................
- Uwagi / wyjątki: ................................................................................
- Podpis / potwierdzenie upoważnionej osoby: ........................................................

## 7. Źródła

- RODO, w szczególności art. 5 (zasady przetwarzania i ograniczenie przechowywania) oraz art. 25 (ochrona danych w fazie projektowania i domyślna ochrona): https://eur-lex.europa.eu/eli/reg/2016/679/oj
- UODO — „Czy trzeba precyzyjnie określać okres przechowywania danych?”: https://uodo.gov.pl/pl/676/4260
- Europejska Rada Ochrony Danych — Anonymisation / pseudonymisation, w tym Guidelines 02/2026 on Anonymisation (projekt wytycznych opublikowany do konsultacji): https://www.edpb.europa.eu/topics/ai-and-technology/anonymisation-pseudonymisation_en

**Uwaga:** dokument jest technicznym projektem do przeglądu przez szkołę/IOD. Nie zastępuje decyzji administratora danych, oceny ryzyka, ewentualnej oceny skutków dla ochrony danych (DPIA) ani porady prawnej.
