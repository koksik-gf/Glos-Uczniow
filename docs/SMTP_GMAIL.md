# Gmail SMTP — diagnostyka, konfiguracja i odbiór

## 1. Ustalona przyczyna błędu `535-5.7.8`

`535-5.7.8 Username and Password not accepted` oznacza, że Gmail **odrzucił parę login/hasło na etapie AUTH**.
Połączenie TLS z `smtp.gmail.com` działa (inaczej błąd byłby `ETIMEDOUT`/`ECONNECTION`), więc problem nie leży w porcie ani w kodzie.
Kod usuwa spacje z hasła aplikacji (`normalizeSmtpPassword`) i przekazuje `SMTP_USER`/`SMTP_PASS` bez zmian.

Możliwe przyczyny (od najbardziej prawdopodobnej):

1. W `SMTP_PASS` jest zwykłe hasło konta Google albo stary klucz (np. Brevo), a nie 16-znakowe hasło aplikacji.
   Od 2FA (16.12.2026) Gmail **nie przyjmuje zwykłego hasła** przez SMTP.
2. Hasła aplikacji nie udało się wygenerować (zablokowany „kolejny krok”), patrz sekcja 2.
3. Hasło aplikacji wygenerowano na **innym koncie** niż `SMTP_USER`, albo `SMTP_USER` nie jest pełnym adresem.
4. Hasło aplikacji unieważniono (Google unieważnia wszystkie hasła aplikacji po zmianie hasła konta).
5. Sekret zmieniono w Render, ale nie wykonano ręcznego deployu lub restartu (auto-deploy jest wyłączony, a zmienne są czytane przy starcie procesu).

`npm run smtp:diagnose` wypisuje długość hasła (bez treści). Jeśli długość ≠ 16, to przyczyna nr 1.

## 2. Gdy strona „Hasła aplikacji” jest niedostępna

Wejdź na `https://myaccount.google.com/apppasswords`. Komunikat „Ustawienie, którego szukasz, jest niedostępne dla Twojego konta” oznacza według pomocy Google (support.google.com/accounts/answer/185833) jedną z sytuacji:

| Przyczyna | Jak sprawdzić | Bezpieczne rozwiązanie |
|---|---|---|
| Weryfikacja dwuetapowa jest skonfigurowana **wyłącznie z kluczami bezpieczeństwa** | Bezpieczeństwo → Weryfikacja dwuetapowa | Dodaj drugą metodę (np. Google Authenticator / prompt w telefonie), potem wygeneruj hasło aplikacji |
| Konto jest w **Zaawansowanej ochronie** | g.co/advancedprotection | Hasła aplikacji są niedostępne z założenia. Nie wyłączaj ochrony — użyj innego, dedykowanego konta nadawcy |
| Konto **szkolne / Google Workspace** i administrator zablokował hasła aplikacji lub „mniej bezpieczne aplikacje” | adres w domenie szkoły; Konto → „Twoja organizacja zarządza tym kontem” | Poproś administratora Workspace o zgodę albo o skonfigurowanie przekaźnika SMTP (`smtp-relay.gmail.com`) dla aplikacji — decyzja właściciela |
| 2FA włączona przed chwilą / sesja nie odświeżona | — | Wyloguj się, zaloguj ponownie, odczekaj kilka minut |

Nie wyłączaj 2FA i nie omijaj zabezpieczeń. Inne rozwiązania (OAuth2 XOAUTH2 przez Google Cloud, relay Workspace, inny dostawca) wymagają zgody właściciela projektu.

## 3. Konfiguracja Render (STAGING `glos-uczniow-staging`)

| Zmienna | Wartość |
|---|---|
| `RECOVERY_EMAIL_PROVIDER` | `smtp` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` (od tej wersji przy porcie 465 domyślnie `true`) |
| `SMTP_USER` | pełny adres konta nadawcy |
| `SMTP_PASS` | 16-znakowe hasło aplikacji — **tylko jako sekret w Render Environment** |
| `MAIL_FROM` | `Głos Uczniów SLO7 <ten-sam-adres>` |

Hasło wprowadza wyłącznie właściciel bezpośrednio w Render → Environment. Nie wklejaj go do czatu, GitHuba, `.env.example`, README ani logów.
Po zapisaniu kliknij **Manual Deploy → Deploy latest commit** (lub Restart), bo auto-deploy jest wyłączony.

Port 587 + STARTTLS (`SMTP_SECURE=false`) jest alternatywą tylko przy problemie sieciowym (`SMTP_CONNECTION_FAILED`). Przy `535` zmiana portu nic nie da.

## 4. Diagnostyka (Render → Shell)

```bash
npm run smtp:diagnose                                  # konfiguracja + TLS + AUTH (transporter.verify)
npm run smtp:diagnose -- --to=kontrolowana@skrzynka.pl # + 1 wiadomość testowa bez PIN-u
```

Skrypt nie wypisuje hasła ani pełnych adresów. Kody wyjścia: `0` OK, `2` niekompletna konfiguracja, `3` błąd połączenia lub AUTH, `4` wiadomość nie została przyjęta.
Po starcie aplikacja loguje też `[smtp] verify OK` albo `[smtp] verify failed: SMTP_AUTH_FAILED` (wyłączenie: `SMTP_VERIFY_ON_START=0`).

Rozróżnienie poziomów:
1. konfiguracja kompletna → linia `konfiguracja:` bez `KONFIGURACJA_NIEKOMPLETNA`;
2. uwierzytelnienie → `OK: połączenie TLS i uwierzytelnienie przyjęte`;
3. przyjęcie przez Gmail → `serwer przyjął wiadomość: TAK`;
4. **dostarczenie** → wiadomość ze znacznikiem `SLO7-DIAG-…` jest widoczna w kontrolowanej skrzynce (to potwierdza tylko człowiek; sukces Nodemailera tego nie dowodzi).

## 5. Zachowanie kolejek

- `pin_recovery_mail_queue`: PIN ucznia aktywuje się dopiero po tym, jak SMTP przyjmie odbiorcę (`accepted` zawiera adres z konta). Ważność wynosi `sent_at_ms + 72 h`.
- Błąd odbiorcy (`SMTP_RECIPIENT_*`) daje maks. 6 prób, potem `failed`. Zwykły PIN ucznia pozostaje ważny.
- `SMTP_AUTH_FAILED` / `SMTP_CONNECTION_FAILED` nie zużywają prób: zadanie czeka do wygaśnięcia (24 h). Po poprawieniu sekretu wiadomość wyjdzie sama.
- W logach i `last_error` jest zapisywany tylko kod błędu.

## 6. Wynik diagnostyki konta nadawcy (17.12.2026, odczyt skrzynki przez połączenie Gmail, tylko odczyt)

Konto nadawcy: zwykłe konto Google `gl***@gmail.com` (nie Workspace — brak ograniczeń administratora organizacji).

Alerty bezpieczeństwa Google w skrzynce:
- 10.12 i 16.12 17:02 — „Konto zostało odzyskane” + „Hasło zostało zmienione”;
- 16.12 17:03 — „Do Twojego konta dodano nowy klucz” (klucz dostępu / klucz bezpieczeństwa);
- **brak** alertu „Weryfikacja dwuetapowa została włączona”;
- **brak** alertu o utworzeniu hasła aplikacji;
- 0 wiadomości w „Wysłanych” z ostatnich 30 dni, brak wiadomości `SLO7-DIAG`.

Wnioski:
1. Hasło aplikacji **nigdy nie zostało utworzone** — w `SMTP_PASS` jest więc inna wartość (zwykłe hasło lub stary klucz). Zmiana hasła 16.12 i tak unieważniłaby zwykłe hasło i wszystkie wcześniejsze hasła aplikacji, co tłumaczy `535-5.7.8` 16–17.12.
2. Dodany 16.12 „klucz” to klucz dostępu (passkey), a **nie** włączenie weryfikacji dwuetapowej. Bez aktywnej 2SV strona `apppasswords` pokazuje „Ustawienie jest niedostępne” — to najpewniej blokada „kolejnego kroku”.

Wymagane działanie właściciela (bez obchodzenia zabezpieczeń):
1. `myaccount.google.com/signinoptions/twosv` → upewnij się, że status to **Włączona**; jeśli nie — włącz, dodając telefon/Google Authenticator jako drugi krok (sam klucz dostępu nie wystarcza).
2. `myaccount.google.com/apppasswords` → utwórz hasło (nazwa np. `Render STAGING`), skopiuj 16 znaków.
3. Render → Environment → `SMTP_PASS` → zapisz → Manual Deploy → `npm run smtp:diagnose -- --to=<skrzynka testowa>`.

## 7. Status

- [x] przyczyna `535` ustalona: brak hasła aplikacji (patrz sekcja 6)
- [ ] `smtp:diagnose` na STAGINGU: verify OK (data, deploy ID)
- [ ] wiadomość testowa odebrana na kontrolowanej skrzynce (data, znacznik)
- [ ] pełny przepływ: zgłoszenie → zatwierdzenie → mail z PIN-em → logowanie → wymuszona zmiana PIN-u
