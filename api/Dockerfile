# Build context: repository root. Digests verified on 2026-12-19 (Trivy 0.77.0; docs/analises/2026-12-18-auditoria-seguranca.md).
FROM eclipse-temurin:21-jdk-noble@sha256:a14f6874e06bff96fbb3eba067a30fdb3581cf6ec59e1666b0e32b8635242138 AS build
WORKDIR /workspace
COPY api/gradlew api/build.gradle api/settings.gradle api/gradle.lockfile ./api/
COPY api/gradle/wrapper/ ./api/gradle/wrapper/
COPY api/src/main/ ./api/src/main/
COPY contracts/primeiro-marco/openapi.json ./contracts/primeiro-marco/openapi.json
COPY contracts/pwa-m1/openapi.json ./contracts/pwa-m1/openapi.json
WORKDIR /workspace/api
RUN --mount=type=cache,target=/root/.gradle chmod +x gradlew && ./gradlew bootJar --no-daemon

FROM eclipse-temurin:21-jre-noble@sha256:db4cf61361c5cea7f09b6bbfecfc909f5be488e00f8fb03a17c4426df1e05a25
RUN groupadd --gid 10001 ritmo && useradd --uid 10001 --gid ritmo --no-create-home --shell /usr/sbin/nologin ritmo
WORKDIR /opt/ritmo
COPY --from=build --chown=10001:10001 /workspace/api/build/libs/ritmo-api-0.1.0.jar ./app.jar
USER 10001:10001
ENV SERVER_PORT=8080 SERVER_ADDRESS=0.0.0.0 RITMO_REQUIRE_WAL=true RITMO_RECOVERY_QUARANTINE=true
EXPOSE 8080
# Liveness only (Q348). Any HTTP answer proves the Spring context started (Flyway included) and a worker thread responded.
# "/" is outside /api/v1: it reads no database, charges no rate limit and serves no data (Security answers 401).
# Deliberately healthy during quarantine and WAL waits: the API must keep answering 503 temporarily_unavailable,
# and Traefik stops routing to unhealthy containers. curl ships with the Temurin base image.
HEALTHCHECK --interval=15s --timeout=5s --start-period=120s --retries=3 \
    CMD curl -sS -o /dev/null --max-time 4 "http://127.0.0.1:${SERVER_PORT:-8080}/" || exit 1
ENTRYPOINT ["java", "-jar", "/opt/ritmo/app.jar"]
