# Archiwalna instrukcja MFA administratora

**Uwaga — dokument archiwalny. Nie stosować do bieżącej konfiguracji stagingu.**

Od 28.11.2026 bieżący model logowania administratora nie używa TOTP ani MFA: administrator loguje się adresem e-mail i hasłem. Uczniowie logują się indywidualnym kodem lub przypisanym adresem e-mail oraz PIN-em.

Stan potwierdzony 29.11.2026: staging `glos-uczniow-staging`, deploy `dep-dc62b2ou01pc73b0d0m0`, commit `340bf0b25dafd28d5ac169a9ae86992412cb05b0`, status `live`. Nie należy stosować historycznej procedury TOTP ani sugerować, że PR #10 nadal oczekuje na wdrożenie tej ścieżki.

Aktualne instrukcje logowania i odzyskiwania dostępu znajdują się w [RECOVERY_AND_ADMIN_LOGIN.md](RECOVERY_AND_ADMIN_LOGIN.md). Na stagingu odzyskiwanie e-mail nadal ma status `configured: no`; procedura linkowego resetu nie jest gotowa do użycia.

Każdy sekret TOTP ujawniony poza zaufanym kanałem należy uznać za skompromitowany. Nie publikuj sekretów ani kodów awaryjnych w repozytorium lub czacie.
