@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Brak Node.js. Zainstaluj Node.js 20 lub nowszy z https://nodejs.org/ i uruchom ten plik ponownie.
  pause
  exit /b 1
)
if not exist .env copy .env.example .env >nul
if not exist node_modules (
  echo Instalowanie zaleznosci aplikacji...
  call npm install
  if errorlevel 1 goto failed
)
echo.
echo Pierwsze uruchomienie: utworz konto administratora, podaj kod, e-mail i PIN.
echo Uczniowie aktywuja konta samodzielnie przez przycisk Zarejestruj sie i kod wydany przez administratora.
echo Przy kolejnych uruchomieniach istniejące konto zostanie zachowane.
echo Aby zmienic dane administratora, uruchom osobno: npm run set-admin-credentials
call npm run setup-admin
if errorlevel 1 goto failed
echo.
echo Uruchamiam aplikacje. Otworz http://localhost:3000
call npm start
if errorlevel 1 goto failed
goto end
:failed
echo.
echo Nie udalo sie uruchomic aplikacji. Sprawdz komunikat powyzej oraz plik README.md.
pause
:end
endlocal
