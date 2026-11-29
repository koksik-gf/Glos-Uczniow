# Model ról i uprawnień samorządu

**Status:** implementacja na gałęzi roboczej; oczekuje na CI, przegląd i kontrolowane wdrożenie.  
**Data:** 29 listopada 2026 r.  
**Zakres:** backend Node.js, PostgreSQL 16, lokalny SQLite i interfejs PWA.  
**Ważne:** ten dokument opisuje rozwiązanie techniczne, nie stanowi zgody szkoły na przydzielenie uprawnień konkretnym osobom ani opinii prawnej.

## 1. Cel

Rozdzielamy trzy poziomy dostępu:

| Rola | Zakres |
|---|---|
| `student` | własne konto i udział w dostępnych uczniom funkcjach |
| `council` | publikowanie i obsługa zatwierdzonych treści oraz inicjatyw samorządu |
| `admin` | administracja kontami, uprawnieniami i pełne operacje administracyjne |

Autoryzacja odbywa się po stronie serwera. Frontend tylko dopasowuje menu i przyciski; nie jest granicą bezpieczeństwa.

## 2. Macierz uprawnień

| Uprawnienie | Uczeń | Samorząd | Administrator |
|---|:---:|:---:|:---:|
| udział w ankietach i wydarzeniach | ✓ | ✓ | ✓ |
| tworzenie i zarządzanie wydarzeniami w zakresie istniejących endpointów | — | ✓ | ✓ |
| tworzenie i zarządzanie ankietami | — | ✓ | ✓ |
| tworzenie i zarządzanie formularzami opinii | — | ✓ | ✓ |
| zmiana statusu i odpowiedź na pomysły | — | ✓ | ✓ |
| publikowanie rezultatów na tablicy wpływu | — | ✓ | ✓ |
| tworzenie kont uczniów | — | — | ✓ |
| reset PIN-u i zmiana e-maila odzyskiwania | — | — | ✓ |
| dezaktywacja konta | — | — | ✓ |
| przyznawanie i odbieranie roli samorządu | — | — | ✓ |
| archiwizacja i przywracanie treści | — | — | ✓ |
| dostęp do dziennika administracyjnego i globalnego rejestru punktów | — | — | ✓ |
| konfiguracja techniczna i sekrety | — | — | ✓ |

Obecna aplikacja nie ma kompletnego endpointu edycji istniejącego wydarzenia ani narzędzia do indywidualnego zarządzania zapisami (np. ręcznego usuwania zapisu). Rola samorządu otrzymuje istniejące operacje: publikowanie wydarzeń, otwieranie/zamykanie zapisów i włączanie opinii. Pełna edycja wydarzeń i obsługa pojedynczych rejestracji wymagają osobnego zakresu i testów; nie są deklarowane jako dostarczone przez tę zmianę.

## 3. Implementacja techniczna

### Centralny model uprawnień

Plik `lib/permissions.js` definiuje jedną mapę uprawnień i funkcję `hasPermission(role, permission)`. Nieznana lub brakująca rola nie dostaje żadnego uprawnienia. Administrator ma wildcard `*`.

Middleware `requirePermission(permission)` w `server.js` weryfikuje tożsamość i uprawnienie przed wykonaniem endpointu. Dotychczasowe kontrole `role('admin')` i `role('student')` zostały zastąpione kontrolą uprawnień dla zidentyfikowanych endpointów. Odpowiedź dla niezalogowanego użytkownika to 401; dla zalogowanego bez uprawnienia — 403.

### Addytywne członkostwo samorządu

Nie zmieniamy kolumny `users.role` ani jej ograniczenia CHECK (`admin`, `student`). Dodajemy tabelę `council_memberships` w schemacie SQLite i PostgreSQL:

- `user_id` jest kluczem obcym do konta ucznia;
- `active` określa bieżące członkostwo;
- `assigned_by`, `assigned_at` i `revoked_at` zachowują ślad nadania/cofnięcia;
- usunięcie konta usuwa powiązane członkostwo przez FK;
- nadanie jest dozwolone tylko dla aktywnego, zarejestrowanego konta ucznia.

Tabela jest tworzona przez idempotentne `CREATE TABLE IF NOT EXISTS`. Migracja nie przebudowuje tabeli użytkowników, nie usuwa rekordów i nie wymaga zmiany istniejących identyfikatorów.

### Przydzielanie i odbieranie roli

Administrator korzysta z endpointu:

`PATCH /api/admin/students/:id/council-role`

Treść żądania zawiera boolean `enabled`. Operacja jest dostępna tylko z uprawnieniem `accounts:manage`, sprawdza konto i zapisuje zmianę w transakcji. Po rzeczywistej zmianie wszystkie sesje danego użytkownika są unieważniane. Członek samorządu musi zalogować się ponownie.

Dezaktywacja konta automatycznie cofa aktywne członkostwo. Ponowne aktywowanie konta nie przywraca roli samorządu — administrator musi nadać ją ponownie.

Nie tworzono automatycznie kont samorządu i nie przydzielono roli żadnej rzeczywistej osobie.

## 4. Minimalizacja danych w stanie samorządu

Endpoint `/api/state` buduje dane według roli. Dla samorządu:

- `students`, `registrations` i `audit` nie zawierają globalnych list;
- `user.loginCode` jest zwracane jako null;
- nie są udostępniane globalne punkty, lista kodów, e-maile odzyskiwania, dane resetu PIN-u ani dziennik administracyjny;
- listy zapisów na wydarzenia nie zawierają nazwisk ani klas;
- zbiorcze liczby zapisów, odpowiedzi do wydarzenia, głosów i opinii są ukrywane przy grupie mniejszej niż pięć osób;
- wyniki ankiet nie zawierają list głosujących ani rozbicia na klasy;
- podsumowania opinii nie zawierają treści swobodnych odpowiedzi ani wierszy respondentów;
- ranking klas nie jest przekazywany samorządowi.

Wartość 5 jest wyłącznie minimalnym progiem ograniczającym proste ujawnienie w małych grupach. **Nie zapewnia anonimowości**: korelacja czasu, treści wypowiedzi, klasy, wydarzeń, publicznych informacji lub szerszego dostępu do danych może nadal prowadzić do identyfikacji. Model ankiet pozostaje pseudonimizowany / o ograniczonej identyfikowalności zgodnie z osobnym dokumentem `docs/DATA_RETENTION_AND_ANONYMITY.md`. Nie wolno przedstawiać go uczniom jako gwarancji anonimowości.

Treść pomysłów jest widoczna osobom obsługującym pomysły, ponieważ jest niezbędna do ich oceny i odpowiedzi. Uczniowie powinni otrzymać jasną informację, aby nie umieszczać w zgłoszeniach cudzych danych osobowych ani danych szczególnie wrażliwych. Szkoła powinna ustalić, kto w samorządzie ma prawo przeglądać te treści.

### Dodatkowa reguła dla ankiet z pytaniami tekstowymi

Samorząd nie otrzymuje żadnych agregatów ani liczby głosów dla ankiety, która zawiera co najmniej jedno pytanie tekstowe — niezależnie od kolejności pytań i wielkości grupy. W szczególności nie wystarczy, że pierwsze pytanie ma zamknięty zestaw odpowiedzi. Wyniki zbiorcze dla ankiet bez pytań otwartych są udostępniane dopiero po osiągnięciu progu pięciu odpowiedzi.

## 5. Testy dodane do CI

- testy jednostkowe mapy uprawnień: administrator, samorząd, uczeń, nieznana rola;
- testy integracyjne PostgreSQL 16: nadanie i odebranie roli, wygaśnięcie starych sesji, ponowne logowanie, odmowy 401/403;
- pozytywne scenariusze tworzenia wydarzenia, ankiety, formularza opinii, publikacji rezultatu i obsługi pomysłu;
- negatywne scenariusze dostępu samorządu do kont, resetu PIN-u, zmiany e-maila odzyskiwania i archiwizacji;
- testy odpowiedzi `/api/state` pod kątem kodów logowania, list kont i zapisów;
- testy ukrywania małych grup i treści swobodnych odpowiedzi;
- test cofania roli przy dezaktywacji konta i braku automatycznego przywrócenia roli po reaktywacji.

Wynik testów dla nowej gałęzi musi być oceniony na podstawie aktualnego workflow. Samo dodanie testu nie stanowi dowodu, że test przeszedł.

## 6. Ograniczenia i decyzje przed wdrożeniem

1. Szkoła/dyrektor lub osoba upoważniona musi określić, które funkcje samorząd może obsługiwać i wskazać osoby, którym administrator nada rolę.
2. Należy uzgodnić zasady przeglądania pomysłów, opinii i wyników ankiet, a także poinformować uczniów o zakresie widoczności.
3. Należy przeprowadzić odbiór z fikcyjnymi kontami na osobnej bazie testowej.
4. Najpierw należy wdrożyć na stagingu po zatwierdzeniu PR i potwierdzić utworzenie tabeli w PostgreSQL. Produkcja szkolna nie jest częścią tej gałęzi.
5. Nie przełączać CSP, nie wykonywać migracji destrukcyjnych i nie zmieniać sekretów ani planu Render w ramach tego zadania.
6. Osobno pozostają MFA administratora, formalna polityka retencji, backup świeżej bazy, fizyczne testy PWA i odbiór urządzeń.

## 7. Procedura nadania pierwszej roli

Po zatwierdzeniu zmiany i jej wdrożeniu:

1. Administrator loguje się na własne konto.
2. Otwiera listę uczniów.
3. Sprawdza, czy konto jest aktywne i zakończyło rejestrację.
4. Korzysta z przycisku „Przyznaj rolę samorządu” przy uzgodnionym uczniu.
5. Użytkownik zostaje wylogowany z dotychczasowych sesji i loguje się ponownie.
6. Administrator potwierdza w panelu, że członkostwo jest aktywne; użytkownik potwierdza wyświetlenie panelu samorządu.
7. W razie cofnięcia uprawnień administrator wybiera „Odbierz rolę samorządu”; stare sesje są unieważniane.

Przed wdrożeniem nie należy wykonywać tych czynności na rzeczywistych kontach. Testy w CI używają wyłącznie syntetycznych rekordów.
