package dev.ritmo;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * Issue 06 of the Agenda slice (REQ-AGD-005b, Q332): the visible Android journey against a disposable API and the
 * simulated Google. The emulator reaches this API on device port 18766 and Google's consent page on 18767, both by
 * {@code adb reverse}; the server itself talks to Google on the host. Polling runs every few seconds so a change at
 * Google shows up while the journey waits. Opt-in: only with RITMO_ANDROID_JOURNEY_SERIAL.
 */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
class AgendaAndroidJourneyTests {
    static final PostgreSQLContainer POSTGRES=new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final SimulatedGoogle GOOGLE=new SimulatedGoogle();
    static final int DEVICE_API_PORT=18766,DEVICE_GOOGLE_PORT=18767;
    static {
        POSTGRES.start();
        try(var connection=DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(SQLException e) {throw new ExceptionInInitializerError(e);}
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        properties.add("ritmo.agenda.polling-enabled",()->true);
        properties.add("ritmo.agenda.poll-ms",()->3000);
        for(String scope:List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke"))
            properties.add("ritmo.rate-limits."+scope+".capacity",()->1000000);
        properties.add("spring.datasource.url",POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username",()->"ritmo_domain");
        properties.add("spring.datasource.password",()->"test-domain");
        properties.add("spring.flyway.url",POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user",POSTGRES::getUsername);
        properties.add("spring.flyway.password",POSTGRES::getPassword);
        properties.add("ritmo.identity.url",POSTGRES::getJdbcUrl);
        properties.add("ritmo.identity.username",()->"ritmo_identity");
        properties.add("ritmo.identity.password",()->"test-identity");
        properties.add("ritmo.signing-key",()->Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ritmo.recovery.origin",()->"https://api.example.test");
        properties.add("ritmo.recovery.from",()->"no-reply@example.test");
        properties.add("ritmo.google.client-id",()->"fixture-client");
        properties.add("ritmo.google.client-secret",()->"fixture-client-secret");
        // The browser runs on the emulator: the consent page and the callback are addressed by device ports.
        properties.add("ritmo.google.redirect-uri",()->"http://127.0.0.1:"+DEVICE_API_PORT+"/api/v1/agenda/google/callback");
        properties.add("ritmo.google.authorization-url",()->"http://127.0.0.1:"+DEVICE_GOOGLE_PORT+"/o/oauth2/v2/auth");
        properties.add("ritmo.google.token-url",()->GOOGLE.origin()+"/token");
        properties.add("ritmo.google.revocation-url",()->GOOGLE.origin()+"/revoke");
        properties.add("ritmo.google.calendar-url",()->GOOGLE.origin()+"/calendar/v3");
        byte[] key=new byte[32];java.util.Arrays.fill(key,(byte)5);
        properties.add("ritmo.calendar.token-key",()->"k1:"+Base64.getEncoder().encodeToString(key));
    }
    @LocalServerPort int port;

    @Test void androidAgendaJourneyConnectsShowsRevokesReconnectsAndDisconnects() throws Exception {
        var log=java.nio.file.Path.of("build/android-agenda-journey.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-agenda.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        builder.environment().put("RITMO_TEST_GOOGLE",GOOGLE.origin());
        var process=builder.start();
        boolean ended=process.waitFor(1830,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }
}
