# Repository Guidelines

## Project Purpose

Snowy is an internal municipal winter road reporting application using geolocation, manually measured snow depth, image analysis, and AI-assisted decision support. The MVP is intended for municipal employees, not public crowdsourcing.

## Project Structure & Module Organization

Snowy is a snow and road condition reporting application with a Spring Boot backend, React/TypeScript frontend, and PostgreSQL database.

- `backend/src/main/java/se/lernia/snowy/`: application code and Spring configuration.
- `backend/src/main/resources/`: application properties; add Flyway migrations under `db/migration/`.
- `backend/src/test/java/`: backend tests, mirroring application packages.
- `frontend/src/`: React components and plain CSS.
- `frontend/src/services/`: API helpers. `api.ts` is the shared HTTP client; feature functions live in one file per area, such as `reports.ts` and `users.ts`.
- `frontend/src/types/`: shared TypeScript types, such as the API contract types in `api.ts`.
- `frontend/src/assets/` and `frontend/public/`: bundled and public assets.
- `docker-compose.yml`: local backend and PostgreSQL services.

## Build, Test, and Development Commands

Use Java 25, as specified by `backend/pom.xml` and the Dockerfile; README references to Java 21 are outdated.

From the repository root:

- `docker compose up -d --build`: build and start backend (port 8080) and database.
- `docker compose up -d database`: start only PostgreSQL for local backend development.
- `docker compose down`: stop services while retaining database volume data.

From `frontend/`:

- `npm ci`: install locked dependencies.
- `npm run dev`: start Vite on port 5173.
- `npm run build`: run TypeScript checks and create a production build.
- `npm run lint`: run ESLint, including React Hooks rules.
- `npm test`: run the frontend tests once with Vitest; `npm run test:watch` reruns them on every change.

From `backend/`, use `./mvnw clean verify` to build and test or `./mvnw spring-boot:run` to run locally. On Windows PowerShell, use `.\mvnw.cmd`. Start PostgreSQL and load root `.env` variables into the process environment first.

## Coding Style & Naming Conventions

Match surrounding indentation: application files generally use four spaces, while generated Java files use tabs and frontend configuration uses two spaces. TypeScript uses single quotes and omits semicolons. Use PascalCase for React components and Java classes, camelCase for functions and variables, and lowercase Java packages. Style with plain CSS. ESLint is configured; no dedicated formatter is configured.

## Frontend UI Patterns

- Design mobile-first for a 390px width. Touch targets must be at least 44px.
- Follow the approved wireframes. Do not invent a new visual style.
- Use the graphic profile colors: Blue `#1F5FBF` for brand, primary buttons, and focus, with `#174A99` on press; Ink `#14171A` for text and headings; Snow `#F7F9FB` for backgrounds; Ember Orange `#F2842B` for accents and highlights; Mist `#DDE3E9` for dividers and subtle fills; Steel `#7D8894` for borders, icons, and disabled states; Slate `#4B5560` for secondary text; Alert Red `#D92D20` for errors and destructive actions.
- Use Outfit (SemiBold 600, Bold 700) for headings only, and Inter (Regular 400, Medium 500, SemiBold 600) for body text, labels, buttons, and forms. Self-host the fonts as woff2 files in `frontend/src/assets/fonts/`; never load them from Google Fonts.
- Define colors, typefaces, spacing, and font sizes as CSS variables in one shared file and reuse them.
- Write all user-facing text in Swedish. Code, identifiers, and comments stay in English.
- Show a loading state for every async action and disable the triggering button until it finishes to prevent duplicate submissions.
- Use a spinner for actions such as buttons and submissions, and a skeleton for the first load of lists and pages. Do not replace already visible content with a spinner when refreshing.
- Give every list an empty state that explains what is missing and what the user can do.
- Show every error to the user in Swedish. Never fail silently, and never show raw error messages or stack traces.
- Show validation errors next to the field. Show network and server errors as a message with a retry option. Use a full-screen error only when the page cannot be used at all.
- Keep everything the user entered on error, including the selected image.
- Use inline messages and banners instead of a toast library, since new dependencies require approval.
- Never show a report as saved before the server confirms it. Do not use optimistic updates when creating or editing reports.
- Label AI results clearly as suggestions for the user to confirm or correct. The report flow must work when the AI service is unavailable.
- If location or camera access is denied or unavailable, explain why it is needed and how to enable it. Never show a broken map or a blank screen.
- Use real buttons, links, and labelled inputs. Never put click handlers on `div` elements. Give icon-only buttons an `aria-label`. Keep text contrast at least 4.5:1.
- Hide controls the user's role (USER, AGENT, ADMIN) cannot use, but never rely on the UI for security. The backend always enforces permissions.
- Route all backend calls through the API helpers in `services/`, which send every request through the shared client in `services/api.ts`. Components never call `fetch` directly.

## Testing Guidelines

Backend tests use JUnit Jupiter and Spring Boot testing support. Follow `*Tests.java` naming, such as `SnowyApplicationTests`. The context-loading test requires database configuration.

Frontend tests use Vitest with jsdom and Testing Library (`@testing-library/react`, `user-event`, `jest-dom`). Put test files next to the code as `*.test.ts` or `*.test.tsx`, and import `describe`, `it`, `expect` and `vi` from `vitest`. Mock the `services/` modules with `vi.mock` instead of calling the network or the mock server; shared setup lives in `frontend/src/test/setup.ts`. Do not change app code to make a test pass. No coverage threshold is configured. Before a pull request, run `npm test`, `npm run lint` and `npm run build`, and manually verify affected UI behavior.

## Commit & Pull Request Guidelines

History uses short imperative subjects, such as `Replace Tailwind CSS with plain CSS`. Keep commits focused. For pull requests, describe the change, list verification performed, link relevant issues, and include screenshots for visible UI changes.

## Security & Configuration

Copy root and frontend `.env.example` files to their respective `.env` files. Never commit secrets or local environment files. Keep browser configuration limited to public values; `VITE_` variables are exposed to clients.

## Architecture Principles

- Keep the application simple and appropriate for the MVP. Prefer maintainable solutions over unnecessary abstractions.
- Use the existing Spring Boot backend and React/TypeScript frontend, communicating through REST APIs.
- Use plain CSS. Do not introduce Tailwind CSS, Lucide React, or additional dependencies without approval.
- Follow the existing package structure and conventions.
- Write code, identifiers, and commit messages in English.

## Backend Development

- Use Java 25 LTS and constructor dependency injection.
- Keep controllers thin, place business logic in services, and use repositories for database access.
- Use DTOs for API requests and responses, validate incoming data, and use consistent HTTP status codes and error responses.
- Manage database schema changes exclusively through Flyway. Keep Hibernate `ddl-auto` set to `validate`.
- Never modify an already applied Flyway migration. Coordinate migration versions between developers.

## Authentication and Authorization

- Authentication is required. Every user belongs to exactly one organization, representing a municipality; multiple users may belong to that organization.
- Municipal accounts are created by administrators. Public self-registration is not supported.
- The system owner manually provisions each organization's initial administrator.
- Users can be activated and deactivated.

Roles are hierarchical:

- **USER**: Creates reports, views and edits own reports, confirms AI classifications, receives notifications, and performs requested measurements.
- **AGENT**: Inherits all USER permissions and can additionally view all reports within the organization, use the AI agent, request measurements, send notifications, and coordinate snow removal.
- **ADMIN**: Inherits all AGENT permissions and can additionally manage accounts, roles, and reports within the organization.

Organization isolation is mandatory. Never trust client-provided user IDs or organization IDs for authorization.

## Reporting Rules

- Every report requires one image, manually measured snow depth, and valid GPS coordinates.
- AI proposes a road surface classification; the reporting user confirms or corrects it.
- Keep AI-generated results separate from user-confirmed values. Store AI analysis directly in the report for the MVP.
- Reports must remain usable when the AI service is unavailable.
- Users may correct their own reports. Only administrators may delete reports.
- A new measurement must create a new report rather than overwrite historical measurements.
- Changes to AI analysis input must invalidate outdated AI results.

## Operational Management

- AGENT and ADMIN create new measurement requests in the organization-scoped shared pool (BROADCAST, PENDING, no assignee). Direct assignment is rejected; historical INDIVIDUAL requests retain their existing lifecycle.
- Missing NotificationService does not block creation and must be logged without sensitive data. When available, notification inserts share the creation transaction and failures roll back all writes.
- Snow removal personnel are contacted manually in the MVP.
- A complete work order management system is outside the current MVP scope.

## AI Integration

- Use the existing Spring AI and Google Gemini integration approach.
- Treat AI results as suggestions rather than guaranteed facts.
- Do not use image analysis as a replacement for manually measured snow depth.
- Handle AI service failures and API quota limitations gracefully.
- AI-generated recommendations must support human decision-making rather than automatically dispatch snow removal personnel.

## Team Responsibilities

The project is divided between four developers:

1. Frontend, user interface, maps, and geolocation.
2. Backend, database, report management, image storage, and report API.
3. AI integration, image analysis, weather integration, and AI agent.
4. Authentication, authorization, organizations, user management, and administration.

Avoid modifying another developer's feature area unless explicitly requested or coordinated.

## Documentation

The following documentation will be maintained under `docs/`:

- `requirements.md`
- `architecture.md`
- `database-model.md`
- `api-contract.md`
- `ai-development-log.md`

Read relevant documentation before implementing a feature when these files exist. Do not invent missing requirements, database fields, or API contracts. Ask for clarification when important decisions are missing.

Before implementing affected backend functionality, AI agents must also read the relevant integration documents:

- [Report authentication](docs/report-authentication-contract.md)
- [Report analysis](docs/report-analysis-integration.md)
- [Measurement requests](docs/measurement-request-integration.md)

Reuse the existing interfaces and implementations described there; do not introduce duplicate services, models or integration solutions. Respect the documented ownership and transaction boundaries.

## AI-Assisted Development Workflow

1. Inspect the existing implementation.
2. Identify relevant requirements and constraints.
3. Propose a plan for significant changes.
4. Wait for approval before implementing significant architectural changes.
5. Implement only the approved scope.
6. Run relevant tests and verification commands.
7. Summarize changed files, test results, and remaining issues.

## Restrictions

- Do not introduce dependencies without approval.
- Do not modify unrelated functionality.
- Do not read, expose, or commit actual environment secrets.
- Do not execute destructive database commands without explicit approval.
- Do not reset or discard existing user changes.
- Do not commit or push changes without explicit approval.
- Do not claim that tests passed unless they were actually executed successfully.
