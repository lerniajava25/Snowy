# Snowy

Snowy är en webbaserad applikation för rapportering av snö- och vägförhållanden med geolokalisering och en AI-chatt för väderfrågor.

Projektet är under utveckling.

## Första uppstarten – skapa första ADMIN

Varje gruppmedlem som använder en egen tom PostgreSQL-databas måste köra bootstrapen **en gång mot sin egen databas**. Bootstrapen skapar just den databasens första organisation och första aktiva `ADMIN`-användare. Databaserna delar inte dessa konton. Kör inte den vanliga backendstarten innan första ADMIN är skapad.

### Förbered lokala miljövariabler

Skapa `.env` från `.env.example` om du inte redan har en:

```bash
cp .env.example .env
```

Fyll lokalt i `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_URL`, `FRONTEND_URL` och en `JWT_SECRET` som består av minst 32 slumpmässiga byte kodade med Base64. Skapa exempelvis en ny nyckel med `openssl rand -base64 32` och klistra in den i din ignorerade `.env`-fil. Dela eller committa inte filen. Använd samma `JWT_SECRET` när backend startas efter bootstrap.

Starta PostgreSQL från projektroten:

```bash
docker compose up -d database
```

### Kör bootstrap från Git Bash eller IntelliJ-terminalen

Gå till `backend/`, läs in den lokala databas- och JWT-konfigurationen och ange uppgifterna för din egen första ADMIN. Lösenordet läses dolt i terminalen och skickas inte som kommandoradsargument:

```bash
cd backend
set -a
source ../.env
set +a
export APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME='Din kommun eller organisation'
export APP_BOOTSTRAP_ADMIN_EMAIL='din-admin-e-post@example.invalid'
export APP_BOOTSTRAP_ADMIN_FIRST_NAME='Förnamn'
export APP_BOOTSTRAP_ADMIN_LAST_NAME='Efternamn'
read -rsp 'Första ADMIN-lösenord: ' APP_BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export APP_BOOTSTRAP_ADMIN_PASSWORD
./mvnw -Dspring-boot.run.main-class=se.lernia.snowy.bootstrap.BootstrapAdminApplication \
  -Dspring-boot.run.arguments='--app.bootstrap-admin.enabled=true --bootstrap-admin' \
  spring-boot:run
unset APP_BOOTSTRAP_ADMIN_PASSWORD
```

Använd ett personligt, säkert lösenord. Det får inte vara tomt eller enbart blanksteg och får vara högst 72 UTF-8-byte. Lösenordet trimmas inte. Miljövariablerna med organisations- och användaruppgifter lagras endast i den aktuella terminalsessionen; använd en skyddad hemlighetshanterare om din miljö erbjuder det.

Bootstrap körs som en separat process utan webbserver. Den kräver uttryckligen både bootstrap-startklassen, `--app.bootstrap-admin.enabled=true` och `--bootstrap-admin`; den vanliga backendstarten kör inte bootstrap. Den använder samma BCrypt-encoder och lösenordspolicy som backend. Organisationen och ADMIN-användaren sparas tillsammans i en transaktion.

Om databasen redan innehåller minst en organisation eller användare avbryts bootstrap med ett tydligt fel. Kör den inte igen mot en redan initialiserad databas och radera inte data för att försöka starta om den.

### Kontrollera resultatet och logga in

Vid lyckad körning avslutas Maven-processen utan fel och loggen visar att bootstrap-applikationen startat. Kontrollera att databasen innehåller en organisation och att e-postadressen har rollen `ADMIN` och är aktiv. Om du kör i Git Bash där `.env`-variablerna fortfarande är inlästa kan du kontrollera säkert utan att visa lösenord eller hash:

```bash
docker compose -f ../docker-compose.yml exec database psql -U "$DB_USER" -d "$DB_NAME" \
  -c "SELECT o.name, u.email, u.role, u.enabled FROM organizations o JOIN users u ON u.organization_id = o.id;"
```

Lösenordsfältet i databasen innehåller en BCrypt-hash, aldrig lösenordet i klartext.

Starta därefter backend och frontend:

```bash
# Från projektroten, i ett annat terminalfönster
docker compose up -d backend

# I ett nytt terminalfönster
cd frontend
npm ci
npm run dev
```

Om `frontend/.env` saknas, skapa den från `frontend/.env.example`. Sätt `VITE_USE_MOCK_API=false` i `frontend/.env` så inloggningen går mot backend. Öppna [http://localhost:5173/logga-in](http://localhost:5173/logga-in) och logga in med e-postadressen och lösenordet för ADMIN-användaren som skapades via bootstrap i din egen databas. Behåll backendens `JWT_SECRET` oförändrad vid framtida starter.

Se [docs/bootstrap-admin.md](docs/bootstrap-admin.md) för PowerShell-instruktioner och fler tekniska detaljer. Framtida funktioner som raderar användare eller inaktiverar/raderar organisationer måste använda samma transaktionella ADMIN-skydd.

## Teknikstack

**Backend**
- Java 25
- Spring Boot 4.2.0
- Spring AI
- Spring Data JPA
- Maven
- Flyway

**Frontend**
- React
- TypeScript
- Vite
- Use plain CSS for styling
- React Router
- Leaflet

**Databas och infrastruktur**
- PostgreSQL 17
- Docker
- Docker Compose

## Förutsättningar

- Git
- Docker Desktop
- Node.js och npm
- Java 25 (vid lokal backendutveckling utan Docker)

## Kom igång

### 1. Miljövariabler

Skapa lokala miljöfiler utifrån exempelfilerna.

Från projektets rot:

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

Ange ett lokalt databaslösenord i `.env` under `DB_PASSWORD`.

AI-chatten kräver `GEMINI_API_KEY` och Spring-profilen `gemini`. För Docker, sätt `SPRING_PROFILES_ACTIVE=gemini` i rotens `.env` och kör `docker compose up -d --build`. Vid lokal backendutveckling laddar du in miljövariablerna och startar Spring Boot med `./mvnw spring-boot:run -Dspring-boot.run.profiles=gemini`.

För att testa i webbläsaren, sätt `VITE_USE_MOCK_API=false` i `frontend/.env`, logga in som `AGENT` eller `ADMIN` och öppna **Chatt**.

För ett direkt API-test, logga in via `POST /api/v1/auth/login`. Använd svarets `accessToken` som Bearer-token när du skickar följande JSON med `Content-Type: application/json` till `POST /api/v1/agent/queries`.

```json
{
  "question": "Hur mycket nederbörd väntas i genomsnitt per timme i Bergsviken resten av dagen?"
}
```

### 2. Starta backend och databas

Starta Docker Desktop och kör från projektets rot:

```bash
docker compose up -d --build
```

Backend: http://localhost:8080

Health check: http://localhost:8080/actuator/health

### 3. Starta frontend

```bash
cd frontend
npm ci
npm run dev
```

Frontend: http://localhost:5173

#### Mock-API

Backendens inloggnings-API finns på `POST /api/v1/auth/login`, men rapport-API saknas ännu. Med `VITE_USE_MOCK_API=true` i `frontend/.env` besvaras API-anropen av en mock i minnet (`frontend/src/services/mock/mockServer.ts`) som följer `docs/api-contract.md`. Data försvinner när sidan laddas om.

För riktig inloggning mot backend krävs `VITE_USE_MOCK_API=false` och den aktiva `ADMIN`-användare som skapats via bootstrap i din egen databas. Mockkontona och lösenordet `root` fungerar inte mot backend.

- När `VITE_USE_MOCK_API=true`: logga in med ett av utvecklingskontona nedan. Lösenordet är `root` för alla. USER ser bara sina egna rapporter.

| Namn | E-post | Roll |
| --- | --- | --- |
| DevUser | `user@example.com` | USER |
| DevAgent | `agent@example.com` | AGENT |
| DevAdmin | `admin@example.com` | ADMIN |

- `VITE_MOCK_API_ERROR_RATE` (0–1) låter en andel anrop misslyckas med 503 för att testa felhantering.

Starta om `npm run dev` efter ändringar i `.env`.

#### Testa på mobil (HTTPS)

Plats och kamera kräver HTTPS på mobilen. Utvecklingsservern använder HTTPS och lyssnar på det lokala nätverket när certifikatfilerna i `frontend/certs/` finns. Utan dem körs den som vanligt på http://localhost:5173. Mappen ignoreras av Git.

Engångsinstallation (macOS, [mkcert](https://github.com/FiloSottile/mkcert); på Windows finns mkcert via Chocolatey eller Scoop):

```bash
brew install mkcert
mkcert -install    # skapar en lokal certifikatutfärdare och litar på den på datorn
```

Skapa certifikat för datorns IP-adress (gör om det om IP-adressen ändras):

```bash
ipconfig getifaddr en0    # macOS: datorns IP-adress på wifi, t.ex. 192.168.1.23
cd frontend
mkdir -p certs
mkcert -cert-file certs/dev-cert.pem -key-file certs/dev-key.pem localhost 127.0.0.1 192.168.1.23
npm run dev
```

Låt mobilen lita på certifikatet. Filen `rootCA.pem` finns i mappen som `mkcert -CAROOT` visar. Dela aldrig `rootCA-key.pem`.

- **iPhone:** skicka `rootCA.pem` till telefonen (t.ex. med AirDrop) och installera profilen under Inställningar. Slå sedan på fullt förtroende under Inställningar → Allmänt → Om → Certifikatförtroende.
- **Android:** Inställningar → Säkerhet → Kryptering och inloggningsuppgifter → Installera ett certifikat → CA-certifikat.

Öppna sedan `https://<datorns IP>:5173` på mobilen, som måste vara på samma wifi. Med mock-API:t behövs ingen backend.

### 4. Stoppa Docker

Från projektets rot:

```bash
docker compose down
```

Databasinnehållet bevaras i en Docker-volume.

## Lokal backendutveckling

Backend kan även köras direkt i IntelliJ med Java 25.

Starta endast databasen:

```bash
docker compose up -d database
```

Konfigurera SnowyApplication att läsa miljövariabler från projektets `.env` och starta applikationen.

Om backend redan körs i Docker, stoppa den först:

```bash
docker compose stop backend
```

## Tester

Backend (Git Bash, från backend-mappen, med PostgreSQL igång och Java 25):

```bash
set -a
source ../.env
set +a
./mvnw clean verify
```

Frontend:

```bash
npm run build
npm run lint
```

## Projektstruktur

```text
Snowy/
├── backend/
├── frontend/
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## Frontend-routes

Routes definieras i `frontend/src/App.tsx`. De flesta sidor är än så länge platshållare.

| Sökväg | Sida | Navbar | Åtkomst |
| --- | --- | --- | --- |
| `/` | Karta | Visas | Inloggade |
| `/rapport/ny` | Ny mätning | Dold | Inloggade |
| `/rapporter` | Mina rapporter | Visas | Inloggade |
| `/rapporter/:id` | Rapport | Visas | Inloggade |
| `/forfragningar` | Mätförfrågningar | Visas | Inloggade |
| `/notiser` | Notiser | Visas | Inloggade |
| `/profil` | Profil | Visas | Inloggade |
| `/logga-in` | Logga in | Dold | Alla |
| `/admin/anvandare` | Användare | Visas | Endast inloggad ADMIN, övriga skickas till kartan |
| `*` | Sidan hittades inte (404) | Visas | Alla |

Navbaren har tre flikar: Karta, Rapporter och Profil. För ADMIN ersätts Profil av Admin. Alla sidor utom inloggning och 404 kräver inloggning; utloggade användare och användare vars session gått ut (401) skickas till inloggningen. Rollkontrollen i frontend döljer bara gränssnitt. Backend kontrollerar alltid behörigheten.

## Säkerhet

Lokala `.env`-filer, lösenord och API-nycklar ska aldrig committas till GitHub.
