
FROM node:22-bookworm-slim AS frontend-dev

WORKDIR /app

COPY frontend/package.json frontend/package-lock.json ./
# npm ci runs a script from here ("prepare" in package.json).
COPY frontend/scripts/ scripts/
RUN npm ci
COPY frontend/ ./

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]

FROM frontend-dev AS frontend-build

ENV VITE_API_URL="" \
    VITE_USE_MOCK_API=false
RUN npm run build

FROM eclipse-temurin:25-jdk AS backend-dev

WORKDIR /app

COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
RUN chmod +x mvnw
RUN ./mvnw dependency:go-offline
COPY backend/src src

CMD ["./mvnw", "spring-boot:run"]

FROM backend-dev AS backend-build

COPY --from=frontend-build /app/dist/ src/main/resources/static/
RUN ./mvnw clean package -DskipTests

FROM eclipse-temurin:25-jre

WORKDIR /app

COPY --from=backend-build /app/target/*.jar app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "app.jar"]
