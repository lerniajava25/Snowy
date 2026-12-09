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

Backend saknar ännu rapport- och inloggnings-API. Med `VITE_USE_MOCK_API=true` i `frontend/.env` besvaras alla API-anrop av en mock i minnet (`frontend/src/services/mock/mockServer.ts`) som följer `docs/api-contract.md`. Data försvinner när sidan laddas om.

- Logga in med ett av utvecklingskontona nedan. Lösenordet är `root` för alla. USER ser bara sina egna rapporter.

| Namn | E-post | Roll |
| --- | --- | --- |
| DevUser | `devuser@example.com` | USER |
| DevAgent | `devagent@example.com` | AGENT |
| DevAdmin | `devadmin@example.com` | ADMIN |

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

## Lokal bildlagring (Stage 3A)

Endast `IMAGE_STORAGE_PROVIDER=local` stöds. S3 är inte implementerat; andra
providervärden stoppar uppstarten. Bilder exponeras inte som statiska resurser.

| Variabel | Standard | Betydelse |
| --- | --- | --- |
| `IMAGE_STORAGE_LOCAL_DIRECTORY` | `./uploads/images` | Permanenta bilder |
| `IMAGE_STORAGE_TEMP_DIRECTORY` | `./uploads/staging` | Privata temporära valideringsfiler |
| `IMAGE_VALIDATION_MAX_CONCURRENT` | `1` | Positivt antal samtidiga stagingresurser |

Relativa sökvägar utgår från processens arbetskatalog. Maven från `backend/`
använder alltså `backend/uploads/`. Ange samma arbetskatalog i IntelliJ, eller
absoluta sökvägar i dess miljövariabler, om lagringen ska delas. Spring Boot
läser inte automatiskt projektets `.env`; exportera värdena till processen.
Compose använder explicita `/app/uploads/images` och `/app/uploads/staging`
med bind mount från repositoryts `./uploads`. PostgreSQL-volymen ändras inte.
`uploads/` är redan Git-ignorerad. Katalogerna får inte överlappa.

Tillåtna bilder är stillbilder i JPEG, PNG och WebP med korrekt deklarerad
mediatyp, högst 10 000 000 faktiska bytes, 10 000 pixlar per sida och 25 miljoner
pixlar totalt. APNG och animerad WebP avvisas. Originalbytes, inklusive eventuell
EXIF, bevaras. TwelveMonkeys 3.15.3 behåller sitt expansionsskydd. Dessa extra
bildpolicyer är godkända för Stage 3A men behöver samordnas i gruppens API-dokumentation.

`ImageValidator.validate(input, mediaType)` lämnar inmatningsströmmen till
anroparen. Använd `ValidatedImage` i try-with-resources även om `store` misslyckas;
`close()` tar bort temporärfilen och frigör kapaciteten exakt en gång. Lagringen
tar inte över stagingresursen. Stäng även `ImageContent` från `open`.
Kapacitetsbrist ger 503 utan väntkö. En saknad lagrad bild är ett internt fel,
inte automatiskt en saknad rapport. Rapportservice och HTTP-uppladdning återstår.

Lagringskatalogerna och deras föräldrar måste kontrolleras av betrodda OS-konton.
Symlänkar och upptäckbara specialobjekt avvisas, men detta skyddar inte mot en
angripare som samtidigt kan ersätta kataloger eller filer. På POSIX skapas nya
kataloger med ägarbehörighet; på Windows måste lämpliga ACL:er ärvas från den
privata förälderkatalogen. Befintliga katalogers rättigheter ändras inte automatiskt.

Valideringen räknar bytes, granskar begränsad filstruktur och avkodar hela bilden.
ImageIO anropas med `ignoreMetadata=true`: Java 25:s PNG-läsare behöver då inte
expandera och samla komprimerad textmetadata. Ett separat JVM-test med 64 MiB
heap verifierar RGB och indexerad PNG med 256 MiB expanderbar text per bild.
Detta är inget generellt metadataskydd: WebP-läsaren läser fortfarande ICC-profiler
vid dimensionsläsning. Transparens och vanliga sRGB-profiler regressionstestas.
Okända kritiska PNG-chunks avvisas; giltiga okända ancillary-chunks bevaras.
Baseline och progressiv JPEG med EXIF/ICC stöds. JPEG måste fortfarande sluta
vid primärbildens EOI-markör. Ultra HDR med efterföljande gainmap och andra
JPEG-utökningar med data efter EOI stöds därför inte. En säker ändring behöver
validera tilläggens struktur och koppling till primärbilden, inte bara tillåta
godtyckliga efterföljande bytes. Denna begränsning kräver gruppens policybeslut;
ingen egen Ultra HDR-parser eller automatisk omkodning har införts.
Den garanterar inte upptäckt av all korruption eller skydd mot alla decoderfel,
CPU-/minnesangrepp eller skadlig metadata. Relevanta JPEG-recoveryvarningar avvisas;
harmlösa metadata-varningar avvisas inte generellt. Ingen rå varningstext loggas.
Processkrasch eller misslyckad filborttagning kan lämna orphans; automatisk
reconciliation ingår inte. HTTP/multipart-, proxy- och containergränser återstår.

Databasoberoende bildtester, från `backend/` med Java 25:

```powershell
.\mvnw.cmd "-Dtest=ImageCompatibilityTests,ImageValidatorTests,ImageStructureValidatorTests,LocalImageStorageServiceTests,ImageStorageConfigTests,ImageErrorHandlingTests" test
```

Full verifiering använder endast den isolerade testdatabasen enligt
`scripts/report-persistence-tests.txt`. Bildtester använder temporära kataloger,
och fulla kontexttester tvingar lokal testlagring oberoende av driftvariabler.
Symlänktestet rapporteras överhoppat om plattformen inte tillåter skapandet.
Fixtureursprung och licenser finns i `backend/src/test/resources/images/README.txt`.

Efter `clean verify` kan läsarregistrering och Spring-bönor verifieras mot
beroendena inuti den paketerade JAR-filen, utan databas eller HTTP-server:

```powershell
java "-Dloader.main=se.lernia.snowy.image.PackagedImageDecoderProbe" "-Dloader.path=target/test-classes" -cp target/snowy-0.0.1-SNAPSHOT.jar org.springframework.boot.loader.launch.PropertiesLauncher
```

Proben körs endast från testklasserna och ingår inte i produktions-JAR-filen.
