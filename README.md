# Snowy

Snowy är en webbaserad applikation för rapportering av snö- och vägförhållanden med geolokalisering och en AI-chatt för väderfrågor.

Projektet är under utveckling.

## Backendintegrationer

- [Autentisering för rapporter](docs/report-authentication-contract.md): betrodd användaridentitet, behörighetskontroller och ansvar mellan rapport- och autentiseringsdelarna.
- [Mätförfrågningar](docs/measurement-request-integration.md): mottagarbehörighet, notifieringar och transaktioner vid skapande och slutförande.
## Första uppstarten – skapa första ADMIN

Varje tom PostgreSQL-databas behöver en första organisation och ett aktivt `ADMIN`-konto. Välj automatisk bootstrap vid normal backendstart på servern eller kör den manuella engångsprocessen nedan från en miljö med databasåtkomst.

### Automatisk bootstrap vid första driftsättningen

Automatisk bootstrap är **avstängd som standard**. Serveransvarig konfigurerar den vanliga backendmiljön och anger följande skyddade miljövariabler för backend vid första starten.

| Variabel | Betydelse |
|---|---|
| `APP_BOOTSTRAP_ADMIN_ON_STARTUP` | Sätt till `true` för automatisk bootstrap. Standardvärdet är `false`. |
| `APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME` | Organisationens namn |
| `APP_BOOTSTRAP_ADMIN_EMAIL` | Administratörens e-postadress för inloggning |
| `APP_BOOTSTRAP_ADMIN_FIRST_NAME` | Förnamn |
| `APP_BOOTSTRAP_ADMIN_LAST_NAME` | Efternamn |
| `APP_BOOTSTRAP_ADMIN_PASSWORD` | Unikt lösenord med minst 8 Unicode-kodpunkter och högst 72 UTF-8-byte. Enbart blanksteg tillåts inte. |

1. Kontrollera vilken databas backend når. Projektets `docker-compose.yml` använder tjänsten `database` och `DB_NAME`. För en separat intern PostgreSQL-server måste driftsättningens backendkonfiguration ange rätt `DB_URL`. Se [driftsättningsguiden](docs/bootstrap-admin.md#automatic-bootstrap-with-docker-compose).
2. Låt serverns hemlighetshanterare tillföra variablerna till Compose-processen. Hårdkoda eller committa aldrig lösenordet och skriv inte ut det i loggar. Kör `docker compose up -d --build backend` från projektroten med avsedd Compose-konfiguration.
3. Verifiera att du kan logga in som ADMIN i rätt organisation. Sätt sedan flaggan till `false`, ta bort de fem bootstrapuppgifterna ur driftmiljön och återskapa backend med `docker compose up -d --force-recreate backend`.

Flyway slutför migrationerna före bootstrap. Båda körsätten använder samma transaktionsbundna PostgreSQL-lås och skapar organisation och ADMIN atomärt endast om både `organizations` och `users` är tomma. Befintliga organisationer, konton och lösenord skrivs aldrig över.

Vid automatisk bootstrap kontrolleras tabellerna före kontouppgifterna. Om någon tabell innehåller data fortsätter starten utan ändringar, även när uppgifterna tagits bort. Om bara en tabell innehåller data loggas en varning. På tom databas avbryts aktiverad bootstrap och backendstarten om uppgifter saknas eller är ogiltiga.

### Manuell bootstrap – förbered lokala miljövariabler

Skapa `.env` från `.env.example` om du inte redan har en:

```bash
cp .env.example .env
```

Välj [sessionsinställningar](#sessionshantering) för ditt körläge. Fyll lokalt i `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_URL`, `FRONTEND_URL`, `JWT_SECRET` och `LOGIN_RATE_LIMIT_SECRET`. Skapa två separata nycklar genom att köra `openssl rand -base64 32` två gånger. Lägg respektive värde i din ignorerade `.env`-fil i projektroten. Dela eller committa inte filen. Behåll nycklarna vid framtida starter.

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
IFS= read -rsp 'Första ADMIN-lösenord: ' APP_BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export APP_BOOTSTRAP_ADMIN_PASSWORD
./mvnw -Dspring-boot.run.main-class=se.lernia.snowy.bootstrap.BootstrapAdminApplication \
  -Dspring-boot.run.arguments='--app.bootstrap-admin.enabled=true --bootstrap-admin' \
  spring-boot:run
unset APP_BOOTSTRAP_ADMIN_PASSWORD
```

Använd ett personligt, säkert lösenord. Lösenordet för den första ADMIN-användaren måste innehålla minst 8 Unicode-kodpunkter och får vara högst 72 byte i UTF-8. Det får inte bestå av enbart blanksteg. Lösenordet trimmas eller normaliseras inte. Miljövariablerna med organisations- och användaruppgifter lagras endast i den aktuella terminalsessionen; använd en skyddad hemlighetshanterare om din miljö erbjuder det.

Manuell bootstrap körs som en separat process utan webbserver. Den kräver bootstrap-startklassen, `--app.bootstrap-admin.enabled=true` och `--bootstrap-admin`. Båda körsätten använder samma BCrypt-encoder och lösenordspolicy som backend.

Om databasen redan innehåller minst en organisation eller användare avbryts den manuella processen med ett tydligt fel. Kör den inte igen mot en redan initialiserad databas och radera inte data för att försöka starta om den.

### Kontrollera resultatet och logga in

Vid lyckad körning avslutas Maven-processen utan fel och loggen visar att bootstrap-applikationen startat. Kontrollera att databasen innehåller en organisation och att e-postadressen har rollen `ADMIN` och är aktiv. Om du kör i Git Bash där `.env`-variablerna fortfarande är inlästa kan du kontrollera säkert utan att visa lösenord eller hash:

```bash
docker compose -f ../docker-compose.yml exec database psql -U "$DB_USER" -d "$DB_NAME" \
  -c "SELECT o.name, u.email, u.role, u.enabled FROM organizations o JOIN users u ON u.organization_id = o.id;"
```

Lösenordsfältet i databasen innehåller en BCrypt-hash, aldrig lösenordet i klartext.

Starta därefter Snowy från projektroten i Git Bash:

```bash
bash dev.sh
```

Öppna [http://localhost:5173/logga-in](http://localhost:5173/logga-in) och logga in med kontot som du skapade via bootstrap. Behåll samma `JWT_SECRET` vid framtida starter.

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
- Node.js och npm (om du kör Vite direkt på datorn)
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

AI-chatten kräver `GEMINI_API_KEY` och Spring-profilen `gemini`. Sätt `SPRING_PROFILES_ACTIVE=gemini` i rotens `.env`. Om utvecklingsmiljön körs, stoppa den med `Ctrl+C` och kör `bash dev.sh` igen. För den paketerade appen använder du `docker compose up -d --build backend`. Om du kör backend direkt på datorn laddar du in miljövariablerna och kör `./mvnw spring-boot:run -Dspring-boot.run.profiles=gemini`.

Logga in som `AGENT` eller `ADMIN` och öppna **AI-chatt**. Om du startar Vite direkt på datorn behöver du även sätta `VITE_USE_MOCK_API=false` i `frontend/.env`.

Fråga ”Hur ser läget ut idag?” för att få genomsnittligt uppmätt snödjup och en summering av väglag och kommentarer sedan midnatt svensk tid. Snödjupssnittet räknas på hela perioden. Textsammanfattningen och rapportlänkarna använder upp till de 20 senaste rapporterna. Säg ”de senaste 24 timmarna” för att använda ett rullande tidsfönster. Öppna **Rapporter i underlaget** och välj en rapport för att se den och bilden direkt i chatten. För SMHI-prognosen kan du fråga ”Hur mycket nederbörd väntas i genomsnitt per ort de kommande 24 timmarna?” eller be om båda i samma fråga.

För ett direkt API-test, logga in via `POST /api/v1/auth/login` med `Content-Type: application/json`, `Origin` exakt lika med `FRONTEND_URL` och `X-Snowy-CSRF: 1`. Använd svarets `accessToken` som Bearer-token när du skickar följande JSON med `Content-Type: application/json` till `POST /api/v1/agent/queries`.

```json
{
  "question": "Hur mycket nederbörd väntas i genomsnitt per timme i Bergsviken resten av dagen?"
}
```

### 2. Starta hela Snowy för utveckling

Starta Docker Desktop och kör från projektets rot:

```bash
bash dev.sh
```

Skriptet startar PostgreSQL, Spring Boot och Vite. Öppna [Snowy på port 5173](http://localhost:5173/logga-in). Vite uppdaterar sidan när du sparar React-kod. Compose bygger om och startar om backend när du ändrar Java-kod. Stoppa utvecklingsmiljön med `Ctrl+C`.

### 3. Bygg och starta den paketerade appen

För lokal HTTP, sätt `FRONTEND_URL=http://localhost:8080` och `SESSION_COOKIE_SECURE=false` i projektrotens `.env`. Kör från projektroten:

```bash
docker compose up -d --build backend
```

Docker bygger React och paketerar filerna i Spring Boots JAR. Öppna [Snowy på port 8080](http://localhost:8080/logga-in). API:t finns på samma adress under `/api/v1`. Om Snowy publiceras via en proxy, ange den publika webbadressen som `FRONTEND_URL` i serverns `.env`.

### Kör Vite lokalt

För att köra Vite direkt på datorn, till exempel för mobiltesterna nedan, använd:

```bash
cd frontend
npm ci
npm run dev
```

Frontend: http://localhost:5173

SMHI-prognoser visas på kartan när du är inloggad mot backend. Väderpanelen fungerar även i produktionsbygget som serveras från Spring Boot.

#### Mock-API

Developer 2:s backend har rapport-API med bildhantering, 
filtrering, manuell bekräftelse och mätförfrågningar, 
inklusive slutförande med en ny rapport.
Backend och mock stöder `POST /api/v1/auth/login`, `/api/v1/auth/refresh` och `/api/v1/auth/logout`.
Integration och gemensam verifiering av rapporthantering, autentisering, mottagarbehörighet och notifieringar återstår.
Se integrationsdokumentationen under docs/. Med VITE_USE_MOCK_API=true i frontend/.env besvaras API-anropen av en mock i minnet (frontend/src/services/mock/mockServer.ts) 
som följer docs/api-contract.md. Data försvinner när sidan laddas om. 
För riktig inloggning mot backend krävs VITE_USE_MOCK_API=false och en aktiv användare i databasen. 
Den första ADMIN-användaren skapas via bootstrap. Mockkontona och lösenordet root fungerar inte automatiskt mot backend.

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
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```

Databasinnehållet bevaras i en Docker-volume.

## Produktion med Docker och Coolify

Bygg från **repositoryts rot**, med `backend/Dockerfile` och hela repositoryt som byggkontext:

```bash
docker build -f backend/Dockerfile -t snowy:production .
```

Slutsteget innehåller Java 25 och en Spring Boot-JAR med den byggda React-appen. Frontend och `/api/v1` serveras från samma ursprung på port `8080`; ingen separat Vite-server behövs. Dockerbygget sätter `VITE_API_URL` till tom sträng och `VITE_USE_MOCK_API=false`. Dessa är byggtidsvärden, inte runtime-inställningar. Bygget hoppar över backendtester och ersätter inte separat verifiering.

I Coolify: använd Dockerfile-bygge, repositoryroten som baskatalog/byggkontext och `backend/Dockerfile` som Dockerfile. Använd slutsteget, inte `frontend-dev` eller `backend-dev`. Ange containerport `8080`, koppla den publika HTTPS-domänen till applikationen och behåll Dockerfilens startkommando. Lägg servervariabler och hemligheter i applikationens runtime-konfiguration; `.env` följer inte med imagen. Databas och Garage måste vara nåbara från applikationens containernätverk.

### Runtime-konfiguration

| Variabel | Krav och värde |
| --- | --- |
| `DB_URL` | **Krävs.** JDBC-adress till PostgreSQL, exempelvis `jdbc:postgresql://<databasvärd>:5432/<databasnamn>`. Använd databasens interna värdnamn, inte `localhost` i appcontainern. Lägg till TLS-inställningar enligt databasleverantörens krav. |
| `DB_USER`, `DB_PASSWORD` | **Krävs.** Databaskonto och hemligt lösenord. Kontot måste kunna köra Flyway-migreringarna. |
| `FRONTEND_URL` | **Krävs.** Appens publika ursprung, exempelvis `https://snowy.example.invalid`, utan sökväg. |
| `JWT_SECRET` | **Krävs.** Minst 32 kryptografiskt slumpmässiga byte, Base64-kodade. Generera enligt bootstrap-avsnittet. Använd samma nyckel på alla instanser mellan planerade nyckelbyten. Byte ogiltigförklarar tidigare JWT men påverkar inte refresh-sessioner. Se [versionsbyte och rollback](#versionsbyte-och-rollback). |
| `LOGIN_RATE_LIMIT_SECRET` | **Krävs.** Separat Base64-kodad nyckel med minst 32 slumpmässiga byte efter avkodning. Får inte vara samma som `JWT_SECRET`. Behåll samma nyckel mellan omstarter och instanser. |
| `PORT` | Valfri; standard `8080`. Vid ändring måste även Coolifys målport och hälsokontroll ändras. |
| `JWT_ISSUER`, `JWT_AUDIENCE` | Valfria; standard `snowy` respektive `snowy-api`. |
| `IMAGE_STORAGE_PROVIDER` | Standard `local`. Sätt `s3` för Garage och ange **alla fem** `IMAGE_STORAGE_S3_*`-variabler i [Garage-avsnittet](#s3-kompatibel-bildlagring-för-garage-stage-3b). |
| `IMAGE_STORAGE_LOCAL_DIRECTORY`, `IMAGE_STORAGE_TEMP_DIRECTORY`, `IMAGE_VALIDATION_MAX_CONCURRENT` | Valfria inställningar enligt [lokal bildlagring](#lokal-bildlagring-stage-3a). Staging måste vara skrivbar även med S3. Lokal permanent bildlagring kräver en beständig volym; containerfilsystemet räcker inte. |
| `SPRING_PROFILES_ACTIVE`, `GEMINI_API_KEY` | Krävs **endast för Gemini-chatten**: aktivera profilen `gemini` och ange API-nyckeln som hemlighet. Utan profilen är AI-chatmodellen avstängd. |
| `GEMINI_MODEL` | Valfri med `gemini`; standard `gemini-3.1-flash-lite`. Modellåtkomst och kvot måste verifieras för den använda nyckeln. |

`DB_NAME` används av lokal Compose för att skapa databasen och bygga dess JDBC-adress; den är inte en separat runtime-variabel för Spring Boot. Skapa produktionsdatabasen separat med beständig lagring och säkerhetskopiering. Flyway kör automatiskt väntande migreringar vid start (nu V1–V12); Hibernate validerar sedan schemat med `ddl-auto=validate`. Ändra inte redan tillämpade migreringar. En tom installation behöver också första ADMIN enligt [bootstrap-instruktionerna](docs/bootstrap-admin.md).

För Garage krävs en redan skapad privat bucket, rätt region, nåbar S3-endpoint och nycklar med rättigheter för läsning, uppladdning och borttagning. Path-style används. Kontrollera även stödet för villkorad PUT enligt Garage-avsnittet. En lyckad appstart verifierar inte Garage-anslutningen. Gemini-konfigurationen aktiverar väderchatten.

### Versionsbyte och rollback

**Använd ett underhållsfönster vid införandet av sessionshantering och vid återgång över samma versionsgräns.** En vanlig rolling update i Coolify är osäker om båda versionerna kan behandla anrop mot gemensam PostgreSQL. Med samma signeringsnyckel kan äldre kod godta en JWT även efter utloggning fram till tokenens utgång eftersom äldre kod inte kontrollerar `sid` eller återkallning. Ett lösenordsbyte via en gammal instans kan dessutom lämna andra sessioner förnybara i upp till 120 timmar. Enbart nyckelbyte eller blockering av `/auth` löser inte båda problemen.

#### Införande

1. **Förbered.** Utse en ansvarig med åtkomst till Coolify, trafikstyrningen och en databasadministratör. Identifiera alla instanser, interna anropsvägar och andra processer som kan ändra konton. Välj en versionsmärkt image med matchande frontend och backend samt en reservversion som stöder sessionskontrollerna och aktuellt schema. Säkerställ en verifierad, skyddad säkerhetskopia. Informera om avbrott och ny inloggning.
2. **Stäng trafiken före bytet.** Pausa automatiska driftsättningar och återstarter av gamla versioner. Lägg underhållsspärren framför hela appen, inklusive API, alternativa domäner och direkt intern åtkomst. Stoppa även administrativa skrivningar. Låt pågående anrop och transaktioner slutföras eller avbryt dem och verifiera utfallet. Stoppa alla gamla repliker. Kontrollera i Coolify, proxyn och PostgreSQL att inga gamla processer, routningsmål eller skrivtransaktioner återstår. Avbryt bytet med spärren kvar om isoleringen inte kan bekräftas.
3. **Byt version bakom spärren.** Sätt en ny unik `JWT_SECRET` som skyddad runtime-variabel på samtliga nya instanser innan de startas. Kontrollera samma hemlighetsversion utan att logga värdet. Behåll separat `LOGIN_RATE_LIMIT_SECRET`. Starta en ny instans isolerat och verifiera att Flyway har tillämpat både rapport- och sessionsmigrationen samt eventuella senare migrationer. Kontrollera schemavalideringen. Vid första införandet ska sessionstabellen vara tom. Om tidigare försök eller blandad drift kan ha lämnat sessioner, genomför den administrativa återkallningen nedan före trafik. Starta sedan resterande repliker med samma image och konfiguration.
4. **Verifiera innan öppning.** Tillåt bara kontrollerad verifiering mot nya instanser. Kontrollera version och hälsa per replik. Kontrollera att äldre JWT utan `sid` och JWT från föregående nyckel nekas med 401. Med särskilda kontrollkonton, verifiera inloggning, refresh och utloggning över olika repliker. Efter logout ska både tidigare JWT och refresh nekas. Byt lösenord med två sessioner och kontrollera att den andra förlorar både åtkomst och förnyelse medan den aktuella finns kvar. Skydda testuppgifter och tokens från loggar. Avsluta kontrollsessionerna. Öppna först när enbart godkända instanser är nåbara och återaktivera automation utan möjlighet att återstarta gamla versioner.

#### Administrativ återkallning och säker rollback

- **Vid fel eller upptäckt versionsöverlapp**, stäng alla anropsvägar och stoppa samtliga instanser enligt steg 2. Utred överlappande kontoändringar. Utgå från att befintliga sessioner kan vara osäkra. Återkallning reparerar inte obehöriga ändringar som redan har sparats.
- **Databasadministratören** kontrollerar rätt databas, schema och Flyway-status. Om sessionsmigrationen är installerad ska administratören under skrivstopp i en transaktion sätta `auth_sessions.revoked_at` till PostgreSQLs `clock_timestamp()` för alla rader där `revoked_at IS NULL`. Bevara redan återkallade rader och historiken i `used_refresh_tokens`. Bekräfta commit och kontrollera i en ny transaktion att noll rader har `revoked_at IS NULL`. Vid okänt utfall eller ofullständig migration förblir trafiken stängd tills databasläget verifierats. Före sessionsmigrationen finns inga Snowy-sessionstabeller att återkalla i.
- **Coolify-ansvarig** väljer en kompatibel reservversion med samma kontroll av sessioner och återkallning vid användarändringar. Följ steg 3–4 med ytterligare en helt ny gemensam signeringsnyckel. Återanvänd aldrig en äldre nyckel eller gamla hemligheter från en sparad driftsättning. Alla behöver logga in på nytt. En kvarvarande cookie kan inte förnya en återkallad session.
- **Saknas en kompatibel reservversion**, behåll underhållsläget och driftsätt en rättad version framåt. En äldre version utan sessionskontroller får inte öppnas för trafik, även om nyckeln har bytts. Kontrollera också Flyway-kompatibilitet innan en äldre image startas. Behåll migrationerna och Flyway-historiken. Radera inga tabeller och återläs inte en äldre databas som applikationsrollback. Det kan återuppliva sessioner och återställa gamla lösenord eller förlora verksamhetsdata. Bevara användare, organisationer, lösenordshashar och verksamhetsdata i den aktuella databasen.

### HTTPS och kontroll efter driftsättning

Använd ett giltigt, betrott HTTPS-certifikat för den publika domänen. Webbläsarens kamera- och geolokaliseringsfunktioner kräver säker kontext och användarens tillstånd; HTTP-undantaget för lokal utveckling gäller inte en publik server. Tillåt multipart-anrop upp till backendens gräns på `11000000` byte i proxyn (bilden får vara högst `10000000` byte).

1. Kontrollera startloggen för lyckade Flyway-migreringar och schemavalidering. Konfigurera en HTTP-hälsokontroll mot `/actuator/health` på containerporten; kontrollera HTTP `200` och `status: UP`. Detta är inte ett fullständigt test av Garage eller Gemini.
2. Öppna `/logga-in` via HTTPS och kontrollera att direktlänk och omladdning fungerar. Logga in med ett provisionerat konto; mockkonton gäller inte i produktion.
3. Skapa en avsiktlig kontrollrapport med bild, manuellt snödjup och position. Kontrollera sparning, bildhämtning och att innehållet finns kvar efter omladdning. Prova kamera och position på den avsedda mobilen.
4. Om Gemini aktiverats, prova AI-chatten som `AGENT` eller `ADMIN`. Bekräfta integrationerna i driftmiljön innan de betraktas som fungerande.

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

Frontend, från `frontend/`. `npm test` kör testerna (Vitest) en gång; `npm run test:watch` kör om dem vid varje ändring.

```bash
npm test
npm run build
npm run lint
```

## CI/CD

### Före push (git hook)
`npm ci` i `frontend/` slår på hooken automatiskt. Jobbar du bara med backend, eller har egna hooks, slå på den en gång per klon:

    git config core.hooksPath .githooks

Vid `git push` körs samma kontroller som i CI för de delar branchen ändrar. Backend kräver att Docker är igång. Hooken använder en egen testdatabas (`snowy-report-test-db`). Den stoppar push med ocommittade ändringar. Hoppa över i nödfall med `git push --no-verify`.

### CI (GitHub Actions)
Körs för varje pull request och vid push till `main`:

| Kontroll | Körs vid ändring i | Kör |
|---|---|---|
| frontend | `frontend/` | `npm ci`, lint, test, build |
| backend | `backend/`, `docs/openapi.yaml` | `./mvnw -B verify` (Java 25, PostgreSQL i Docker) |

Inga hemligheter behövs, och testerna anropar varken Gemini eller SMHI. Med branch protection på `main` stoppar en röd kontroll merge.

> Ta bort `paths`-filtren innan kontrollerna görs obligatoriska, annars fastnar PR:er som bara ändrar ena delen.

### CD (Coolify)
Vid push till `main` skickar GitHub en webhook till Coolify, som bygger och driftsätter appen automatiskt: https://snowy.coolify.fungover.org. Mer i [docs/deployment.md](docs/deployment.md).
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

Routes definieras i `frontend/src/App.tsx`.

| Sökväg | Sida | Navbar | Åtkomst |
| --- | --- | --- | --- |
| `/` | Skickar vidare: USER till `/forfragningar`, AGENT och ADMIN till `/karta` | – | Inloggade |
| `/karta` | Karta | Visas | Inloggade |
| `/rapport/ny` | Ny mätning | Dold | Inloggade |
| `/rapporter` | Mätningar i ett område | Visas | Inloggade |
| `/rapporter/:id` | Rapport | Visas | Inloggade |
| `/rapporter/:id/forfragan` | Nytt uppdrag utifrån en rapport | Visas | AGENT och ADMIN |
| `/forfragningar` | Uppdrag | Visas | Inloggade |
| `/forfragningar/ny` | Nytt uppdrag | Visas | AGENT och ADMIN |
| `/forfragningar/:id` | Ett uppdrag | Visas | Inloggade |
| `/forfragningar/:id/utfor` | Utför uppdrag (ny mätning) | Dold | Inloggade |
| `/vader` | Väder idag | Visas | AGENT och ADMIN |
| `/ai-chatt` | AI-chatt | Visas | AGENT och ADMIN |
| `/profil` | Profil | Visas | Inloggade |
| `/profil/losenord` | Byt lösenord | Visas | Inloggade |
| `/admin/anvandare` | Användare | Visas | ADMIN |
| `/admin/anvandare/ny` | Lägg till användare | Visas | ADMIN |
| `/admin/anvandare/:id` | En användare | Visas | ADMIN |
| `/logga-in` | Logga in | Dold | Alla |
| `*` | Sidan hittades inte (404) | Visas | Alla |

Navbaren har flikarna Karta, Uppdrag och Profil. AGENT och ADMIN har även AI-chatt, och för ADMIN ersätts Profil av Admin. Den som saknar rätt roll för en sida skickas till `/`. Alla sidor utom inloggning och 404 kräver inloggning; utloggade användare och användare vars session gått ut efter kontroll av eventuell förnyelse skickas till inloggningen. Rollkontrollen i frontend döljer bara gränssnitt. Backend kontrollerar alltid behörigheten.

## Säkerhet

Lokala `.env`-filer, lösenord och API-nycklar ska aldrig committas till GitHub.

### Sessionshantering

USER, AGENT och ADMIN har samma sessionsregler. JWT lagras i minnet och gäller högst 15 minuter. **Vid driftsättningen kräver äldre JWT utan `sid` ny inloggning.** PostgreSQL sätter en fast sluttid 120 timmar efter inloggningen. Förnyelse roterar refresh token utan att flytta sluttiden. Återanvändning av en förbrukad token återkallar sessionen.

| Körläge | FRONTEND_URL | SESSION_COOKIE_SECURE |
| --- | --- | --- |
| Lokal Vite över HTTP, inklusive `bash dev.sh` | `http://localhost:5173` | `false` för lokal HTTP |
| Paketerad app över lokal HTTP | `http://localhost:8080` | `false` för lokal HTTP |
| Produktion | Exakt publik HTTPS-origin, exempelvis `https://snowy.example.org` | `true` (standard) |

Ange värdena i projektrotens `.env` och starta om backend eller återskapa containern vid byte. Utvecklingsfilen `docker-compose.dev.yml` låser frontendadressen till port 5173 och ärver cookieinställningen. Använd samma värdnamn för frontend och API. Ange en enda origin utan sökväg eller avslutande snedstreck. Undantaget för osäkra cookies accepteras bara för HTTP på localhost, 127.0.0.1 eller [::1]. Använd HTTPS och helst samma origin i produktion.

Login, refresh och logout kräver exakt `Origin` och `X-Snowy-CSRF: 1`. Klienten skickar dessa anrop med `credentials: include`. Webbläsaren hanterar cookien `SnowyRefresh` med HttpOnly, SameSite=Strict och sökvägen `/api/v1/auth`. Med Web Locks återställs sessionen efter omladdning eller omstart via refresh och `GET /api/v1/users/me`. Utan Web Locks krävs ny inloggning efter omladdning eller när JWT går ut. Vid osäker rotation krävs också ny inloggning. Se [API-kontraktet](docs/api-contract.md#browser-sessions).

Bekräftad utloggning avslutar den aktuella webbläsarsessionen i alla flikar. Lösenordsbyte återkallar övriga sessioner. Inaktivering och logisk borttagning återkallar samtliga sessioner. Återaktivering kräver ny inloggning. Rollbyte får effekt vid nästa skyddade anrop och behåller sessionerna.

#### Återställ ett lokalt inloggningslås

Utan Web Locks använder Snowy IndexedDB för att samordna manuell inloggning och utloggning mellan flikar på samma origin. Om Snowy visar ett kvarstående låsfel vid inloggning eller utloggning gäller följande.

1. Låt pågående åtgärder bli klara. Stäng därefter övriga Snowy-flikar.
2. Välj **Återställ lokalt lås** och bekräfta med **Återställ låset**. En öppen anslutning kan blockera återställningen. En blockerad begäran genomförs inte senare av sig själv.
3. Läs beskedet. Om låset återställts eller redan är borta måste du själv välja nästa åtgärd. Vid obekräftad utloggning väljer du **Försök logga ut igen**.

**Lokal återställning bekräftar ingen utloggning.** Den ändrar varken sessionsmarkören eller refresh-cookien och skickar inga autentiseringsanrop. Radera inte webbplatsdata för att kringgå ett lås. Då kan möjligheten att slutföra en utloggning gå förlorad.

| Låstillstånd | Vad Snowy kan göra |
|---|---|
| `ready` | Inget autentiseringsanrop har skickats. Ett övergivet lås kan återställas efter exklusiv kontroll. |
| `sending` | Anropet kan fortfarande påverka cookien. Snowy lämnar låset orört även efter en omstart. |
| `finished` | Anropet har avslutats lokalt. Ett övergivet lås kan återställas efter exklusiv kontroll oavsett om autentiseringen lyckades. |

**Kvarstående begränsning:** Övergivna `sending`-poster, äldre booleska låsposter och poster utan känt tillstånd kan fortsätta blockera inloggning och utloggning. Om problemet kvarstår, kontakta administratören. Ange tidpunkt och vilket steg som avbröts. Skicka aldrig lösenord, token eller cookies.

Mocken simulerar en egen cookie per klient i minnet. Den delar inte sessioner mellan flikar och förlorar dem vid omladdning. Verkliga cookieattribut, beständighet och samordning mellan flikar behöver verifieras i webbläsare mot backend.

V10 (`V10__add_report_edited_at.sql`) lägger till `reports.edited_at`. V11 (`V11__remove_report_image_analysis.sql`) tar bort kolumnerna för rapportbildsanalys. V12 (`V12__create_auth_sessions.sql`) skapar [sessionstabellerna](docs/database-model.md#authentication-sessions).

### Begränsning av inloggningsförsök

Inloggningsspärren är implementerad i backend, frontend och mock-API. Flyway V9 (`V9__create_login_attempts.sql`) lagrar räknare i PostgreSQL. Mocken använder en gemensam simulerad klient-IP och lagrar räknarna i minnet tills sidan laddas om.

**Befintlig lokal miljö**

Vanlig backendstart kräver `LOGIN_RATE_LIMIT_SECRET`. Lägg till variabeln i projektrotens `.env` med ett nygenererat värde från `openssl rand -base64 32`. Värdet ska vara Base64-kodat och innehålla minst 32 slumpmässiga byte efter avkodning. Behåll befintlig `JWT_SECRET` separat. Läs in miljön på nytt och starta om backend i IntelliJ eller återskapa backendcontainern med `docker compose up -d --build backend`. En saknad, ogiltig, för kort eller återanvänd nyckel stoppar vanlig backendstart. Manuell bootstrap kan köras utan spärrnyckeln. Backendtesterna använder ett separat, offentligt testvärde i `backend/src/test/resources/config/application.properties`. Värdet är bara för test. Det behövs ingen drifthemlighet i GitHub Actions.

För varje kombination av normaliserad e-postadress och klientens IP-adress startar det första misslyckandet en period på 15 minuter. De två första misslyckandena ger HTTP 401. Det tredje inom perioden ger direkt HTTP 429 och spärrar kombinationen i 15 minuter. Nya försök förlänger inte spärren. Lyckad inloggning före spärren återställer räknaren. Efter spärren, eller när perioden löper ut utan spärr, finns tre nya försök. Kontot förblir oförändrat.

Vid spärr anger `Retry-After` återstående sekunder avrundade uppåt. Den befintliga felbannern visar följande meddelande utan nedräkning.

> För många inloggningsförsök. Försök igen senare.

Se [API-kontraktet](docs/api-contract.md#login-rate-limit) och [databasmodellen](docs/database-model.md#login-attempts).

**Inför driftsättning**

- Alla backendinstanser ska använda samma PostgreSQL-databas och samma separata, slumpgenererade serverhemlighet för HMAC-SHA-256. Förvara den i en skyddad hemlighetshanterare. Återanvänd aldrig JWT-hemligheten. Exponera inte nyckeln i klienten, loggar eller Git. Samordna nyckelbyte mellan instanserna eftersom ett byte ändrar identifierarna för pågående spärrar.
- Med `server.forward-headers-strategy=none` använder backend `getRemoteAddr()` och ignorerar inkommande `Forwarded` och `X-Forwarded-For`. Om en proxy införs ser backend med dagens inställning proxyns adress. Innan vidarebefordrade adresser aktiveras ska nätverket begränsa åtkomst till backend till godkända proxyservrar. Gränsproxyn måste ta bort klientens vidarebefordrade adresshuvuden och sätta verifierade värden. Lita bara på konfigurerade proxyled. Vid flera led, följ kedjan från närmaste betrodda proxy till första obetrodda adress. Använd samma kanoniska IP-format på alla instanser.
- Flera IP-adresser ger separata räknare för samma konto. Personer bakom samma publika IP-adress delar däremot spärr om de använder samma e-postadress. Många olika kombinationer kan få tabellen att växa snabbt, även för okända konton. Inför publik drift behövs övergripande trafikbegränsning vid ingången till tjänsten samt övervakning av tabellstorlek och städning.
- Inloggning håller en databasanslutning under BCrypt-kontrollen. Anrop som väntar på samma radlås kan samtidigt ta övriga anslutningar och fördröja andra funktioner. Belastningstesta före publik drift och övervaka aktiva anslutningar, kötid och timeoutfel i HikariCP. Utvärdera separat kapacitet för inloggning vid behov.

## Lokal bildlagring (Stage 3A)

`IMAGE_STORAGE_PROVIDER=local` är standard. Alternativet `s3` beskrivs nedan;
andra providervärden stoppar uppstarten. Bilder exponeras inte som statiska resurser.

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
inte automatiskt en saknad rapport. Rapportservicen använder lagringen för
HTTP-uppladdning, bildbyte och behörighetskontrollerad bildhämtning.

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
städning ingår inte. HTTP/multipart-validering och uppladdningsgränser finns i
backend; proxy- och containergränser behöver kontrolleras för driftmiljön.

Databasoberoende bildtester, från `backend/` med Java 25:

```powershell
.\mvnw.cmd "-Dtest=ImageDecoderTests,ImageValidatorTests,LocalImageStorageServiceTests,ImageStorageConfigTests,ApiJsonConfigTests" test
```

Full verifiering använder endast den isolerade testdatabasen enligt
`scripts/report-persistence-tests.txt`. Bildtester använder temporära kataloger,
och fulla kontexttester tvingar lokal testlagring oberoende av driftvariabler.
Symlänktestet rapporteras överhoppat om plattformen inte tillåter skapandet.
Fixtureursprung och licenser finns i `backend/src/test/resources/images/README.txt`.

Decoderkompatibilitet och PNG-minnesskydd verifieras av `ImageDecoderTests`.
Testerna använder riktiga bildfiler och en separat JVM med begränsad heap.

## S3-kompatibel bildlagring för Garage (Stage 3B)

För Docker Compose, sätt `IMAGE_STORAGE_PROVIDER=s3` och fyll i följande fem
värden i projektets `.env`. S3-adressen ska kunna nås från backendcontainern.

| Variabel | Betydelse |
| --- | --- |
| `IMAGE_STORAGE_S3_ENDPOINT` | Garage S3-API:s fullständiga HTTP(S)-adress; använd HTTPS i drift |
| `IMAGE_STORAGE_S3_REGION` | Regionen som konfigurerats i Garage |
| `IMAGE_STORAGE_S3_BUCKET` | Befintlig privat bucket |
| `IMAGE_STORAGE_S3_ACCESS_KEY` | Access key med läs- och skrivrättighet till denna bucket |
| `IMAGE_STORAGE_S3_SECRET_KEY` | Tillhörande hemlig nyckel, endast i lokal miljökonfiguration |

Alla fem värden krävs vid `s3`. AWS:s standardkedja för credentials används inte.
Skapa bucket och behörigheter separat; aktivera inte publik webbåtkomst eller
anonym läsning. Applikationen skickar inga publika ACL:er och skapar inga publika
URL:er. Privata objekt förutsätter att bucketens behörigheter är korrekt satta.
Ingen anslutning till Garage görs vid uppstart.

Om ni flyttar befintliga rapportbilder, pausa nya uppladdningar och låt pågående uppladdningar bli klara. Stoppa sedan backend och kopiera `uploads/images` till bucketen med samma bildnycklar. Starta backend med `IMAGE_STORAGE_PROVIDER=s3` först när kopieringen är klar.

Starta om med `bash dev.sh` för utvecklingsmiljön. För den paketerade appen kör du `docker compose up -d backend` från projektroten.

Skapa en testrapport med en bild och öppna bilden i appen för att prova anslutningen.
Vid lokal körning utan Docker behöver du exportera värdena till Spring Boot-processen
eller ange dem i IntelliJ. Stagingkatalogen används även med S3.

AWS SDK for Java v2 är låst till **2.60.2** med synkron `S3Client` och
`url-connection-client`. Path-style används. Tidsgränser: anslutning 5 sekunder,
socketläsning 30 sekunder, anropsförsök 45 sekunder och hela SDK-anropet 60 sekunder.
Anroparen måste fortfarande stänga `ImageContent` efter läsning.

Originalbytes bevaras; uppladdningen buffrar högst befintlig bildgräns på 10 MB
(plus SDK-kopia) och kontrollerar stagingfilens längd. Varje PUT skickar
`If-None-Match: *`. Garage-versionen måste stödja detta atomära villkor innan
lagringen tas i bruk. En lokal HTTP-testserver verifierar headern och kollisionsflödet,
men verifierar inte en riktig Garage-installation. Ingen HEAD-kontroll eller
ovillkorad uppladdning används som reservlösning.

Kollisioner och osäkra uppladdningsutfall ger lagringsfel utan automatisk radering.
Ett avbrutet svar efter lyckad uppladdning kan därför lämna ett oanvänt objekt;
automatisk städning ingår inte. API-kontraktet och rapportflödet ändras inte här.

Berörda tester, utan databas eller extern lagring, från `backend/` med Java 25:

```powershell
.\mvnw.cmd "-Dtest=ImageStorageConfigTests,S3ImageStorageServiceTests,S3ImageStorageHttpTests,LocalImageStorageServiceTests" test
```
