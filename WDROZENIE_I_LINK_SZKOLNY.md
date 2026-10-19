# Krótka instrukcja: link ze strony szkoły

1. Najpierw administrator wdraża serwer i potwierdza, że `https://ADRES-PLATFORMY/api/health` zwraca `ok: true`.
2. Administrator strony szkoły dodaje pozycję menu lub przycisk **Głos Uczniów** i ustawia mu adres wdrożonej platformy. Nie trzeba zmieniać głównej domeny ani przekierowywać całej witryny.
3. Link prowadzi do strony logowania; użytkownicy wchodzą z telefonu, tabletu lub komputera, bez pobierania aplikacji.
4. Przed ogłoszeniem uczniom szkoła testuje logowanie, ankietę anonimową i imienną, limit miejsc, formularz opinii, konta i kopie zapasowe.

Kod do wklejenia jako zwykły odnośnik HTML (adres wpisuje administrator po publikacji):

```html
<a href="https://ADRES-PLATFORMY-PO-WDROZENIU">Głos Uczniów</a>
```

Nie ma w tym projekcie adresu strony SLO7 ani uprawnień do zmiany jej menu/DNS, dlatego prawdziwego linku nie da się skonfigurować przed uzyskaniem tych danych i dostępu przez administratora szkoły.


## Odzyskiwanie dostępu (wersja 1.2)

Przed udostępnieniem uczniom ustaw SMTP w zmiennych środowiskowych hostingu (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) oraz po wdrożeniu `APP_BASE_URL` z publicznym adresem HTTPS. Następnie wyślij wiadomość testową i sprawdź obie ścieżki odzyskiwania. Jeśli SMTP nie jest gotowe, interfejs jawnie informuje, że odzyskiwanie nie jest skonfigurowane.

Kod administratora jest generowany przez `npm run setup-admin` (naciśnij Enter w polu kodu, by użyć losowego). Nie istnieje wspólny kod admina zaszyty w projekcie. Konto testowe Uczeń Testowy · 3B powstaje poleceniem `npm run seed-test-student` i wymaga adresu e-mail podanego przez administratora.


## Rejestracja uczniów (wersja 1.3)

Administrator dodaje ucznia w panelu, po czym przekazuje wygenerowany kod prywatnie właściwej osobie. Uczeń na ekranie logowania wybiera „Zarejestruj się”, wpisuje kod, ustawia 6–12-cyfrowy PIN i podaje własny e-mail dwukrotnie. Kod można aktywować tylko raz. Bez skonfigurowanego SMTP rejestracja działa, ale późniejsze odzyskiwanie przez e-mail nie będzie działać.

## „Pamiętaj mnie na tym urządzeniu”

Po zaznaczeniu sesja ma ważność do 30 dni. Bez zaznaczenia przeglądarka otrzymuje sesyjne ciasteczko, a sesja serwera wygasa po 12 godzinach. Na wspólnych komputerach w szkole należy pozostawić opcję odznaczoną.
