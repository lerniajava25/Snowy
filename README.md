# Snowy

Snowy är en webbaserad applikation för rapportering av snö- och vägförhållanden med hjälp av geolokalisering, bildanalys och AI.

Projektet är under utveckling.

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
- Java 21 (vid lokal backendutveckling utan Docker)

## Kom igång

### 1. Miljövariabler

Skapa lokala miljöfiler utifrån exempelfilerna.

Från projektets rot:

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

Ange ett lokalt databaslösenord i `.env` under `DB_PASSWORD`.

Gemini API-nyckel behövs inte i nuvarande projektversion.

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

Backend har inloggning (`POST /auth/login`, `GET /users/me`) men ännu inget rapport-API. Med `VITE_USE_MOCK_API=false` loggar appen in mot backend; kartan visar då inga rapporter. Med `VITE_USE_MOCK_API=true` i `frontend/.env` besvaras alla API-anrop av en mock i minnet (`frontend/src/services/mock/mockServer.ts`) som följer `docs/api-contract.md`. Data försvinner när sidan laddas om.

- Logga in med ett av utvecklingskontona nedan. Lösenordet är `root` för alla. USER ser bara sina egna rapporter.

| Namn | E-post | Roll |
| --- | --- | --- |
| DevUser | `user@example.com` | USER |
| DevAgent | `agent@example.com` | AGENT |
| DevAdmin | `admin@example.com` | ADMIN |

- Samma konton finns för riktiga backend: starta backend en gång (så att Flyway skapar tabellerna) och kör sedan från repo-roten
  `docker exec -i snowy-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < scripts/seed-dev-users.sql`.
  Skriptet är bara för lokal utveckling och kan köras flera gånger.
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
ipconfig getifaddr en0    # datorns IP-adress på wifi, t.ex. 192.168.1.23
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

Backend kan även köras direkt i IntelliJ med Java 21.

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

Backend (Git Bash, från backend-mappen, med PostgreSQL igång och Java 21):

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