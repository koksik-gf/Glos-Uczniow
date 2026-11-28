# Archiwalna instrukcja MFA administratora

**Uwaga — dokument archiwalny, nie stosować do bieżącej konfiguracji.**

Od 28.11.2026 w gałęzi `feat/pwa-installability` zrezygnowano z obowiązkowego TOTP przy logowaniu administratora. Aktualny opis odzyskiwania PIN-u przez Brevo oraz prostego logowania administracyjnego (e-mail + PIN) znajduje się w [RECOVERY_AND_ADMIN_LOGIN.md](RECOVERY_AND_ADMIN_LOGIN.md).

Nie konfiguruj nowego sekretu TOTP według poniższej, historycznej procedury. PR #10 pozostaje Draft, więc staging może nadal działać według wcześniejszej wersji, dopóki zmiana nie zostanie zatwierdzona i wdrożona.

Każdy sekret TOTP ujawniony poza zaufanym kanałem należy uznać za skompromitowany. Nie publikuj sekretów ani kodów awaryjnych w repozytorium lub czacie.
