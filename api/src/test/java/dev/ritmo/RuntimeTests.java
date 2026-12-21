package dev.ritmo;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import static org.assertj.core.api.Assertions.assertThat;

// These flows replay many resyncs of one account within seconds; the 3-copy cap has its own test (SyncRetentionTests).
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties="ritmo.sync.max-live-snapshots=100")
class RuntimeTests {
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres@sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722");
    static final com.icegreen.greenmail.util.GreenMail MAIL=new com.icegreen.greenmail.util.GreenMail(
        new com.icegreen.greenmail.util.ServerSetup(0,"127.0.0.1","smtp"));
    static {
        MAIL.start();
        POSTGRES.start();
        try (var connection=java.sql.DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword()); var statement=connection.createStatement()) {
            statement.execute("CREATE ROLE ritmo_domain LOGIN PASSWORD 'test-domain'; CREATE ROLE ritmo_identity LOGIN PASSWORD 'test-identity';");
        } catch(java.sql.SQLException e) { throw new ExceptionInInitializerError(e); }
    }
    @DynamicPropertySource static void database(DynamicPropertyRegistry properties) {
        properties.add("server.address",()->"127.0.0.1");
        properties.add("ritmo.sync-retention.enabled",()->false);
        for(String scope:java.util.List.of("api-ip","account","login","register","reset-request","reset-confirm","refresh","revoke"))
            properties.add("ritmo.rate-limits."+scope+".capacity",()->1000000);
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", ()->"ritmo_domain");
        properties.add("spring.flyway.url",POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user",POSTGRES::getUsername);
        properties.add("spring.flyway.password",POSTGRES::getPassword);
        properties.add("ritmo.identity.url",POSTGRES::getJdbcUrl);
        properties.add("ritmo.identity.username",()->"ritmo_identity");
        properties.add("ritmo.identity.password",()->"test-identity");
        properties.add("ritmo.signing-key",()->java.util.Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("spring.datasource.password", ()->"test-domain");
        properties.add("spring.mail.host",()->"127.0.0.1");
        properties.add("spring.mail.port",()->MAIL.getSmtp().getPort());
        properties.add("spring.mail.properties.mail.smtp.auth",()->"false");
        properties.add("spring.mail.properties.mail.smtp.starttls.required",()->"false");
        properties.add("spring.mail.properties.mail.smtp.starttls.enable",()->"false");
        properties.add("ritmo.recovery.origin",()->"https://api.example.test");
        properties.add("ritmo.recovery.from",()->"no-reply@example.test");
    }
    @org.junit.jupiter.api.AfterAll static void stopMail() {MAIL.stop();}
    static final MutableClock RESET_CLOCK=new MutableClock();
    static class MutableClock extends java.time.Clock {
        private volatile java.time.Instant now=java.time.Instant.now();
        // Long device journeys need server time to follow the device: a frozen clock rejects later createdAt as future (Q96).
        private volatile boolean live;
        private volatile long liveOffsetMillis;
        void advance(long seconds) {now=now.plusSeconds(seconds);}
        @Override public java.time.Instant instant() {return live?java.time.Instant.now().plusMillis(liveOffsetMillis):now;}
        @Override public java.time.ZoneId getZone() {return java.time.ZoneOffset.UTC;}
        @Override public java.time.Clock withZone(java.time.ZoneId zone) {return live?java.time.Clock.offset(java.time.Clock.system(zone),java.time.Duration.ofMillis(liveOffsetMillis)):java.time.Clock.fixed(now,zone);}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    static class TestTime {
        @org.springframework.context.annotation.Bean @org.springframework.context.annotation.Primary
        java.time.Clock resetClock() {return RESET_CLOCK;}
    }
    @org.junit.jupiter.api.BeforeEach void resetTime() {RESET_CLOCK.live=false;RESET_CLOCK.liveOffsetMillis=0;RESET_CLOCK.now=java.time.Instant.now();}
    @LocalServerPort int port;
    @org.springframework.beans.factory.annotation.Autowired org.springframework.mail.javamail.JavaMailSenderImpl smtp;
    @Test void anAccountCanBeRegisteredThroughTheRealApi() throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/auth/register"))
            .header("Content-Type", "application/json")
            .header("X-Ritmo-Protocol", "m1.1").header("X-App-Version", "0.1.0")
            .POST(HttpRequest.BodyPublishers.ofString("""
                {"email":"first@example.test","password":"fixture-password","displayName":"Pessoa",
                 "deviceId":"01996300-0000-7000-8000-000000000002"}
                """)).build();
        var response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(201);
        assertThat(response.body()).contains("\"accessToken\"").doesNotContain("password_hash");
    }
    private tools.jackson.databind.JsonNode post(String path,String token,String body,int expected) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .header("Idempotency-Key",dev.ritmo.shared.Json.id());
        if(token!=null) request.header("Authorization","Bearer "+token);
        var response=HttpClient.newHttpClient().send(request.POST(HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
        return response.body().isEmpty()?dev.ritmo.shared.Json.object():dev.ritmo.shared.Json.read(response.body());
    }
    @Test void creatingAndMarkingARealHabitGrantsTenXp() throws Exception {
        var session=post("auth/register",null,"""
            {"email":"flow@example.test","password":"fixture-password","displayName":"Pessoa",
             "deviceId":"01996300-0000-7000-8000-000000000002"}
            """,201);
        String token=session.path("accessToken").asString();
        var create=post("sync/push",token,"""
            {"operations":[{"operationId":"01996300-0000-7000-8000-000000000010",
            "deviceId":"01996300-0000-7000-8000-000000000002","clientSequence":1,
            "occurredAt":"2026-09-25T13:00:00Z","dependsOn":[],"command":{
            "type":"habit.create","habitId":"01996300-0000-7000-8000-000000000003","title":"Caminhar",
            "habitType":"binary","scheduleKind":"daily","startDayKey":"2026-09-25",
            "timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"iconKey":null,"colorToken":null,"sortOrder":0}}]}
            """,200);
        assertThat(create.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var mark=post("sync/push",token,"""
            {"operations":[{"operationId":"01996300-0000-7000-8000-000000000011",
            "deviceId":"01996300-0000-7000-8000-000000000002","clientSequence":2,
            "occurredAt":"2026-09-25T13:01:00Z","dependsOn":[],"command":{
            "type":"habit.mark","habitId":"01996300-0000-7000-8000-000000000003","dayKey":"2026-09-25",
            "timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}}]}
            """,200);
        var grants=java.util.stream.StreamSupport.stream(mark.at("/results/0/projections").spliterator(),false)
            .filter(e->e.path("kind").asString().equals("xpGrant")).toList();
        assertThat(grants).hasSize(1);
        assertThat(grants.getFirst().at("/value/amount").asInt()).isEqualTo(10);
        assertThat(grants.getFirst().at("/value/active").asBoolean()).isTrue();
    }

    private tools.jackson.databind.JsonNode getSync(String path,String token,int expected) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/"+path))
            .header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .header("Authorization","Bearer "+token).GET().build();
        var response=HttpClient.newHttpClient().send(request,HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(expected);
        return dev.ritmo.shared.Json.read(response.body());
    }
    @Test void aDeletionXpFailureRollsBackTombstoneGrantReceiptAndFeed() throws Exception {
        var session=account("deletion-rollback");String token=session.path("accessToken").asString(),user=session.path("accountId").asString(),habit=dev.ritmo.shared.Json.id();
        post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,createCommand(habit))),200);
        var mark=dev.ritmo.shared.Json.object().put("type","habit.mark").put("habitId",habit).put("dayKey","2026-09-25");
        mark.set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
        mark.set("observedUndoIds",dev.ritmo.shared.Json.array());
        post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),2,mark)),200);
        var deletion=operation(dev.ritmo.shared.Json.id(),3,dev.ritmo.shared.Json.object().put("type","habit.delete").put("habitId",habit));
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.createStatement()) {
            statement.execute("""
                create function test_fail_deletion_transition() returns trigger language plpgsql as $$
                begin if new.user_id::text='%s' and new.kind='reverse' then raise exception 'fixture_deletion_failure'; end if; return new; end $$
                """.formatted(user));
            statement.execute("create trigger test_fail_deletion_transition before insert on xp_transitions for each row execute function test_fail_deletion_transition()");
            try {
                assertThat(post("sync/push",token,batch(deletion),503).at("/error/code").asString()).isEqualTo("temporarily_unavailable");
                var manifest=post("sync/snapshots",token,"{}",201);
                assertThat(manifest.path("highWaterRevision").asString()).isEqualTo("2");
                var page=getSync("snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,200);
                var all=java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false).toList();
                assertThat(all.stream().filter(e->e.path("kind").asString().equals("tombstone")).count()).isZero();
                assertThat(all.stream().filter(e->e.path("kind").asString().equals("habit")).count()).isEqualTo(1);
                assertThat(all.stream().filter(e->e.path("kind").asString().equals("xpGrant")&&e.at("/value/active").asBoolean()).count()).isEqualTo(1);
                var query=dev.ritmo.shared.Json.object().put("snapshotId",manifest.path("snapshotId").asString());
                query.set("operationIds",dev.ritmo.shared.Json.array().add(deletion.path("operationId")));
                assertThat(post("sync/receipts",token,query.toString(),200).at("/results/0/status").asString()).isEqualTo("notProcessedAtH");
            } finally {
                statement.execute("drop trigger test_fail_deletion_transition on xp_transitions");
                statement.execute("drop function test_fail_deletion_transition()");
            }
        }
        assertThat(post("sync/push",token,batch(deletion),200).at("/results/0/receipt/status").asString()).isEqualTo("accepted");
    }

    @Test void anExpiredDeletionFeedKeepsItsIdAndOriginalReceiptsThroughSnapshot() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-09-30T12:00:00Z");
        var session=account("deletion-retention");String token=session.path("accessToken").asString(),user=session.path("accountId").asString();
        String habit=dev.ritmo.shared.Json.id();
        var initial=post("sync/snapshots",token,"{}",201);
        var first=getSync("snapshots/"+initial.path("snapshotId").asString()+"?cursor="+initial.path("firstPageCursor").asString(),token,200);
        String cursor=first.path("pullCursor").asString();
        var creation=operation(dev.ritmo.shared.Json.id(),1,createCommand(habit));
        post("sync/push",token,batch(creation),200);
        var deletion=operation(dev.ritmo.shared.Json.id(),2,dev.ritmo.shared.Json.object().put("type","habit.delete").put("habitId",habit));
        post("sync/push",token,batch(deletion),200);
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-29T12:00:00Z"); // Exactly 90 days, inclusive.
        getSync("pull?cursor="+cursor,token,200);
        RESET_CLOCK.now=RESET_CLOCK.now.plusSeconds(1);
        assertThat(getSync("pull?cursor="+cursor,token,409).at("/error/code").asString()).isEqualTo("resync_required");
        // External fixture simulates removal of the expired feed; retain IDs, soft delete and receipts.
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var purge=owner.prepareStatement("delete from sync_changes where user_id=?::uuid")) {
            purge.setString(1,user);purge.executeUpdate();
        }
        var manifest=post("sync/snapshots",token,"{}",201);
        var page=getSync("snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,200);
        assertThat(page.path("entities").size()).isEqualTo(2);
        assertThat(java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false).filter(e->e.path("kind").asString().equals("tombstone")).count()).isEqualTo(1);
        var replay=post("sync/push",token,batch(creation),200);
        assertThat(replay.at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(replay.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("1");
        var retry=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),3,createCommand(habit))),200);
        assertThat(retry.at("/results/0/receipt/error/code").asString()).isEqualTo("id_content_conflict");
        var query=dev.ritmo.shared.Json.object().put("snapshotId",manifest.path("snapshotId").asString());
        query.set("operationIds",dev.ritmo.shared.Json.array().add(creation.path("operationId")));
        assertThat(post("sync/receipts",token,query.toString(),200).at("/results/0/acceptedRevision").asString()).isEqualTo("1");
    }

    @Test void aNewClientReceivesAnAccountScopedSnapshot() throws Exception {
        var session=post("auth/register",null,"{\"email\":\"snapshot@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\"}",201);
        var manifest=post("sync/snapshots",session.path("accessToken").asString(),"{}",201);
        assertThat(manifest.path("entityCount").asInt()).isEqualTo(1);
        assertThat(manifest.path("highWaterRevision").asString()).isEqualTo("0");
    }


    @Test void notificationActionConvergesAsOneFulfilmentThroughTheRealHttpApi() throws Exception {
        // Spike REQ-HAB-008b: the handler's offline intent, answered on two devices, yields one fulfilment and one grant.
        var log=java.nio.file.Path.of("build/mobile-notification-action.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/notification-action.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileIntervalHabitsConvergeThroughTheRealHttpApi() throws Exception {
        // REQ-HAB-002/007a: interval rules, rest-day activity and the original XP grant survive restart and two-device sync.
        RESET_CLOCK.now=java.time.Instant.parse("2026-11-30T12:00:00Z");
        var log=java.nio.file.Path.of("build/habit-intervals-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/habit-intervals.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileWeeklyHabitsConvergeThroughTheRealHttpApi() throws Exception {
        // REQ-HAB-002 / Q279–Q285: weekly slots in acceptance order across two devices, reserved slots and offline restart.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T13:00:00Z");
        var log=java.nio.file.Path.of("build/habit-weekly-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/habit-weekly.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileAccountExportAndDeletionWorkThroughTheRealHttpApi() throws Exception {
        // REQ-CTA-011/012 / Q349–Q353: export, deletion by password, account_deleted on the other device, same e-mail again.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T13:00:00Z");
        var log=java.nio.file.Path.of("build/account-privacy-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/account-privacy.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileNegativeHabitsConvergeThroughTheRealHttpApi() throws Exception {
        // REQ-HAB-012 / Q133 / Q316 / Q319: the answers of a negative habit across two devices and an offline restart.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T13:00:00Z");
        var log=java.nio.file.Path.of("build/habit-negative-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/habit-negative.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileHabitTypeCorrectionsConvergeThroughTheRealHttpApi() throws Exception {
        // REQ-HAB-007 / Q130 / Q323 / Q326: both orders of a type correction and a first record across two devices.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T13:00:00Z");
        var log=java.nio.file.Path.of("build/habit-type-correction-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/habit-type-correction.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileRepositoriesSynchronizeThroughTheRealHttpApi() throws Exception {
        var log=java.nio.file.Path.of("build/mobile-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/sync.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileLogicalDaysRemainStableThroughTheRealHttpApi() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-11-03T12:00:00Z");
        var log=java.nio.file.Path.of("build/time-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/time.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        builder.environment().put("RITMO_TEST_SERVER_TIME",RESET_CLOCK.instant().toString());
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void mobileDeletionsConvergeThroughTheRealHttpApi() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-09-30T12:00:00Z");
        var log=java.nio.file.Path.of("build/deletion-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/deletion.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    private java.sql.Connection connection(String user,String password) throws java.sql.SQLException {
        return java.sql.DriverManager.getConnection(POSTGRES.getJdbcUrl(),user,password);
    }
    private tools.jackson.databind.JsonNode account(String prefix) throws Exception {
        return post("auth/register",null,"{\"email\":\""+prefix+dev.ritmo.shared.Json.id()+"@example.test\",\"password\":\"fixture-password\",\"displayName\":\"Pessoa\",\"deviceId\":\"01996300-0000-7000-8000-000000000002\"}",201);
    }
    @Test void databaseRolesEnforceReadWriteAndPreAuthenticationIsolation() throws Exception {
        var a=account("rlsa");var b=account("rlsb");String userA=a.path("accountId").asString(),userB=b.path("accountId").asString();
        try(var domain=connection("ritmo_domain","test-domain");var statement=domain.createStatement()) {
            try(var flags=statement.executeQuery("select rolsuper,rolbypassrls from pg_roles where rolname=current_user")) {
                assertThat(flags.next()).isTrue();assertThat(flags.getBoolean(1)).isFalse();assertThat(flags.getBoolean(2)).isFalse();
            }
            try(var result=statement.executeQuery("select count(*) from users")) {result.next();assertThat(result.getInt(1)).isZero();}
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.executeQuery("select password_hash from users")).isInstanceOf(java.sql.SQLException.class);
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,userA);setting.execute();}
            try(var result=statement.executeQuery("select count(*) from users where id='"+userB+"'::uuid")) {result.next();assertThat(result.getInt(1)).isZero();}
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.execute("insert into sync_account_state(user_id,feed_epoch) values('"+userB+"'::uuid,'"+dev.ritmo.shared.Json.id()+"'::uuid)"))
                .isInstanceOf(java.sql.SQLException.class).satisfies(e->assertThat(((java.sql.SQLException)e).getSQLState()).isEqualTo("42501"));
            domain.rollback();
            try(var result=statement.executeQuery("select count(*) from users")) {result.next();assertThat(result.getInt(1)).isZero();}
        }
        try(var identity=connection("ritmo_identity","test-identity");var statement=identity.createStatement()) {
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.executeQuery("select * from habits")).isInstanceOf(java.sql.SQLException.class);
        }
    }
    private tools.jackson.databind.JsonNode operation(String id,long sequence,tools.jackson.databind.JsonNode command) {
        var op=dev.ritmo.shared.Json.object().put("operationId",id).put("deviceId","01996300-0000-7000-8000-000000000002").put("clientSequence",sequence).put("occurredAt","2026-09-25T13:00:00Z");
        op.set("dependsOn",dev.ritmo.shared.Json.array());op.set("command",command);return op;
    }
    private String batch(tools.jackson.databind.JsonNode operation) {
        var body=dev.ritmo.shared.Json.object();body.set("operations",dev.ritmo.shared.Json.array().add(operation));return body.toString();
    }
    private tools.jackson.databind.JsonNode createCommand(String habit) {
        return dev.ritmo.shared.Json.read("""
            {"type":"habit.create","habitId":"%s","title":"Caminhar","habitType":"binary","scheduleKind":"daily","startDayKey":"2026-09-25",
            "timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"iconKey":null,"colorToken":null,"sortOrder":0}
            """.formatted(habit));
    }
    @Test void quantitativeHabitConvergesAndRestoresTheOriginalAward() throws Exception {
        String token=account("quantitative").path("accessToken").asString();
        String habit=dev.ritmo.shared.Json.id(),first=dev.ritmo.shared.Json.id(),second=dev.ritmo.shared.Json.id();
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("habitType","quantitative").put("title","Beber água").put("targetAmount","1.200").put("unit","L");
        assertThat(post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,create)),200)
            .at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var initial=post("sync/snapshots",token,"{}",201);
        var initialPage=getSync("snapshots/"+initial.path("snapshotId").asString()+"?cursor="+initial.path("firstPageCursor").asString(),token,200);
        assertThat(initialPage.path("entities").toString()).contains("\"kind\":\"habitRule\"","\"targetAmount\":\"1.200\"");

        var a=operation(dev.ritmo.shared.Json.id(),2,contribution("addContribution",habit,first,"0.500"));
        var partial=post("sync/push",token,batch(a),200);
        assertThat(projection(partial,"habitContribution").path("amount").asString()).isEqualTo("0.500");
        assertThat(projection(partial,"habitDay").path("done").asBoolean()).isFalse();
        assertThat(projection(partial,"xpGrant").isMissingNode()).isTrue();
        assertThat(post("sync/push",token,batch(a),200).at("/results/0/replayed").asBoolean()).isTrue();

        var b=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),1,contribution("addContribution",habit,second,"0.700"));
        b.put("deviceId",dev.ritmo.shared.Json.id());
        var completed=post("sync/push",token,batch(b),200);
        assertThat(projection(completed,"habitDay").path("done").asBoolean()).isTrue();
        var original=projection(completed,"xpGrant");
        assertThat(original.path("amount").asInt()).isEqualTo(10);
        assertThat(original.path("active").asBoolean()).isTrue();

        var removed=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),3,
            contribution("revertContribution",habit,first,null))),200);
        assertThat(projection(removed,"habitDay").path("done").asBoolean()).isFalse();
        assertThat(projection(removed,"xpGrant").path("active").asBoolean()).isFalse();

        var restored=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),4,
            contribution("addContribution",habit,dev.ritmo.shared.Json.id(),"0.500"))),200);
        assertThat(projection(restored,"xpGrant").path("grantId")).isEqualTo(original.path("grantId"));
        assertThat(projection(restored,"xpGrant").path("active").asBoolean()).isTrue();
        assertThat(projection(restored,"xpBudget").path("consumed").asInt()).isEqualTo(10);
        var feed=getSync("pull?cursor="+initialPage.path("pullCursor").asString(),token,200);
        var changes=feed.path("changes");
        assertThat(changes.toString()).contains(first,second,"\"kind\":\"habitContribution\"");
        var current=post("sync/snapshots",token,"{}",201);
        var currentPage=getSync("snapshots/"+current.path("snapshotId").asString()+"?cursor="+current.path("firstPageCursor").asString(),token,200);
        var reverted=java.util.stream.StreamSupport.stream(currentPage.path("entities").spliterator(),false)
            .filter(item->item.at("/value/contributionId").asString().equals(first)).findFirst().orElseThrow();
        assertThat(reverted.at("/value/revertedAt").isString()).isTrue();

        var outsideAccount=account("quantitative-outsider");
        String outsider=outsideAccount.path("accessToken").asString(),outsideHabit=dev.ritmo.shared.Json.id();
        create.put("habitId",outsideHabit);
        assertThat(post("sync/push",outsider,batch(operation(dev.ritmo.shared.Json.id(),1,create)),200)
            .at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var denied=post("sync/push",outsider,batch(operation(dev.ritmo.shared.Json.id(),2,
            contribution("revertContribution",outsideHabit,second,null))),200);
        assertThat(denied.at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        var foreign=post("sync/snapshots",outsider,"{}",201);
        var page=getSync("snapshots/"+foreign.path("snapshotId").asString()+"?cursor="+foreign.path("firstPageCursor").asString(),outsider,200);
        assertThat(page.path("entities").toString()).doesNotContain(habit,first,second);
        try(var domain=connection("ritmo_domain","test-domain")) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {
                setting.setString(1,outsideAccount.path("accountId").asString());setting.execute();
            }
            try(var query=domain.prepareStatement("select amount from habit_contributions where id=?::uuid")) {
                query.setString(1,second);
                try(var rows=query.executeQuery()) {assertThat(rows.next()).isFalse();}
            }
            domain.rollback();
        }
    }
    private tools.jackson.databind.JsonNode contribution(String operation,String habit,String contribution,String amount) {
        var command=dev.ritmo.shared.Json.object().put("type","habit."+operation).put("habitId",habit)
            .put("contributionId",contribution).put("dayKey","2026-09-25");
        command.set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
        if(amount!=null) command.put("amount",amount);
        return command;
    }
    @Test void aQuantitativeTargetStartsAfterAcceptanceAndKeepsEachAcceptedVersion() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-11-29T06:58:00Z");
        String token=account("quantitative-target").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        var profile=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),1,dev.ritmo.shared.Json.read("""
            {"type":"profile.setOnboarding","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},
            "completed":true,"analyticsConsent":false}
            """));
        profile.put("deviceId",dev.ritmo.shared.Json.id());
        assertThat(post("sync/push",token,batch(profile),200).at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("habitType","quantitative").put("title","Beber água").put("targetAmount","1.000").put("unit","L")
            .put("startDayKey","2026-11-27");
        sendHabitAt(token,1,"2026-11-27T13:00:00Z",create);

        var oldDay=sendHabitAmount(token,2,habit,"2026-11-28","2026-11-28T13:00:00Z","1.000");
        assertThat(projection(oldDay,"xpGrant").path("active").asBoolean()).isTrue();
        var ahead=sendHabitAmount(token,3,habit,"2026-11-29","2026-11-29T07:00:00Z","1.000");
        var aheadGrant=projection(ahead,"xpGrant");
        assertThat(aheadGrant.path("active").asBoolean()).isTrue();

        var proposal=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit).put("targetAmount","2.000");
        var first=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),4,proposal);
        first.put("occurredAt","2026-11-27T13:05:00Z");
        var accepted=post("sync/push",token,batch(first),200);
        var rule=projection(accepted,"habitRule");
        assertThat(rule.path("effectiveDayKey").asString()).isEqualTo("2026-11-29");
        assertThat(rule.path("targetAmount").asString()).isEqualTo("2.000");
        assertThat(projection(accepted,"habitDay").path("dayKey").asString()).isEqualTo("2026-11-29");
        assertThat(projection(accepted,"xpGrant").path("grantId")).isEqualTo(aheadGrant.path("grantId"));
        assertThat(projection(accepted,"xpGrant").path("active").asBoolean()).isFalse();

        var second=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),1,proposal.deepCopy().put("targetAmount","3.000"));
        second.put("occurredAt","2026-11-27T12:00:00Z").put("deviceId",dev.ritmo.shared.Json.id());
        var later=post("sync/push",token,batch(second),200);
        assertThat(projection(later,"habitRule").path("effectiveDayKey")).isEqualTo(rule.path("effectiveDayKey"));
        assertThat(projection(later,"habitRule").path("habitRuleId")).isNotEqualTo(rule.path("habitRuleId"));
        RESET_CLOCK.advance(180);
        var replay=post("sync/push",token,batch(first),200);
        assertThat(replay.at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(projection(replay,"habitRule")).isEqualTo(rule);
        assertThat(projection(sendHabitAmount(token,5,habit,"2026-11-28","2026-11-29T07:01:00Z","0.010"),
            "habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(sendHabitAmount(token,6,habit,"2026-11-29","2026-11-29T07:01:00Z","1.500"),
            "habitDay").path("done").asBoolean()).isFalse();
        var restored=sendHabitAmount(token,7,habit,"2026-11-29","2026-11-29T07:01:00Z","0.500");
        assertThat(projection(restored,"xpGrant").path("grantId")).isEqualTo(aheadGrant.path("grantId"));
        assertThat(projection(restored,"xpGrant").path("active").asBoolean()).isTrue();

        String outsider=account("quantitative-target-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-11-29T07:01:00Z",proposal).at("/results/0/receipt/error/code").asString())
            .isEqualTo("resource_inaccessible");
    }
    private tools.jackson.databind.JsonNode sendHabitAt(String token,int sequence,String at,tools.jackson.databind.JsonNode command) throws Exception {
        var op=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),sequence,command);
        return post("sync/push",token,batch(op.put("occurredAt",at)),200);
    }
    @Test void fixedWeekdaysKeepHistoricDueDaysAndTreatFolgaAsExplicitActivityWithoutXp() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-11-29T12:00:00Z");
        String token=account("weekdays-habit").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-11-27").put("scheduleKind","weekdays");
        create.set("weekdays",dev.ritmo.shared.Json.array().add(1).add(3).add(5));
        var created=sendHabitAt(token,1,"2026-11-27T13:00:00Z",create);
        assertThat(projection(created,"habitRule").path("scheduleKind").asString()).isEqualTo("weekdays");
        var earlier=sendHabitMark(token,2,habit,"2026-11-27","2026-11-29T13:00:00Z");
        assertThat(projection(earlier,"xpGrant").path("amount").asInt()).isEqualTo(10);
        var folga=sendHabitMark(token,3,habit,"2026-11-29","2026-11-30T11:00:00Z");
        assertThat(projection(folga,"habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(folga,"xpGrant").isMissingNode()).isTrue();
        var ahead=sendHabitMark(token,4,habit,"2026-11-30","2026-11-30T11:00:00Z");
        assertThat(projection(ahead,"xpGrant").path("active").asBoolean()).isTrue();

        var weekdays=dev.ritmo.shared.Json.object().put("scheduleKind","weekdays")
            .set("weekdays",dev.ritmo.shared.Json.array().add(2));
        var rule=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit).set("schedule",weekdays);
        var accepted=sendHabitAt(token,5,"2026-11-29T11:00:00Z",rule);
        assertThat(projection(accepted,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-11-30");
        assertThat(projection(accepted,"xpGrant").path("active").asBoolean()).isFalse();
        assertThat(projection(accepted,"xpGrant").path("grantId")).isEqualTo(projection(ahead,"xpGrant").path("grantId"));
        assertThat(projection(accepted,"habitDay").path("done").asBoolean()).isTrue();
        String outsider=account("weekdays-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-11-29T11:00:00Z",rule).at("/results/0/receipt/error/code").asString())
            .isEqualTo("resource_inaccessible");
    }
    @Test void intervalHabitsCountFromTheRuleAnchorAndTreatRestDaysAsActivityWithoutXp() throws Exception {
        RESET_CLOCK.now=java.time.Instant.parse("2026-11-29T12:00:00Z");
        String token=account("interval-habit").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        for(int invalid:new int[]{1,366}) {
            var bad=(tools.jackson.databind.node.ObjectNode)createCommand(dev.ritmo.shared.Json.id());
            bad.put("startDayKey","2026-11-27").put("scheduleKind","interval").put("intervalDays",invalid);
            assertThat(post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),sequence++,bad)),400).at("/error/code").asString())
                .isEqualTo("invalid_request");
        }
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-11-27").put("scheduleKind","interval").put("intervalDays",3);
        var created=sendHabitAt(token,sequence++,"2026-11-27T13:00:00Z",create);
        assertThat(projection(created,"habitRule").path("scheduleKind").asString()).isEqualTo("interval");
        assertThat(projection(created,"habitRule").path("intervalDays").asInt()).isEqualTo(3);
        assertThat(projection(created,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-11-27");
        var anchor=sendHabitMark(token,sequence++,habit,"2026-11-27","2026-11-29T13:00:00Z");
        assertThat(projection(anchor,"xpGrant").path("amount").asInt()).isEqualTo(10);
        var rest=sendHabitMark(token,sequence++,habit,"2026-11-28","2026-11-29T13:00:00Z");
        assertThat(projection(rest,"habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(rest,"xpGrant").isMissingNode()).isTrue();
        var due=sendHabitMark(token,sequence++,habit,"2026-11-30","2026-11-30T11:00:00Z");
        assertThat(projection(due,"xpGrant").path("active").asBoolean()).isTrue();

        var interval=dev.ritmo.shared.Json.object().put("scheduleKind","interval").put("intervalDays",4);
        var rule=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit).set("schedule",interval);
        var accepted=sendHabitAt(token,sequence++,"2026-11-29T11:00:00Z",rule);
        assertThat(projection(accepted,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-11-30");
        assertThat(projection(accepted,"habitRule").path("intervalDays").asInt()).isEqualTo(4);
        assertThat(projection(accepted,"xpGrant").isMissingNode()).as("the new anchor keeps its own first day due").isTrue();
        var outOfRange=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit)
            .set("schedule",dev.ritmo.shared.Json.object().put("scheduleKind","interval").put("intervalDays",400));
        assertThat(post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),sequence++,outOfRange)),400).at("/error/code").asString())
            .isEqualTo("invalid_request");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-01T15:00:00Z");
        var afterAnchor=sendHabitMark(token,sequence++,habit,"2026-12-01","2026-12-01T14:00:00Z");
        assertThat(projection(afterAnchor,"habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(afterAnchor,"xpGrant").isMissingNode()).isTrue();
        String outsider=account("interval-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-11-29T11:00:00Z",rule).at("/results/0/receipt/error/code").asString())
            .isEqualTo("resource_inaccessible");
    }
    @Test void weeklyQuotaGrantsTheFirstSlotsInAcceptanceOrderAndReservesAnUndoneSlot() throws Exception {
        // 2026-12-07 is a Monday; Sao Paulo logical days. The quota of two is reached on Wednesday.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T15:00:00Z");
        String token=account("weekly-habit").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        for(int invalid:new int[]{0,7}) {
            var bad=(tools.jackson.databind.node.ObjectNode)createCommand(dev.ritmo.shared.Json.id());
            bad.put("startDayKey","2026-12-07").put("scheduleKind","times_per_week").put("timesPerWeek",invalid);
            assertThat(post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),sequence++,bad)),400).at("/error/code").asString())
                .isEqualTo("invalid_request");
        }
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-07").put("scheduleKind","times_per_week").put("timesPerWeek",2);
        var created=sendHabitAt(token,sequence++,"2026-12-07T13:00:00Z",create);
        assertThat(projection(created,"habitRule").path("timesPerWeek").asInt()).isEqualTo(2);
        assertThat(projection(created,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-12-07");
        var tuesday=sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-10T14:00:00Z");
        var grant=projection(tuesday,"xpGrant");
        assertThat(grant.path("amount").asInt()).isEqualTo(10);
        assertThat(projection(sendHabitMark(token,sequence++,habit,"2026-12-09","2026-12-10T14:00:00Z"),"xpGrant").path("active").asBoolean()).isTrue();
        // Extras after the quota are accepted, recorded as activity and never earn XP.
        var extra=sendHabitMark(token,sequence++,habit,"2026-12-10","2026-12-10T14:01:00Z");
        assertThat(projection(extra,"habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(extra,"xpGrant").isMissingNode()).isTrue();
        assertThat(projection(extra,"xpDecision").path("outcome").asString()).isEqualTo("limit_reached");

        // Q284: undoing a granted day reverses only its grant and keeps its slot.
        String undo=dev.ritmo.shared.Json.id();
        var unmark=dev.ritmo.shared.Json.object().put("type","habit.unmark").put("habitId",habit).put("dayKey","2026-12-08")
            .set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
        var undone=post("sync/push",token,batch(((tools.jackson.databind.node.ObjectNode)operation(undo,sequence++,unmark)).put("occurredAt","2026-12-10T14:02:00Z")),200);
        assertThat(projection(undone,"xpGrant").path("active").asBoolean()).isFalse();
        // Q280: a retroactive day accepted later does not take the reserved slot.
        var retro=sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-10T14:03:00Z");
        assertThat(projection(retro,"xpGrant").isMissingNode()).isTrue();
        assertThat(projection(retro,"xpDecision").path("outcome").asString()).isEqualTo("limit_reached");
        var redo=(tools.jackson.databind.node.ObjectNode)dev.ritmo.shared.Json.object().put("type","habit.mark").put("habitId",habit).put("dayKey","2026-12-08")
            .set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
        redo.set("observedUndoIds",dev.ritmo.shared.Json.array().add(undo));
        var restored=sendHabitAt(token,sequence++,"2026-12-10T14:04:00Z",redo);
        assertThat(projection(restored,"xpGrant").path("grantId")).isEqualTo(grant.path("grantId"));
        assertThat(projection(restored,"xpGrant").path("active").asBoolean()).isTrue();

        // Q29: changing the weekly quota, or leaving it, takes effect on the next logical Monday after acceptance.
        var three=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit)
            .set("schedule",dev.ritmo.shared.Json.object().put("scheduleKind","times_per_week").put("timesPerWeek",3));
        var accepted=sendHabitAt(token,sequence++,"2026-12-10T14:05:00Z",three);
        assertThat(projection(accepted,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-12-14");
        assertThat(projection(accepted,"habitRule").path("timesPerWeek").asInt()).isEqualTo(3);
        var daily=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit)
            .set("schedule",dev.ritmo.shared.Json.object().put("scheduleKind","daily"));
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-10T14:06:00Z",daily),"habitRule").path("effectiveDayKey").asString())
            .isEqualTo("2026-12-14");
        String outsider=account("weekly-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-12-10T14:00:00Z",three).at("/results/0/receipt/error/code").asString())
            .isEqualTo("resource_inaccessible");
    }
    @Test void habitRecordsAreMaterializedInTheUnitOfTheRuleInForceAndOnlyForTheirAccount() throws Exception {
        // REQ-HAB-009 / Q135 / Q295. 2026-11-30 is a Monday; Sao Paulo logical days.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T15:00:00Z");
        String token=account("records").path("accessToken").asString(),daily=dev.ritmo.shared.Json.id(),weekly=dev.ritmo.shared.Json.id();
        int sequence=1;
        var createDaily=(tools.jackson.databind.node.ObjectNode)createCommand(daily);
        createDaily.put("startDayKey","2026-12-07");
        sendHabitAt(token,sequence++,"2026-12-07T13:00:00Z",createDaily);
        for(String day:new String[]{"2026-12-07","2026-12-08","2026-12-09"}) sendHabitMark(token,sequence++,daily,day,"2026-12-10T14:00:00Z");
        var createWeekly=(tools.jackson.databind.node.ObjectNode)createCommand(weekly);
        createWeekly.put("title","Nadar").put("startDayKey","2026-11-30").put("scheduleKind","times_per_week").put("timesPerWeek",1);
        sendHabitAt(token,sequence++,"2026-11-30T13:00:00Z",createWeekly);
        sendHabitMark(token,sequence++,weekly,"2026-12-01","2026-12-02T14:00:00Z");
        sendHabitMark(token,sequence++,weekly,"2026-12-08","2026-12-10T14:00:00Z");

        var records=records(token,true);
        assertThat(records.get(daily)).as("three consecutive due days").isEqualTo(3);
        assertThat(records.get(weekly)).as("two weeks, the open one already met").isEqualTo(2);
        assertThat(records(token,false)).as("without the reward stream the record is not sent").isEmpty();
        String outsider=account("records-outsider").path("accessToken").asString();
        assertThat(records(outsider,true)).isEmpty();
    }
    @Test void archivedHabitsFreeTheirTitleAndAReactivationStartsASeriesThatNeverJoinsTheOldOne() throws Exception {
        // REQ-HAB-007 / Q134 / Q298 / Q301. Sao Paulo logical days; 2026-12-08 alone separates the two series.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-09T15:00:00Z");
        String token=account("archive").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),other=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-04");
        sendHabitAt(token,sequence++,"2026-12-04T13:00:00Z",create);
        for(String day:new String[]{"2026-12-04","2026-12-05","2026-12-06","2026-12-07"}) sendHabitMark(token,sequence++,habit,day,"2026-12-09T14:00:00Z");
        var archive=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().put("archivedAt","2026-12-08T15:00:00Z"));
        var archived=sendHabitAt(token,sequence++,"2026-12-08T15:00:00Z",archive);
        assertThat(projection(archived,"habit").path("archivedAt").asString()).isEqualTo("2026-12-08T15:00:00.000Z");
        // Q134: the title is free among active habits.
        var again=(tools.jackson.databind.node.ObjectNode)createCommand(other);
        again.put("startDayKey","2026-12-09");
        assertThat(sendHabitAt(token,sequence++,"2026-12-09T14:00:00Z",again).at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var reactivate=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().putNull("archivedAt"));
        assertThat(sendHabitAt(token,sequence++,"2026-12-09T14:30:00Z",reactivate).at("/results/0/receipt/error/code").asString()).isEqualTo("title_unavailable");
        var renamed=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().putNull("archivedAt").put("title","Caminhar de manhã"));
        var reactivated=sendHabitAt(token,sequence++,"2026-12-09T14:40:00Z",renamed);
        assertThat(projection(reactivated,"habit").path("seriesStartDayKey").asString()).isEqualTo("2026-12-09");
        assertThat(projection(reactivated,"habit").has("archivedAt")).isFalse();
        sendHabitMark(token,sequence++,habit,"2026-12-09","2026-12-09T14:50:00Z");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T15:00:00Z");
        sendHabitMark(token,sequence++,habit,"2026-12-10","2026-12-10T14:00:00Z");
        // A protection could bridge the single day off, but the new series never joins the old one (Q134/Q301).
        assertThat(records(token,true).get(habit)).isEqualTo(4);
        String outsider=account("archive-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-12-10T14:00:00Z",archive).at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
    }
    @Test void recordsAfterTheArchivingOrBeforeTheNewSeriesAreRefusedWhileOfflineRecordsFromBeforeTheArchivingAreKept() throws Exception {
        // REQ-HAB-007 / Q301 / Q302. Sao Paulo logical days; archived on 2026-12-05 and reactivated on 2026-12-08.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-06T15:00:00Z");
        String token=account("archive-window").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-01");
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",create);
        var archive=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().put("archivedAt","2026-12-05T15:00:00Z"));
        sendHabitAt(token,sequence++,"2026-12-05T15:00:00Z",archive);
        // Q302: a record made offline before the archiving is accepted; a due day before it earns XP.
        var offline=sendHabitMark(token,sequence++,habit,"2026-12-04","2026-12-05T13:00:00Z");
        assertThat(offline.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(projection(offline,"xpGrant").path("amount").asInt()).isEqualTo(10);
        // From the archiving day the habit has no due day, so XP agrees with the streak (Q301).
        var archivingDay=sendHabitMark(token,sequence++,habit,"2026-12-05","2026-12-05T14:00:00Z");
        assertThat(archivingDay.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(projection(archivingDay,"xpGrant").isMissingNode()).isTrue();
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-03","2026-12-05T16:00:00Z").at("/results/0/receipt/error/code").asString())
            .as("made after the archiving instant").isEqualTo("day_invalid");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        var reactivate=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().putNull("archivedAt"));
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-08T14:30:00Z",reactivate),"habit").path("seriesStartDayKey").asString()).isEqualTo("2026-12-08");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-08T15:00:00Z").at("/results/0/receipt/error/code").asString())
            .as("made after the reactivation, before the new series").isEqualTo("day_invalid");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-03","2026-12-05T12:00:00Z").at("/results/0/receipt/status").asString())
            .as("made offline before the archiving (edge case 12)").isEqualTo("accepted");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T15:00:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        // Another account with the same habit ID is not bound by this archiving.
        String outsider=account("archive-window-outsider").path("accessToken").asString();
        sendHabitAt(outsider,1,"2026-12-01T13:00:00Z",create);
        assertThat(sendHabitMark(outsider,2,habit,"2026-12-07","2026-12-08T15:00:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
    }
    @Test void archivingAndReactivatingOnTheSameDayKeepsOfflineRecordsFromBeforeAndRefusesThoseMadeWhileArchived() throws Exception {
        // REQ-HAB-007 / Q302 / Q304 / Q317. Archived at 13:00Z and reactivated at 14:00Z of the same logical day.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T18:00:00Z");
        String token=account("same-day-archive").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-01");
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",create);
        sendHabitAt(token,sequence++,"2026-12-08T13:00:00Z",archival(habit,"2026-12-08T13:00:00Z"));
        var reactivated=projection(sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",archival(habit,null)),"habit");
        assertThat(reactivated.path("seriesStartDayKey").asString()).isEqualTo("2026-12-08");
        assertThat(reactivated.has("archivedAt")).as("the kept instant is not sent while active (Q317)").isFalse();

        var yesterday=sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-08T12:00:00Z");
        assertThat(yesterday.at("/results/0/receipt/status").asString()).as("made before the archiving").isEqualTo("accepted");
        assertThat(projection(yesterday,"xpGrant").path("amount").asInt()).as("XP agrees with the old series (Q301)").isEqualTo(10);
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T13:30:00Z").at("/results/0/receipt/error/code").asString())
            .as("made while archived").isEqualTo("day_invalid");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-06","2026-12-08T15:00:00Z").at("/results/0/receipt/error/code").asString())
            .as("made after the reactivation, before the new series").isEqualTo("day_invalid");
        var today=sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T15:00:00Z");
        assertThat(projection(today,"xpGrant").path("amount").asInt()).isEqualTo(10);
        assertThat(records(token,true).get(habit)).as("the two series never join").isEqualTo(1);

        // Another account with the same habit ID is not bound by these instants and cannot reach them.
        String outsider=account("same-day-archive-outsider").path("accessToken").asString();
        assertThat(sendHabitAt(outsider,1,"2026-12-08T14:00:00Z",archival(habit,null)).at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        sendHabitAt(outsider,2,"2026-12-01T13:00:00Z",create);
        assertThat(sendHabitMark(outsider,3,habit,"2026-12-08","2026-12-08T13:30:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
    }
    @Test void aReactivationSyncedLaterKeepsWhatTheSameDeviceDidAfterIt() throws Exception {
        // REQ-HAB-007 / Q318: the reactivation keeps the client instant, the same clock of the archiving and of the records.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-05T18:00:00Z");
        String token=account("offline-reactivation").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-01");
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",create);
        sendHabitMark(token,sequence++,habit,"2026-12-04","2026-12-04T13:00:00Z");
        sendHabitAt(token,sequence++,"2026-12-05T15:00:00Z",archival(habit,"2026-12-05T15:00:00Z"));
        // Everything below happened offline on 2026-12-08 and is accepted on the next logical day.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-09T14:00:00Z");
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-08T13:00:00Z",archival(habit,null)),"habit").path("seriesStartDayKey").asString()).isEqualTo("2026-12-09");
        var marked=sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T13:02:00Z");
        assertThat(marked.at("/results/0/receipt/status").asString()).as("made on its own day after reactivating").isEqualTo("accepted");
        assertThat(projection(marked,"xpGrant").path("amount").asInt()).isEqualTo(10);
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-08T13:03:00Z").at("/results/0/receipt/error/code").asString())
            .as("a day of the archived period").isEqualTo("day_invalid");
        assertThat(records(token,true).get(habit)).as("the archived days are not due between the two records (Q301)").isEqualTo(2);
        var archived=sendHabitAt(token,sequence++,"2026-12-08T13:05:00Z",archival(habit,"2026-12-08T13:05:00Z"));
        assertThat(projection(archived,"habit").path("archivedAt").asString()).isEqualTo("2026-12-08T13:05:00.000Z");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T13:10:00Z").at("/results/0/receipt/error/code").asString()).isEqualTo("day_invalid");
    }
    @Test void aRepeatedFulfilmentThatArrivesAfterTheArchivingKeepsTheXpAlreadyGranted() throws Exception {
        // REQ-HAB-007 / Q134 / Q301: the same day marked on two devices, with the archiving accepted between them.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T18:00:00Z");
        String token=account("repeated-mark-archive").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-08");
        sendHabitAt(token,sequence++,"2026-12-08T11:00:00Z",create);
        var granted=projection(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T13:00:00Z"),"xpGrant");
        assertThat(granted.path("active").asBoolean()).isTrue();
        sendHabitAt(token,sequence++,"2026-12-08T15:00:00Z",archival(habit,"2026-12-08T15:00:00Z"));
        var repeated=sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T12:00:00Z");
        assertThat(repeated.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(projection(repeated,"xpGrant").path("active").asBoolean(true)).isTrue();
        var page=snapshotPage(token);
        assertThat(java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false)
            .filter(item->item.path("kind").asString().equals("xpGrant")&&item.at("/value/grantId").equals(granted.path("grantId")))
            .allMatch(item->item.at("/value/active").asBoolean())).isTrue();
    }
    @Test void anAcceptedArchivingOrReactivationPrevailsWhenTheDeviceClocksDiverge() throws Exception {
        // REQ-HAB-007 / Q318: the last accepted change decides, even when its device clock is behind the previous one.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T18:00:00Z");
        String token=account("diverging-clocks").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),other=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-01");
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",create);
        sendHabitAt(token,sequence++,"2026-12-08T15:00:00Z",archival(habit,"2026-12-08T15:00:00Z"));
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",archival(habit,null)),"habit").has("archivedAt")).isFalse();
        // Active again: its title is taken.
        var again=(tools.jackson.databind.node.ObjectNode)createCommand(other);
        again.put("startDayKey","2026-12-08");
        assertThat(sendHabitAt(token,sequence++,"2026-12-08T16:00:00Z",again).at("/results/0/receipt/error/code").asString()).isEqualTo("title_unavailable");
        var archived=sendHabitAt(token,sequence++,"2026-12-08T14:30:00Z",archival(habit,"2026-12-08T14:30:00Z"));
        assertThat(projection(archived,"habit").has("archivedAt")).isTrue();
        assertThat(sendHabitAt(token,sequence++,"2026-12-08T16:10:00Z",again).at("/results/0/receipt/status").asString()).isEqualTo("accepted");
    }
    @Test void aHabitReactivatedBeforeTheInstantWasStoredFollowsTheLogicalDayOfTheRecord() throws Exception {
        // REQ-HAB-007 / Q309: the shape V22 left, without either instant.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T18:00:00Z");
        String token=account("legacy-reactivation").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-12-01");
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",create);
        sendHabitAt(token,sequence++,"2026-12-05T13:00:00Z",archival(habit,"2026-12-05T13:00:00Z"));
        sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",archival(habit,null));
        try(var owner=java.sql.DriverManager.getConnection(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());
            var legacy=owner.prepareStatement("update habits set archived_at=null,reactivated_at=null where id=?::uuid")) {
            legacy.setString(1,habit);assertThat(legacy.executeUpdate()).isEqualTo(1);
        }
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-04","2026-12-05T12:00:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-08T12:00:00Z").at("/results/0/receipt/error/code").asString()).isEqualTo("day_invalid");
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T15:00:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
    }
    @Test void aWeeklySeriesReactivatedInAFulfilledWeekRestartsAfterThatWeekAndNeverJoinsTheOldOne() throws Exception {
        // REQ-HAB-007 / Q279 / Q301. Quota of one; 2026-11-30 is a Monday. The week of 2026-12-07 is met before the archiving.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-01T15:00:00Z");
        String token=account("weekly-archive").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        var create=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        create.put("startDayKey","2026-11-30").put("scheduleKind","times_per_week").put("timesPerWeek",1);
        sendHabitAt(token,sequence++,"2026-11-30T13:00:00Z",create);
        sendHabitMark(token,sequence++,habit,"2026-12-01","2026-12-01T14:00:00Z");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        sendHabitMark(token,sequence++,habit,"2026-12-07","2026-12-08T13:00:00Z");
        var archive=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().put("archivedAt","2026-12-08T14:00:00Z"));
        sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",archive);
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-09T15:00:00Z");
        var reactivate=dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().putNull("archivedAt"));
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-09T14:00:00Z",reactivate),"habit").path("seriesStartDayKey").asString()).isEqualTo("2026-12-09");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-10T15:00:00Z");
        sendHabitMark(token,sequence++,habit,"2026-12-10","2026-12-10T14:00:00Z");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-30T15:00:00Z");
        for(String day:new String[]{"2026-12-15","2026-12-22","2026-12-29"}) sendHabitMark(token,sequence++,habit,day,day+"T14:00:00Z");
        // Old series: two weeks. New series: the weeks of 14, 21 and 28; the partial week of the restart is not evaluated.
        assertThat(records(token,true).get(habit)).isEqualTo(3);
        String outsider=account("weekly-archive-outsider").path("accessToken").asString();
        assertThat(records(outsider,true)).isEmpty();
    }
    @Test void aNegativeHabitKeepsOneRecordPerDayTheXpAlreadyEarnedAndTheRecordReached() throws Exception {
        // REQ-HAB-012 / Q133 / Q311 / Q312 / Q314 / Q316. Sao Paulo logical days.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        var owner=account("negative");
        String token=owner.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),binary=dev.ritmo.shared.Json.id(),otherDevice=dev.ritmo.shared.Json.id();
        int sequence=1;
        var created=projection(sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",negativeHabit(habit,"2026-12-01")),"habit");
        assertThat(created.path("habitType").asString()).isEqualTo("negative");
        // Seven closed days without any record: the series advanced by itself.
        assertThat(records(token,true).get(habit)).isEqualTo(7);

        var resisted=sendNegative(token,sequence++,habit,"2026-12-08","2026-12-08T14:00:00Z","resisted");
        assertThat(projection(resisted,"habitDay").path("status").asString()).isEqualTo("resisted");
        assertThat(projection(resisted,"habitDay").path("done").asBoolean()).isTrue();
        var grant=projection(resisted,"xpGrant");
        assertThat(grant.path("amount").asInt()).isEqualTo(10);
        assertThat(records(token,true).get(habit)).as("today counts with an explicit record").isEqualTo(8);

        // The last accepted record prevails, from any device, and a relapse never takes back the ten points.
        var relapse=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),1,negativeRecord(habit,"2026-12-08","relapse"));
        relapse.put("deviceId",otherDevice).put("occurredAt","2026-12-08T13:30:00Z");
        var relapsed=post("sync/push",token,batch(relapse),200);
        assertThat(projection(relapsed,"habitDay").path("status").asString()).isEqualTo("relapse");
        assertThat(projection(relapsed,"habitDay").path("done").asBoolean()).isFalse();
        assertThat(relapsed.at("/results/0/projections").toString()).doesNotContain("\"active\":false","reverse");
        assertThat(post("sync/push",token,batch(relapse),200).at("/results/0/replayed").asBoolean()).isTrue();
        var page=snapshotPage(token);
        var day=java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false)
            .filter(item->item.path("kind").asString().equals("habitDay")).toList();
        assertThat(day).hasSize(1);
        assertThat(day.getFirst().at("/value/status").asString()).isEqualTo("relapse");
        var grants=java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false)
            .filter(item->item.path("kind").asString().equals("xpGrant")&&item.at("/value/sourceType").asString().equals("habit_log")).toList();
        assertThat(grants).hasSize(1);
        assertThat(grants.getFirst().at("/value/active").asBoolean()).isTrue();
        assertThat(records(token,true).get(habit)).as("the record already reached stays").isEqualTo(8);

        // Resisting again restores the state without a second grant.
        var again=sendNegative(token,sequence++,habit,"2026-12-08","2026-12-08T14:10:00Z","resisted");
        assertThat(projection(again,"xpGrant").path("grantId")).isEqualTo(grant.path("grantId"));
        assertThat(projection(again,"xpBudget").path("consumed").asInt()).isEqualTo(10);

        // A retroactive relapse follows the seven-day window, earns nothing and keeps the record (Q316).
        var retro=sendNegative(token,sequence++,habit,"2026-12-04","2026-12-08T14:20:00Z","relapse");
        assertThat(retro.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(projection(retro,"xpGrant").isMissingNode()).isTrue();
        assertThat(records(token,true).get(habit)).isEqualTo(8);
        assertThat(sendNegative(token,sequence++,habit,"2026-11-30","2026-12-08T14:21:00Z","relapse").at("/results/0/receipt/error/code").asString())
            .as("before the habit started").isEqualTo("day_invalid");
        assertThat(sendNegative(token,sequence++,habit,"2026-12-09","2026-12-08T14:22:00Z","resisted").at("/results/0/receipt/error/code").asString())
            .as("a future day").isEqualTo("day_invalid");

        // Each command belongs to its own habit type, and a negative habit has no schedule to propose (Q310).
        assertThat(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T14:30:00Z").at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        var rule=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit)
            .set("schedule",dev.ritmo.shared.Json.object().put("scheduleKind","interval").put("intervalDays",2));
        assertThat(sendHabitAt(token,sequence++,"2026-12-08T14:31:00Z",rule).at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        var walk=(tools.jackson.databind.node.ObjectNode)createCommand(binary);
        walk.put("title","Correr").put("startDayKey","2026-12-08");
        sendHabitAt(token,sequence++,"2026-12-08T14:32:00Z",walk);
        assertThat(sendNegative(token,sequence++,binary,"2026-12-08","2026-12-08T14:33:00Z","resisted").at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");

        // Another account neither records on this habit nor sees its days.
        var other=account("negative-outsider");String outsider=other.path("accessToken").asString();
        assertThat(sendNegative(outsider,1,habit,"2026-12-08","2026-12-08T14:40:00Z","relapse").at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        assertThat(snapshotPage(outsider).path("entities").toString()).doesNotContain(habit,"relapse");
        assertThat(records(outsider,true)).isEmpty();
        assertThat(projection(sendNegative(token,sequence++,habit,"2026-12-08","2026-12-08T14:41:00Z","resisted"),"habitDay").path("status").asString()).isEqualTo("resisted");
        try(var domain=connection("ritmo_domain","test-domain")) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {
                setting.setString(1,other.path("accountId").asString());setting.execute();
            }
            try(var query=domain.prepareStatement("select status from habit_day_states where habit_id=?::uuid")) {
                query.setString(1,habit);
                try(var rows=query.executeQuery()) {assertThat(rows.next()).isFalse();}
            }
            domain.rollback();
        }

        // Deleting clears the records and their points, like any other habit.
        var removed=sendHabitAt(token,sequence++,"2026-12-08T14:50:00Z",dev.ritmo.shared.Json.object().put("type","habit.delete").put("habitId",habit));
        assertThat(removed.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(removed.at("/results/0/projections").toString()).doesNotContain("\"status\":\"resisted\"");
    }
    @Test void anArchivedNegativeHabitFreezesAndItsReactivationStartsFromZeroWithoutLosingTheRecord() throws Exception {
        // REQ-HAB-007 / REQ-HAB-012 / Q134 / Q301. The archiving and the reactivation arrive in the same batch.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-06T15:00:00Z");
        String token=account("negative-archive").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",negativeHabit(habit,"2026-12-01"));
        var archived=sendHabitAt(token,sequence++,"2026-12-06T14:00:00Z",archival(habit,"2026-12-06T14:00:00Z"));
        assertThat(projection(archived,"habit").has("previousArchivedAt")).isFalse();
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-20T15:00:00Z");
        assertThat(records(token,true).get(habit)).as("frozen at the eve of the archiving").isEqualTo(5);
        var reactivated=projection(sendHabitAt(token,sequence++,"2026-12-20T14:00:00Z",archival(habit,null)),"habit");
        assertThat(reactivated.path("seriesStartDayKey").asString()).isEqualTo("2026-12-20");
        assertThat(reactivated.path("previousArchivedAt").asString()).isEqualTo("2026-12-06T14:00:00.000Z");
        assertThat(sendNegative(token,sequence++,habit,"2026-12-19","2026-12-20T14:10:00Z","relapse").at("/results/0/receipt/error/code").asString()).isEqualTo("day_invalid");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-22T15:00:00Z");
        assertThat(records(token,true).get(habit)).as("two new days never join the old five").isEqualTo(5);
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-26T15:00:00Z");
        assertThat(records(token,true).get(habit)).isEqualTo(6);
        // Archived again: the clean days of the first series are still due, so a day another habit fulfilled then is not perfect (Q282).
        String other=dev.ritmo.shared.Json.id();
        sendHabitAt(token,sequence++,"2026-12-26T14:00:00Z",archival(habit,"2026-12-26T14:00:00Z"));
        var walk=(tools.jackson.databind.node.ObjectNode)createCommand(other);
        walk.put("startDayKey","2026-12-02");
        sendHabitAt(token,sequence++,"2026-12-02T13:00:00Z",walk);
        assertThat(sendHabitMark(token,sequence++,other,"2026-12-03","2026-12-03T13:00:00Z").at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(globalAwards(token)).doesNotContain("perfect_day");
    }
    @Test void aRelapseCountsAsARegistrationForTheGlobalStreakAndForTheRegistrationAchievements() throws Exception {
        // Q319: the explicit relapse is a record of the day, without XP.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        String token=account("negative-global").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",negativeHabit(habit,"2026-12-01"));
        assertThat(globalAwards(token)).as("silence is not activity").doesNotContain("first_week");
        for(int day=2;day<=8;day++) {
            var result=sendNegative(token,sequence++,habit,"2026-12-0"+day,"2026-12-08T14:00:00Z","relapse");
            assertThat(result.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
            assertThat(projection(result,"xpGrant").isMissingNode()).isTrue();
        }
        assertThat(globalAwards(token)).contains("first_week").doesNotContain("days_7","perfect_day");
    }
    private tools.jackson.databind.node.ObjectNode correction(String habit,String type) {
        var command=dev.ritmo.shared.Json.object().put("type","habit.correctType").put("habitId",habit).put("habitType",type).put("scheduleKind","daily");
        command.set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
        return command;
    }
    private tools.jackson.databind.node.ObjectNode quantityCorrection(String habit,String unit,String target) {
        return correction(habit,"quantitative").put("unit",unit).put("targetAmount",target);
    }
    private static String outcome(tools.jackson.databind.JsonNode result) {
        return result.at("/results/0/receipt/status").asString().equals("accepted")?"accepted":result.at("/results/0/receipt/error/code").asString();
    }
    private tools.jackson.databind.node.ObjectNode habitOn(String habit,String title,String start) {
        return ((tools.jackson.databind.node.ObjectNode)createCommand(habit)).put("title",title).put("startDayKey",start);
    }
    @Test void aHabitWithoutRecordsTakesAnotherTypeFromTheLogicalDayOfAcceptance() throws Exception {
        // REQ-HAB-007 / Q323. Thirty days as a binary habit that was never marked give neither a streak nor XP.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        var owner=account("correct-type");
        String token=owner.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),other=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-11-08T13:00:00Z",habitOn(habit,"Fumar","2026-11-08"));
        var corrected=sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",correction(habit,"negative"));
        assertThat(outcome(corrected)).isEqualTo("accepted");
        var value=projection(corrected,"habit");
        assertThat(value.path("habitType").asString()).isEqualTo("negative");
        assertThat(value.path("startDayKey").asString()).isEqualTo("2026-12-08");
        assertThat(value.path("seriesStartDayKey").asString()).isEqualTo("2026-12-08");
        assertThat(value.path("typeStartDayKey").asString()).isEqualTo("2026-12-08");
        assertThat(value.path("typeRevision")).isEqualTo(value.path("revision"));
        assertThat(records(token,true)).as("no streak and no milestone from the previous days").doesNotContainKey(habit);
        assertThat(outcome(sendNegative(token,sequence++,habit,"2026-12-07","2026-12-08T14:10:00Z","relapse"))).as("the previous days do not count").isEqualTo("day_invalid");
        // The habit can still be corrected: to a quantity, then to another unit, each with its own target in force today.
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-08T14:20:00Z",quantityCorrection(habit,"km","5.000")))).isEqualTo("accepted");
        var unit=sendHabitAt(token,sequence++,"2026-12-08T14:30:00Z",quantityCorrection(habit," min ","30.000"));
        assertThat(projection(unit,"habit").path("unit").asString()).isEqualTo("min");
        assertThat(projection(unit,"habitRule").path("targetAmount").asString()).isEqualTo("30.000");
        assertThat(projection(unit,"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-12-08");
        var rules=java.util.stream.StreamSupport.stream(snapshotPage(token).path("entities").spliterator(),false)
            .filter(item->item.path("kind").asString().equals("habitRule")).toList();
        assertThat(rules).as("superseded rules are not delivered").hasSize(1);
        assertThat(projection(sendHabitAmount(token,sequence++,habit,"2026-12-08","2026-12-08T14:40:00Z","5.000"),"habitDay").path("done").asBoolean()).isFalse();
        var reached=sendHabitAmount(token,sequence++,habit,"2026-12-08","2026-12-08T14:41:00Z","25.000");
        assertThat(projection(reached,"habitDay").path("done").asBoolean()).isTrue();
        assertThat(projection(reached,"xpGrant").path("amount").asInt()).isEqualTo(10);
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-08T14:50:00Z",quantityCorrection(habit,"h","1.000")))).isEqualTo("habit_type_locked");

        // Another account can neither correct this habit nor see that it was corrected.
        var outsider=account("correct-type-outsider");String stranger=outsider.path("accessToken").asString();
        sendHabitAt(token,sequence++,"2026-12-08T14:51:00Z",habitOn(other,"Outro","2026-12-08"));
        assertThat(outcome(sendHabitAt(stranger,1,"2026-12-08T14:52:00Z",correction(other,"negative")))).isEqualTo("resource_inaccessible");
        assertThat(snapshotPage(stranger).path("entities").toString()).doesNotContain(habit,other,"typeRevision");
        assertThat(outcome(sendHabitMark(token,sequence++,other,"2026-12-08","2026-12-08T14:53:00Z"))).as("the refused attempt changed nothing").isEqualTo("accepted");
    }
    @Test void anyRecordAlreadyMadeLocksTheTypeEvenWhenUndoneOrFromAnotherDevice() throws Exception {
        // Q130 / Q324.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        String token=account("locked-type").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-12-08T13:00:00Z",habitOn(habit,"Ler","2026-12-08"));
        var mark=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),1,dev.ritmo.shared.Json.object().put("type","habit.mark").put("habitId",habit)
            .put("dayKey","2026-12-08").set("timeContext",correction(habit,"binary").path("timeContext")).set("observedUndoIds",dev.ritmo.shared.Json.array()));
        post("sync/push",token,batch(mark.put("deviceId",dev.ritmo.shared.Json.id()).put("occurredAt","2026-12-08T13:30:00Z")),200);
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-08T13:10:00Z",correction(habit,"negative")))).as("made first, accepted later").isEqualTo("habit_type_locked");
        sendHabitAt(token,sequence++,"2026-12-08T13:40:00Z",dev.ritmo.shared.Json.object().put("type","habit.unmark").put("habitId",habit)
            .put("dayKey","2026-12-08").set("timeContext",correction(habit,"binary").path("timeContext")));
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-08T13:50:00Z",correction(habit,"negative")))).as("an undone record still counts").isEqualTo("habit_type_locked");
        assertThat(outcome(sendHabitMark(token,sequence++,habit,"2026-12-08","2026-12-08T14:00:00Z"))).as("the habit is still binary").isEqualTo("accepted");
    }
    @Test void aCorrectedNegativeHabitKeepsItsRecordAndMilestonesAndRestartsFromZero() throws Exception {
        // Q325. Twelve closed days without a relapse, never evaluated before the correction that ends them.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-13T15:00:00Z");
        String token=account("corrected-negative").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",negativeHabit(habit,"2026-12-01"));
        var op=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),sequence++,correction(habit,"binary"));
        assertThat(outcome(pushWithRewards(token,op.put("occurredAt","2026-12-13T14:00:00Z")))).isEqualTo("accepted");
        assertThat(records(token,true).get(habit)).isEqualTo(12);
        assertThat(milestones(token)).containsExactly(50);
        // One fulfilled day is a new series of one; the days of the previous type neither join it nor lower the record.
        assertThat(outcome(sendHabitMark(token,sequence++,habit,"2026-12-13","2026-12-13T14:10:00Z"))).isEqualTo("accepted");
        assertThat(records(token,true).get(habit)).isEqualTo(12);
        for(int day=14;day<=26;day++) {
            RESET_CLOCK.now=java.time.Instant.parse("2026-12-"+day+"T15:00:00Z");
            sendHabitMark(token,sequence++,habit,"2026-12-"+day,"2026-12-"+day+"T14:00:00Z");
        }
        assertThat(records(token,true).get(habit)).isEqualTo(14);
        sendHabitAt(token,sequence++,"2026-12-26T14:20:00Z",dev.ritmo.shared.Json.object().put("type","habit.unmark").put("habitId",habit)
            .put("dayKey","2026-12-26").set("timeContext",correction(habit,"binary").path("timeContext")));
        assertThat(records(token,true).get(habit)).as("only the kept days are a floor").isEqualTo(13);
        assertThat(milestones(token)).as("the same milestone is never paid twice").containsExactly(50);
    }
    @Test void theRecordKeptInDaysIsNotShownInWeeks() throws Exception {
        // Q295 / Q325: the record follows the unit of the rule in force and the kept days return with a daily one.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-13T15:00:00Z");
        String token=account("corrected-weekly").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        sendHabitAt(token,1,"2026-12-01T13:00:00Z",negativeHabit(habit,"2026-12-01"));
        assertThat(records(token,true).get(habit)).isEqualTo(12);
        assertThat(outcome(sendHabitAt(token,2,"2026-12-13T14:00:00Z",correction(habit,"binary").put("scheduleKind","times_per_week").put("timesPerWeek",3)))).isEqualTo("accepted");
        assertThat(records(token,true).get(habit)).isZero();
        assertThat(outcome(sendHabitAt(token,3,"2026-12-13T14:10:00Z",correction(habit,"binary")))).isEqualTo("accepted");
        assertThat(records(token,true).get(habit)).isEqualTo(12);
    }
    @Test void aRecordOfThePreviousTypeThatArrivesLaterIsRefusedAndWhatTheDeviceDidAfterCorrectingIsKept() throws Exception {
        // Q323 / Q326. The correction was made offline on the 5th and is only accepted on the 8th.
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-08T15:00:00Z");
        String token=account("late-type").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),amount=dev.ritmo.shared.Json.id();
        int sequence=1;
        sendHabitAt(token,sequence++,"2026-12-01T13:00:00Z",habitOn(habit,"Correr","2026-12-01"));
        // A weekly rule that would start next Monday is void after the correction.
        var weekly=dev.ritmo.shared.Json.object().put("type","habit.proposeRule").put("habitId",habit)
            .set("schedule",dev.ritmo.shared.Json.object().put("scheduleKind","times_per_week").put("timesPerWeek",2));
        assertThat(projection(sendHabitAt(token,sequence++,"2026-12-01T14:00:00Z",weekly),"habitRule").path("effectiveDayKey").asString()).isEqualTo("2026-12-14");
        var corrected=projection(sendHabitAt(token,sequence++,"2026-12-05T13:00:00Z",quantityCorrection(habit,"km","2.000")),"habit");
        assertThat(corrected.path("startDayKey").asString()).isEqualTo("2026-12-05");
        assertThat(corrected.path("seriesStartDayKey").asString()).isEqualTo("2026-12-08");
        var offline=sendHabitAmount(token,sequence++,habit,"2026-12-05","2026-12-05T14:00:00Z","2.000");
        assertThat(outcome(offline)).isEqualTo("accepted");
        assertThat(projection(offline,"xpGrant").path("amount").asInt()).isEqualTo(10);
        assertThat(outcome(sendHabitAmount(token,sequence++,habit,"2026-12-04","2026-12-05T14:00:00Z","2.000"))).isEqualTo("day_invalid");
        // Another device, offline since before the correction.
        assertThat(outcome(sendHabitMark(token,sequence++,habit,"2026-12-05","2026-12-05T12:00:00Z"))).isEqualTo("habit_type_changed");
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-05T12:00:00Z",weekly))).isEqualTo("habit_type_changed");
        assertThat(outcome(sendHabitAmount(token,sequence++,habit,"2026-12-05","2026-12-05T12:00:00Z","30.000"))).as("an amount in an unknown unit").isEqualTo("habit_type_changed");
        assertThat(outcome(sendHabitAt(token,sequence++,"2026-12-08T14:00:00Z",quantityCorrection(habit,"min","30.000")))).isEqualTo("habit_type_locked");
        RESET_CLOCK.now=java.time.Instant.parse("2026-12-14T15:00:00Z");
        assertThat(projection(sendHabitAmount(token,sequence++,habit,"2026-12-14","2026-12-14T14:00:00Z","2.000"),"habitDay").path("done").asBoolean()).isTrue();
    }
    private tools.jackson.databind.JsonNode pushWithRewards(String token,tools.jackson.databind.JsonNode operation) throws Exception {
        var response=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/push"))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .header("X-Ritmo-Streak-Protections","1").header("X-Ritmo-Achievement-Rewards","1")
            .header("Idempotency-Key",dev.ritmo.shared.Json.id()).header("Authorization","Bearer "+token)
            .POST(HttpRequest.BodyPublishers.ofString(batch(operation))).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        return dev.ritmo.shared.Json.read(response.body());
    }
    private java.util.List<Integer> milestones(String token) throws Exception {
        var result=new java.util.ArrayList<Integer>();
        for(var entity:rewardsPage(token,true).path("entities")) if(entity.at("/value/sourceType").asString("").equals("streak_milestone"))
            result.add(entity.at("/value/amount").asInt());
        return result;
    }
    private java.util.Set<String> globalAwards(String token) throws Exception {
        var result=new java.util.HashSet<String>();
        for(var entity:rewardsPage(token,true).path("entities")) if(entity.path("kind").asString().equals("achievement"))
            result.add(entity.at("/value/code").asString());
        return result;
    }
    private tools.jackson.databind.JsonNode negativeHabit(String habit,String start) {
        return ((tools.jackson.databind.node.ObjectNode)createCommand(habit)).put("title","Fumar").put("habitType","negative").put("startDayKey",start);
    }
    private tools.jackson.databind.JsonNode negativeRecord(String habit,String day,String status) {
        return dev.ritmo.shared.Json.object().put("type","habit.recordNegative").put("habitId",habit).put("dayKey",day).put("status",status)
            .set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"));
    }
    private tools.jackson.databind.JsonNode sendNegative(String token,int sequence,String habit,String day,String at,String status) throws Exception {
        return sendHabitAt(token,sequence,at,negativeRecord(habit,day,status));
    }
    private tools.jackson.databind.JsonNode snapshotPage(String token) throws Exception {
        var manifest=post("sync/snapshots",token,"{}",201);
        return getSync("snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,200);
    }
    private tools.jackson.databind.JsonNode archival(String habit,String at) {
        return dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().put("archivedAt",at));
    }
    private tools.jackson.databind.JsonNode rewardsPage(String token,boolean rewards) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/snapshots"))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .header("X-Ritmo-Streak-Protections","1").header("Idempotency-Key",dev.ritmo.shared.Json.id()).header("Authorization","Bearer "+token);
        if(rewards) request.header("X-Ritmo-Achievement-Rewards","1");
        var response=HttpClient.newHttpClient().send(request.POST(HttpRequest.BodyPublishers.ofString("{}")).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
        var manifest=dev.ritmo.shared.Json.read(response.body());
        var get=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/snapshots/"+manifest.path("snapshotId").asString()
            +"?cursor="+java.net.URLEncoder.encode(manifest.path("firstPageCursor").asString(),java.nio.charset.StandardCharsets.UTF_8)))
            .header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0").header("X-Ritmo-Streak-Protections","1").header("Authorization","Bearer "+token);
        if(rewards) get.header("X-Ritmo-Achievement-Rewards","1");
        var pageResponse=HttpClient.newHttpClient().send(get.GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(pageResponse.statusCode()).as(pageResponse.body()).isEqualTo(200);
        return dev.ritmo.shared.Json.read(pageResponse.body());
    }
    private java.util.Map<String,Integer> records(String token,boolean rewards) throws Exception {
        var result=new java.util.HashMap<String,Integer>();
        for(var entity:rewardsPage(token,rewards).path("entities")) if(entity.path("kind").asString().equals("habitStreak"))
            result.put(entity.at("/value/habitId").asString(),entity.at("/value/longestStreak").asInt());
        return result;
    }
    private tools.jackson.databind.JsonNode sendHabitMark(String token,int sequence,String habit,String day,String at) throws Exception {
        return sendHabitAt(token,sequence,at,dev.ritmo.shared.Json.object().put("type","habit.mark").put("habitId",habit).put("dayKey",day)
            .set("timeContext",dev.ritmo.shared.Json.read("{\"timezone\":\"America/Sao_Paulo\",\"dayStartHour\":4}"))
            .set("observedUndoIds",dev.ritmo.shared.Json.array()));
    }
    private tools.jackson.databind.JsonNode sendHabitAmount(String token,int sequence,String habit,String day,String at,String amount) throws Exception {
        var command=(tools.jackson.databind.node.ObjectNode)contribution("addContribution",habit,dev.ritmo.shared.Json.id(),amount);
        return sendHabitAt(token,sequence,at,command.put("dayKey",day));
    }
    private tools.jackson.databind.JsonNode projection(tools.jackson.databind.JsonNode result,String kind) {
        for(var item:result.at("/results/0/projections"))
            if(item.path("kind").asString().equals(kind)) return item.path("value");
        return result.path("missing");
    }
    @Test void habitRemindersAppearInThePushPullAndSnapshot() throws Exception {
        var session=account("reminders");
        String token=session.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        var before=post("sync/snapshots",token,"{}",201);
        var initial=getSync("snapshots/"+before.path("snapshotId").asString()+"?cursor="+before.path("firstPageCursor").asString(),token,200);
        var command=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        var reminders=dev.ritmo.shared.Json.array().add("07:30").add("21:00");
        command.set("reminderTimes",reminders);
        var created=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,command)),200);
        assertThat(created.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(created.at("/results/0/projections/0/value/reminderTimes")).isEqualTo(reminders);
        var pulled=getSync("pull?cursor="+initial.path("pullCursor").asString(),token,200);
        assertThat(pulled.at("/changes/0/entities/0/value/reminderTimes")).isEqualTo(reminders);
        var manifest=post("sync/snapshots",token,"{}",201);
        var page=getSync("snapshots/"+manifest.path("snapshotId").asString()+"?cursor="+manifest.path("firstPageCursor").asString(),token,200);
        var saved=java.util.stream.StreamSupport.stream(page.path("entities").spliterator(),false)
            .filter(item->item.path("kind").asString().equals("habit")).findFirst().orElseThrow();
        assertThat(saved.at("/value/reminderTimes")).isEqualTo(reminders);
    }
    @Test void habitRemindersReplaceTheWholeFieldInAcceptanceOrderAndRejectInvalidSchedules() throws Exception {
        String token=account("reminder-edits").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        var created=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,createCommand(habit))),200);
        assertThat(created.at("/results/0/projections/0/value/reminderTimes").size()).isZero();
        var first=operation(dev.ritmo.shared.Json.id(),2,remindersPatch(habit,"07:30","21:00"));
        var firstAccepted=post("sync/push",token,batch(first),200);
        assertThat(firstAccepted.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var later=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),3,remindersPatch(habit,"00:00","17:25","23:59"));
        later.put("occurredAt","2026-09-25T12:55:00Z");
        var laterAccepted=post("sync/push",token,batch(later),200);
        var current=laterAccepted.at("/results/0/projections/0/value/reminderTimes");
        assertThat(current).isEqualTo(dev.ritmo.shared.Json.array().add("00:00").add("17:25").add("23:59"));
        var replayed=post("sync/push",token,batch(first),200);
        assertThat(replayed.at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(replayed.at("/results/0/projections/0/value/reminderTimes")).isEqualTo(current);
        var badCount=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),4,remindersPatch(habit,"00:00","07:30","12:00","21:00"))),200);
        assertThat(badCount.at("/results/0/receipt/error/code").asString()).isEqualTo("validation_failed");
        var badTime=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),5,remindersPatch(habit,"24:00"))),200);
        assertThat(badTime.at("/results/0/receipt/error/code").asString()).isEqualTo("validation_failed");
        var unchanged=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),6,
            dev.ritmo.shared.Json.read("""
                {"type":"habit.patchMetadata","habitId":"%s","patch":{"title":"Caminhar no parque"}}
                """.formatted(habit)))),200);
        assertThat(unchanged.at("/results/0/projections/0/value/reminderTimes")).isEqualTo(current);
        var cleared=post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),7,remindersPatch(habit))),200);
        assertThat(cleared.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        assertThat(cleared.at("/results/0/projections/0/value/reminderTimes")).isEqualTo(dev.ritmo.shared.Json.array());
    }
    @Test void anotherAccountCannotEditOrReadHabitReminderTimes() throws Exception {
        var owner=account("reminder-owner");var outsider=account("reminder-outsider");
        String ownerToken=owner.path("accessToken").asString(),outsiderToken=outsider.path("accessToken").asString();
        String habit=dev.ritmo.shared.Json.id();
        var command=(tools.jackson.databind.node.ObjectNode)createCommand(habit);
        command.set("reminderTimes",dev.ritmo.shared.Json.array().add("07:30"));
        var created=post("sync/push",ownerToken,batch(operation(dev.ritmo.shared.Json.id(),1,command)),200);
        assertThat(created.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var denied=post("sync/push",outsiderToken,batch(operation(dev.ritmo.shared.Json.id(),1,remindersPatch(habit,"19:45"))),200);
        assertThat(denied.at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        var foreign=post("sync/snapshots",outsiderToken,"{}",201);
        var page=getSync("snapshots/"+foreign.path("snapshotId").asString()+"?cursor="+foreign.path("firstPageCursor").asString(),outsiderToken,200);
        assertThat(page.path("entities").toString()).doesNotContain(habit);
        var pulled=getSync("pull?cursor="+page.path("pullCursor").asString(),outsiderToken,200);
        assertThat(pulled.path("changes").isEmpty()).isTrue();
        try(var domain=connection("ritmo_domain","test-domain")) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {
                setting.setString(1,outsider.path("accountId").asString());setting.execute();
            }
            try(var query=domain.prepareStatement("select reminder_times from habits where user_id=?::uuid and id=?::uuid")) {
                query.setString(1,owner.path("accountId").asString());query.setString(2,habit);
                try(var rows=query.executeQuery()) {assertThat(rows.next()).isFalse();}
            }
            domain.rollback();
        }
    }
    private tools.jackson.databind.JsonNode remindersPatch(String habit,String... times) {
        var reminders=dev.ritmo.shared.Json.array();
        for(String time:times) reminders.add(time);
        return dev.ritmo.shared.Json.object().put("type","habit.patchMetadata").put("habitId",habit)
            .set("patch",dev.ritmo.shared.Json.object().set("reminderTimes",reminders));
    }
    @Test void habitMarkUsesManualByDefaultAndStoresTheExplicitOrigin() throws Exception {
        var session=account("reminder-origins");
        String token=session.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,createCommand(habit))),200);
        var first=(tools.jackson.databind.node.ObjectNode)dev.ritmo.shared.Json.read("""
            {"type":"habit.mark","habitId":"%s","dayKey":"2026-09-25","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}
            """.formatted(habit));
        String manualId=dev.ritmo.shared.Json.id(),notificationId=dev.ritmo.shared.Json.id();
        var manual=post("sync/push",token,batch(operation(manualId,2,first)),200);
        assertThat(manual.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var notification=operation(notificationId,3,first.deepCopy().put("source","notification"));
        var marked=post("sync/push",token,batch(notification),200);
        assertThat(marked.at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        var replayed=post("sync/push",token,batch(notification),200);
        assertThat(replayed.at("/results/0/replayed").asBoolean()).isTrue();
        // PRD §4: the requests of the assistant say whether they were typed or spoken.
        int sequence=4;
        for(String source:java.util.List.of("assistant_text","assistant_voice"))
            assertThat(post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),sequence++,first.deepCopy().put("source",source))),200)
                .at("/results/0/receipt/status").asString()).isEqualTo("accepted");
        post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),sequence,first.deepCopy().put("source","assistant"))),400);
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var query=owner.prepareStatement("select source from habit_binary_facts where user_id=?::uuid order by accepted_revision")) {
            query.setString(1,session.path("accountId").asString());
            try(var rows=query.executeQuery()) {
                for(String source:java.util.List.of("manual","notification","assistant_text","assistant_voice")) {
                    assertThat(rows.next()).isTrue();assertThat(rows.getString(1)).isEqualTo(source);
                }
                assertThat(rows.next()).isFalse();
            }
        }
    }
    @Test void aRequiredXpFailureRollsBackTheFactReceiptAndFeedAndCanBeRetried() throws Exception {
        var account=account("rollback");String user=account.path("accountId").asString(),token=account.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        post("sync/push",token,batch(operation(dev.ritmo.shared.Json.id(),1,createCommand(habit))),200);
        var mark=operation(dev.ritmo.shared.Json.id(),2,dev.ritmo.shared.Json.read("""
            {"type":"habit.mark","habitId":"%s","dayKey":"2026-09-25","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}
            """.formatted(habit)));
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.createStatement()) {
            statement.execute("CREATE FUNCTION test_fail_xp() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.user_id='"+user+"'::uuid THEN RAISE EXCEPTION 'test storage failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_fail_xp BEFORE INSERT ON xp_events FOR EACH ROW EXECUTE FUNCTION test_fail_xp()");
            try {post("sync/push",token,batch(mark),503);}
            finally {statement.execute("DROP TRIGGER test_fail_xp ON xp_events; DROP FUNCTION test_fail_xp()");}
        }
        var manifest=post("sync/snapshots",token,"{}",201);
        assertThat(manifest.path("highWaterRevision").asString()).isEqualTo("1");
        assertThat(manifest.path("entityCount").asInt()).isEqualTo(2);
        var retry=post("sync/push",token,batch(mark),200);
        assertThat(retry.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("2");
        assertThat(retry.at("/results/0/replayed").asBoolean()).isFalse();
        var replay=post("sync/push",token,batch(mark),200);
        assertThat(replay.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("2");
        assertThat(replay.at("/results/0/replayed").asBoolean()).isTrue();
    }

    @Test void foreignAccountReferencesAreRejectedByApiAndCompositeForeignKeys() throws Exception {
        var a=account("ownerA");var b=account("ownerB");String habit=dev.ritmo.shared.Json.id();
        post("sync/push",b.path("accessToken").asString(),batch(operation(dev.ritmo.shared.Json.id(),1,createCommand(habit))),200);
        var command=dev.ritmo.shared.Json.read("""
            {"type":"habit.mark","habitId":"%s","dayKey":"2026-09-25","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}
            """.formatted(habit));
        var result=post("sync/push",a.path("accessToken").asString(),batch(operation(dev.ritmo.shared.Json.id(),1,command)),200);
        assertThat(result.at("/results/0/receipt/error/code").asString()).isEqualTo("resource_inaccessible");
        try(var domain=connection("ritmo_domain","test-domain");var statement=domain.createStatement()) {
            domain.setAutoCommit(false);
            try(var setting=domain.prepareStatement("select set_config('app.user_id',?,true)")) {setting.setString(1,a.path("accountId").asString());setting.execute();}
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.execute("insert into habit_day_states(user_id,id,habit_id,day_key,done,revision) values('"+a.path("accountId").asString()+"'::uuid,'"+dev.ritmo.shared.Json.id()+"'::uuid,'"+habit+"'::uuid,'2026-09-25',false,1)"))
                .isInstanceOf(java.sql.SQLException.class).satisfies(e->assertThat(((java.sql.SQLException)e).getSQLState()).isEqualTo("23503"));
            domain.rollback();
        }
    }
    @Test void retriesCannotReplaceAnAcceptedIntentAndRejectedParentsDoNotDeferForever() throws Exception {
        var session=account("retries");String token=session.path("accessToken").asString(),habit=dev.ritmo.shared.Json.id();
        String id=dev.ritmo.shared.Json.id();
        var create=operation(id,1,createCommand(habit));post("sync/push",token,batch(create),200);
        var changed=create.deepCopy();
        ((tools.jackson.databind.node.ObjectNode)changed.path("command")).put("title","Outro");
        var conflict=post("sync/push",token,batch(changed),200);
        assertThat(conflict.at("/results/0/receipt/error/code").asString()).isEqualTo("id_content_conflict");
        var repeat=post("sync/push",token,batch(create),200);
        assertThat(repeat.at("/results/0/replayed").asBoolean()).isTrue();
        assertThat(repeat.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("1");
        String duplicate=dev.ritmo.shared.Json.id();
        var rejected=post("sync/push",token,batch(operation(duplicate,2,createCommand(dev.ritmo.shared.Json.id()))),200);
        assertThat(rejected.at("/results/0/receipt/error/code").asString()).isEqualTo("title_unavailable");
        var dependent=(tools.jackson.databind.node.ObjectNode)operation(dev.ritmo.shared.Json.id(),3,createCommand(dev.ritmo.shared.Json.id()));
        dependent.set("dependsOn",dev.ritmo.shared.Json.array().add(duplicate));
        var response=post("sync/push",token,batch(dependent),200);
        assertThat(response.at("/results/0/receipt/error/code").asString()).isEqualTo("dependency_rejected");
    }
    @Test void aRevocationCapabilityOnlyRevokesItsOwnSessionAndIsRepeatable() throws Exception {
        var a=account("revoke-a");var b=account("revoke-b");
        String capability=a.path("revokeToken").asString();
        post("sync/snapshots",capability,"{}",401);
        String request="{\"revokeToken\":\""+capability+"\"}";
        post("auth/revoke",null,request,204);
        post("auth/revoke",null,request,204);
        post("auth/revoke",null,"{\"revokeToken\":\"unknown-capability-000000000000000000000000\"}",204);
        // Existing stateless access remains bounded by its original expiry.
        post("sync/snapshots",b.path("accessToken").asString(),"{}",201);
    }
    @Test void refreshRotatesAndTheOriginalCapabilityRevokesTheRotatedFamily() throws Exception {
        var session=account("refresh");
        String original=session.path("refreshToken").asString();
        var next=refresh(original,200);
        assertThat(next.path("refreshToken").asString()).isNotEqualTo(original);
        assertThat(next.path("sessionId")).isEqualTo(session.path("sessionId"));
        assertThat(next.has("revokeToken")).isFalse();
        post("sync/snapshots",next.path("accessToken").asString(),"{}",201);
        post("auth/revoke",null,"{\"revokeToken\":\""+session.path("revokeToken").asString()+"\"}",204);
        refresh(next.path("refreshToken").asString(),401);
        // Inside the grace window, but a revoked session never renews.
        refresh(original,401);
        refresh(session.path("revokeToken").asString(),401);
    }
    @Test void aLostRotationIsReissuedWithinTheGraceWindowAndTheUnreceivedPairStopsWorking() throws Exception {
        var session=account("refresh-grace");
        String original=session.path("refreshToken").asString();
        var lost=refresh(original,200);
        var again=refresh(original,200);
        assertThat(again.path("sessionId")).isEqualTo(session.path("sessionId"));
        assertThat(again.path("refreshToken").asString()).isNotIn(original,lost.path("refreshToken").asString());
        post("sync/snapshots",again.path("accessToken").asString(),"{}",201);
        assertThat(refresh(lost.path("refreshToken").asString(),401).at("/error/code").asString()).isEqualTo("session_invalid");
        // The lost pair is dropped alone: the session keeps renewing from the reissued token.
        var continued=refresh(again.path("refreshToken").asString(),200);
        assertThat(continued.path("sessionId")).isEqualTo(session.path("sessionId"));
        assertThat(sessionRevoked(session)).isFalse();
    }
    @Test void reusingARefreshTokenAfterTheGraceWindowRevokesTheWholeSession() throws Exception {
        var session=account("refresh-late");
        String original=session.path("refreshToken").asString();
        var next=refresh(original,200);
        ageRotation(session,original,61);
        assertThat(refresh(original,401).at("/error/code").asString()).isEqualTo("session_invalid");
        assertThat(sessionRevoked(session)).isTrue();
        refresh(next.path("refreshToken").asString(),401);
    }
    @Test void reusingARefreshTokenWhoseSuccessorWasUsedRevokesTheWholeSession() throws Exception {
        var session=account("refresh-reuse");
        String original=session.path("refreshToken").asString();
        var next=refresh(original,200);
        var newest=refresh(next.path("refreshToken").asString(),200);
        assertThat(refresh(original,401).at("/error/code").asString()).isEqualTo("session_invalid");
        assertThat(sessionRevoked(session)).isTrue();
        refresh(newest.path("refreshToken").asString(),401);
    }
    @Test void concurrentRefreshRequestsLeaveExactlyOneUsableReplacement() throws Exception {
        var session=account("parallel-refresh");
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/auth/refresh"))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .POST(HttpRequest.BodyPublishers.ofString("{\"refreshToken\":\""+session.path("refreshToken").asString()+"\"}")).build();
        try(var client=HttpClient.newHttpClient()) {
            var first=client.sendAsync(request,HttpResponse.BodyHandlers.ofString());
            var second=client.sendAsync(request,HttpResponse.BodyHandlers.ofString());
            // Serialized on the session: the later one is a grace reissue that drops the earlier pair.
            var responses=java.util.List.of(first.join(),second.join());
            assertThat(responses.stream().map(HttpResponse::statusCode).toList()).containsExactly(200,200);
            int usable=0;
            for(var response:responses) {
                var issued=dev.ritmo.shared.Json.read(response.body()).path("refreshToken").asString();
                var renewed=HttpClient.newHttpClient().send(HttpRequest.newBuilder(request.uri()).header("Content-Type","application/json")
                    .header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"refreshToken\":\""+issued+"\"}")).build(),HttpResponse.BodyHandlers.ofString());
                if(renewed.statusCode()==200) usable++; else assertThat(renewed.statusCode()).isEqualTo(401);
            }
            assertThat(usable).isEqualTo(1);
            assertThat(sessionRevoked(session)).isFalse();
        }
    }
    @Test void loginWithAnUnknownEmailIsRefusedLikeAWrongPassword() throws Exception {
        var unknown=post("auth/login",null,dev.ritmo.shared.Json.object().put("email","absent-"+dev.ritmo.shared.Json.id()+"@example.test")
            .put("password","fixture-password").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),401);
        String email="wrong-"+dev.ritmo.shared.Json.id()+"@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        var wrong=post("auth/login",null,dev.ritmo.shared.Json.object().put("email",email).put("password","another-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002").toString(),401);
        ((tools.jackson.databind.node.ObjectNode)unknown.path("error")).remove("requestId");
        ((tools.jackson.databind.node.ObjectNode)wrong.path("error")).remove("requestId");
        assertThat(unknown).isEqualTo(wrong);
    }
    @Test void aPasswordHashWithOlderArgon2ParametersIsUpgradedOnLogin() throws Exception {
        String email="argon-"+dev.ritmo.shared.Json.id()+"@example.test";
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        var session=post("auth/register",null,login.deepCopy().put("displayName","Pessoa").toString(),201);
        assertThat(passwordHash(session)).startsWith("$argon2id$v=19$m=19456,t=2,p=1$");
        String legacy=org.springframework.security.crypto.argon2.Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode("fixture-password");
        assertThat(legacy).startsWith("$argon2id$v=19$m=16384,t=2,p=1$");
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var update=owner.prepareStatement("update users set password_hash=? where id=?::uuid")) {
            update.setString(1,legacy);update.setString(2,session.path("accountId").asString());update.executeUpdate();
        }
        post("auth/login",null,login.toString(),200);
        String upgraded=passwordHash(session);
        assertThat(upgraded).startsWith("$argon2id$v=19$m=19456,t=2,p=1$").isNotEqualTo(legacy);
        post("auth/login",null,login.toString(),200);
        assertThat(passwordHash(session)).isEqualTo(upgraded);
    }
    private tools.jackson.databind.JsonNode refresh(String token,int expected) throws Exception {
        return post("auth/refresh",null,dev.ritmo.shared.Json.object().put("refreshToken",token).toString(),expected);
    }
    private void ageRotation(tools.jackson.databind.JsonNode session,String token,int seconds) throws Exception {
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var update=owner.prepareStatement("update identity_refresh_tokens set used_at=used_at-make_interval(secs=>?) where user_id=?::uuid and token_hash=decode(?,'hex')")) {
            update.setInt(1,seconds);update.setString(2,session.path("accountId").asString());update.setString(3,dev.ritmo.shared.Json.digest(token));
            assertThat(update.executeUpdate()).isEqualTo(1);
        }
    }
    private boolean sessionRevoked(tools.jackson.databind.JsonNode session) throws Exception {
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var query=owner.prepareStatement("""
                select s.revoked_at is not null and bool_and(t.revoked_at is not null) from identity_sessions s
                join identity_refresh_tokens t on t.user_id=s.user_id and t.session_id=s.id
                where s.user_id=?::uuid and s.id=?::uuid group by s.revoked_at
                """)) {
            query.setString(1,session.path("accountId").asString());query.setString(2,session.path("sessionId").asString());
            try(var rows=query.executeQuery()) {assertThat(rows.next()).isTrue();return rows.getBoolean(1);}
        }
    }
    private String passwordHash(tools.jackson.databind.JsonNode session) throws Exception {
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var query=owner.prepareStatement("select password_hash from users where id=?::uuid")) {
            query.setString(1,session.path("accountId").asString());
            try(var rows=query.executeQuery()) {assertThat(rows.next()).isTrue();return rows.getString(1);}
        }
    }
    @Test void issuedAccessTokensCarryTheAccountPlanAndTimezoneForFifteenMinutes() throws Exception {
        var session=account("claims");
        var token=session.path("accessToken").asString();
        var claims=dev.ritmo.shared.Json.read(new String(java.util.Base64.getUrlDecoder().decode(token.split("\\.")[1]),java.nio.charset.StandardCharsets.UTF_8));
        assertThat(claims.path("sub")).isEqualTo(session.path("accountId"));
        assertThat(claims.path("plan").asString()).isEqualTo("free");
        assertThat(claims.path("tz").asString()).isEqualTo("UTC");
        assertThat(claims.path("exp").asLong()-claims.path("iat").asLong()).isEqualTo(900);
    }
    @Test void recoveryRequestSendsAnHttpsLinkOnlyByEmailAndDoesNotChangeThePassword() throws Exception {
        String email="recovery-"+dev.ritmo.shared.Json.id()+"@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        var result=post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        assertThat(result.size()).isZero();
        String link=resetLink(email);
        var uri=URI.create(link);
        assertThat(uri.getScheme()).isEqualTo("https");
        assertThat(uri.getHost()).isEqualTo("api.example.test");
        assertThat(uri.getPath()).isEqualTo("/password-reset");
        assertThat(uri.getQuery()).isNull();
        assertThat(uri.getFragment()).matches("token=[A-Za-z0-9_-]{43}");
        post("auth/login",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002").toString(),200);
    }
    private String resetLink(String email) throws Exception {return resetLink(email,0);}
    private String resetLink(String email,int index) throws Exception {
        org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(10)).until(()->MAIL.getReceivedMessagesForDomain(email).length>index);
        var message=MAIL.getReceivedMessagesForDomain(email)[index];
        assertThat(message.getFrom()[0].toString()).isEqualTo("no-reply@example.test");
        assertThat(message.getAllRecipients()).hasSize(1);
        assertThat(message.getAllRecipients()[0].toString()).isEqualTo(email);
        try(var body=message.getInputStream()) {
            String text=new String(body.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
            var match=java.util.regex.Pattern.compile("https://[^\\s]+/password-reset#token=[A-Za-z0-9_-]+").matcher(text);
            assertThat(match.find()).as("reset link received through SMTP").isTrue();return match.group();
        }
    }
    // Auditoria de 18/12/2026: the e-mail clash keeps its own answer; a malformed login is refused before any hashing.
    @Test void aTakenEmailAnswersEmailUnavailableAndAMalformedLoginIsInvalid() throws Exception {
        String email="taken-"+dev.ritmo.shared.Json.id()+"@example.test";
        var registration=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password").put("displayName","Pessoa")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        post("auth/register",null,registration.toString(),201);
        assertThat(post("auth/register",null,registration.put("email",email.toUpperCase(java.util.Locale.ROOT)).toString(),409)
            .at("/error/code").asString()).isEqualTo("email_unavailable");
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password");
        assertThat(post("auth/login",null,login.deepCopy().put("deviceId","not-a-device").toString(),400).at("/error/code").asString()).isEqualTo("invalid_request");
        assertThat(post("auth/login",null,login.deepCopy().put("password","x".repeat(300)).put("deviceId","01996300-0000-7000-8000-000000000002").toString(),400)
            .at("/error/code").asString()).isEqualTo("invalid_request");
        post("auth/login",null,login.put("deviceId","01996300-0000-7000-8000-000000000002").toString(),200);
    }
    @Test void aResetLinkChangesThePasswordOnceAndRevokesOnlyThatAccountsSessions() throws Exception {
        String email="confirm-"+dev.ritmo.shared.Json.id()+"@example.test";
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        var registration=login.deepCopy().put("displayName","Pessoa");
        var first=post("auth/register",null,registration.toString(),201);
        var second=post("auth/login",null,login.toString(),200);
        var other=account("unaffected");
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        String token=URI.create(resetLink(email)).getFragment().substring(6);
        String confirm=dev.ritmo.shared.Json.object().put("resetToken",token).put("newPassword"," changed-fixture-password ").toString();
        post("auth/password-reset/confirm",null,confirm,204);
        post("auth/password-reset/confirm",null,confirm,401);
        post("auth/login",null,login.toString(),401);
        post("auth/login",null,login.put("password","changed-fixture-password").toString(),401);
        post("auth/login",null,login.put("password"," changed-fixture-password ").toString(),200);
        for(var session:java.util.List.of(first,second)) post("auth/refresh",null,
            dev.ritmo.shared.Json.object().put("refreshToken",session.path("refreshToken").asString()).toString(),401);
        post("auth/refresh",null,dev.ritmo.shared.Json.object().put("refreshToken",other.path("refreshToken").asString()).toString(),200);
        // Reset follows the same bounded stateless-access window as logout.
        post("sync/snapshots",first.path("accessToken").asString(),"{}",201);
    }
    @Test void aResetIsValidBeforeOneHourAndInvalidAtTheExactExpiration() throws Exception {
        for(long age:java.util.List.of(3599L,3600L)) {
            String email="expires-"+dev.ritmo.shared.Json.id()+"@example.test";
            var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
                .put("deviceId","01996300-0000-7000-8000-000000000002");
            post("auth/register",null,login.deepCopy().put("displayName","Pessoa").toString(),201);
            post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
            String token=URI.create(resetLink(email)).getFragment().substring(6);
            RESET_CLOCK.advance(age);
            var result=post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",token)
                .put("newPassword","changed-fixture-password").toString(),age==3599?204:401);
            if(age==3600) {
                assertThat(result.at("/error/code").asString()).isEqualTo("reset_invalid");
                post("auth/login",null,login.toString(),200);
            }
        }
    }
    @Test void resetRequestsAreUniformAndNormalizeTheEmailWithoutProviderAliases() throws Exception {
        String email="case."+dev.ritmo.shared.Json.id()+"+tag@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        String unknown="absent-"+dev.ritmo.shared.Json.id()+"@example.test";
        var absent=post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",unknown).toString(),202);
        var present=post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email","  "+email.toUpperCase(java.util.Locale.ROOT)+"  ").toString(),202);
        assertThat(absent).isEqualTo(present);
        resetLink(email); // The single worker processed the absent request before this message.
        assertThat(MAIL.getReceivedMessagesForDomain(unknown)).isEmpty();
        post("auth/password-reset/request",null,"{\"email\":\"bad-address\"}",400);
    }

    @Test void successfulResetInvalidatesOtherLinksButNewRequestsDoNot() throws Exception {
        String email="links-"+dev.ritmo.shared.Json.id()+"@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        String request=dev.ritmo.shared.Json.object().put("email",email).toString();
        post("auth/password-reset/request",null,request,202);
        String first=URI.create(resetLink(email,0)).getFragment().substring(6);
        post("auth/password-reset/request",null,request,202);
        String second=URI.create(resetLink(email,1)).getFragment().substring(6);
        assertThat(first).isNotEqualTo(second);
        post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",first)
            .put("newPassword","changed-fixture-password").toString(),204);
        var denied=post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",second)
            .put("newPassword","another-fixture-password").toString(),401);
        assertThat(denied.at("/error/code").asString()).isEqualTo("reset_invalid");
        // A fresh request after the successful reset remains usable.
        post("auth/password-reset/request",null,request,202);
        String fresh=URI.create(resetLink(email,2)).getFragment().substring(6);
        post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",fresh)
            .put("newPassword","another-fixture-password").toString(),204);
    }

    @Test void concurrentConfirmationsConsumeTheResetExactlyOnce() throws Exception {
        String email="parallel-reset-"+dev.ritmo.shared.Json.id()+"@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        String token=URI.create(resetLink(email)).getFragment().substring(6);
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/auth/password-reset/confirm"))
            .header("Content-Type","application/json").header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0")
            .POST(HttpRequest.BodyPublishers.ofString(dev.ritmo.shared.Json.object().put("resetToken",token)
                .put("newPassword","changed-fixture-password").toString())).build();
        try(var client=HttpClient.newHttpClient()) {
            var first=client.sendAsync(request,HttpResponse.BodyHandlers.ofString());
            var second=client.sendAsync(request,HttpResponse.BodyHandlers.ofString());
            assertThat(java.util.List.of(first.join().statusCode(),second.join().statusCode())).containsExactlyInAnyOrder(204,401);
        }
    }

    @Test void failedRevocationRollsBackPasswordAndTokenConsumptionSoTheResetCanBeRetried() throws Exception {
        String email="reset-rollback-"+dev.ritmo.shared.Json.id()+"@example.test";
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        var session=post("auth/register",null,login.deepCopy().put("displayName","Pessoa").toString(),201);
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        String token=URI.create(resetLink(email)).getFragment().substring(6);
        String confirm=dev.ritmo.shared.Json.object().put("resetToken",token).put("newPassword","changed-fixture-password").toString();
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.createStatement()) {
            statement.execute("CREATE FUNCTION test_fail_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.user_id='"+session.path("accountId").asString()+"'::uuid AND NEW.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'test storage failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_fail_reset BEFORE UPDATE ON identity_refresh_tokens FOR EACH ROW EXECUTE FUNCTION test_fail_reset()");
            try {
                var failed=post("auth/password-reset/confirm",null,confirm,503);
                assertThat(failed.at("/error/code").asString()).isEqualTo("temporarily_unavailable");
            } finally {statement.execute("DROP TRIGGER test_fail_reset ON identity_refresh_tokens; DROP FUNCTION test_fail_reset()");}
        }
        post("auth/login",null,login.toString(),200);
        var continued=post("auth/refresh",null,dev.ritmo.shared.Json.object().put("refreshToken",session.path("refreshToken").asString()).toString(),200);
        post("auth/password-reset/confirm",null,confirm,204);
        post("auth/login",null,login.toString(),401);
        post("auth/login",null,login.put("password","changed-fixture-password").toString(),200);
        post("auth/refresh",null,dev.ritmo.shared.Json.object().put("refreshToken",continued.path("refreshToken").asString()).toString(),401);
    }

    @Test void smtpFailureKeepsThePublicResponseUniformAndLeavesPasswordAndSessionUsable() throws Exception {
        String email="mail-failure-"+dev.ritmo.shared.Json.id()+"@example.test";
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        var session=post("auth/register",null,login.deepCopy().put("displayName","Pessoa").toString(),201);
        int originalPort=smtp.getPort();
        // External SMTP boundary: a local server refuses delivery before accepting any message.
        try(var refused=new java.net.ServerSocket(0,1,java.net.InetAddress.getByName("127.0.0.1"))) {
            refused.setSoTimeout(10000);smtp.setPort(refused.getLocalPort());
            var connection=java.util.concurrent.CompletableFuture.runAsync(()->{
                try(var socket=refused.accept()) {
                    socket.getOutputStream().write("421 local test service unavailable\r\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
                    socket.getOutputStream().flush();
                } catch(java.io.IOException e) {throw new java.io.UncheckedIOException(e);}
            });
            try {
                var known=post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
                var unknown=post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email","absent-"+dev.ritmo.shared.Json.id()+"@example.test").toString(),202);
                assertThat(known).isEqualTo(unknown);
                connection.get(10,java.util.concurrent.TimeUnit.SECONDS);
            } finally {smtp.setPort(originalPort);}
        }
        post("auth/login",null,login.toString(),200);
        post("auth/refresh",null,dev.ritmo.shared.Json.object().put("refreshToken",session.path("refreshToken").asString()).toString(),200);
        assertThat(MAIL.getReceivedMessagesForDomain(email)).isEmpty();
        // A new request after delivery recovers can issue a usable link.
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",URI.create(resetLink(email)).getFragment().substring(6))
            .put("newPassword","changed-fixture-password").toString(),204);
    }

    @Test void mobileRecoveryKeepsPendingWorkThroughReauthenticationAndSync() throws Exception {
        String email="mobile-reset-"+dev.ritmo.shared.Json.id()+"@example.test";
        post("auth/register",null,dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("displayName","Pessoa").put("deviceId","01996300-0000-7000-8000-000000000002").toString(),201);
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        var log=java.nio.file.Path.of("build/mobile-recovery.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/recovery.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        builder.environment().put("RITMO_RESET_EMAIL",email);
        builder.environment().put("RITMO_RESET_LINK",resetLink(email));
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void invalidPasswordsDoNotConsumeTheLinkAndUnicodeLimitsCountCodePoints() throws Exception {
        String email="password-bounds-"+dev.ritmo.shared.Json.id()+"@example.test";
        var login=dev.ritmo.shared.Json.object().put("email",email).put("password","fixture-password")
            .put("deviceId","01996300-0000-7000-8000-000000000002");
        post("auth/register",null,login.deepCopy().put("displayName","Pessoa").toString(),201);
        post("auth/password-reset/request",null,dev.ritmo.shared.Json.object().put("email",email).toString(),202);
        String token=URI.create(resetLink(email)).getFragment().substring(6);
        for(String invalid:java.util.List.of("1234567","😀".repeat(129)))
            post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",token).put("newPassword",invalid).toString(),400);
        for(String escaped:java.util.List.of("\\ud800","\\udfff")) {
            String invalid="{\"resetToken\":\""+token+"\",\"newPassword\":\"1234567"+escaped+"\"}";
            post("auth/password-reset/confirm",null,invalid,400);
        }
        var missing=post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken","unknown-fixture-token-0000000000000000000000")
            .put("newPassword","changed-fixture-password").toString(),401);
        assertThat(missing.at("/error/code").asString()).isEqualTo("reset_invalid");
        String password="😀".repeat(8);
        post("auth/password-reset/confirm",null,dev.ritmo.shared.Json.object().put("resetToken",token).put("newPassword",password).toString(),204);
        post("auth/login",null,login.put("password",password).toString(),200);
    }
    @Test void automaticSyncConvergesAfterLostAckAndFlushesOfflineRevocation() throws Exception {
        var log=java.nio.file.Path.of("build/mobile-scheduler.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/scheduler.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }
    @Test void cyclicDependenciesAreRejectedWithRecoverableReferencesInsteadOfDeferredForever() throws Exception {
        var session=account("cycles");String token=session.path("accessToken").asString();
        String a=dev.ritmo.shared.Json.id(),b=dev.ritmo.shared.Json.id(),c=dev.ritmo.shared.Json.id();
        var first=operation(a,1,createCommand(dev.ritmo.shared.Json.id()));
        var second=operation(b,2,createCommand(dev.ritmo.shared.Json.id()));
        var child=operation(c,3,createCommand(dev.ritmo.shared.Json.id()));
        ((tools.jackson.databind.node.ObjectNode)first).set("dependsOn",dev.ritmo.shared.Json.array().add(b));
        ((tools.jackson.databind.node.ObjectNode)second).set("dependsOn",dev.ritmo.shared.Json.array().add(a));
        ((tools.jackson.databind.node.ObjectNode)child).set("dependsOn",dev.ritmo.shared.Json.array().add(a));
        var body=dev.ritmo.shared.Json.object();body.set("operations",dev.ritmo.shared.Json.array().add(child).add(first).add(second));
        var response=post("sync/push",token,body.toString(),200);
        assertThat(response.at("/results/0/receipt/error/code").asString()).isEqualTo("dependency_rejected");
        assertThat(response.at("/results/0/receipt/error/dependencyIds/0").asString()).isEqualTo(a);
        assertThat(response.at("/results/1/receipt/error/code").asString()).isEqualTo("dependency_cycle");
        assertThat(response.at("/results/2/receipt/error/code").asString()).isEqualTo("dependency_cycle");
        var replay=post("sync/push",token,body.toString(),200);
        for(int i=0;i<3;i++) {
            assertThat(replay.at("/results/"+i+"/replayed").asBoolean()).isTrue();
            assertThat(replay.at("/results/"+i+"/receipt")).isEqualTo(response.at("/results/"+i+"/receipt"));
        }
    }

    @Test void mobileRecoversRejectedChainsThroughTheRealHttpApi() throws Exception {
        var log=java.nio.file.Path.of("build/mobile-rejections.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/rejections.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }


    @Test void historicalReceiptProofIsEnrichedWithoutRewritingHistoryOrLeakingAccounts() throws Exception {
        var session=account("legacyProof");String user=session.path("accountId").asString(),token=session.path("accessToken").asString();
        var before=post("sync/snapshots",token,"{}",201);
        var page=getSync("snapshots/"+before.path("snapshotId").asString()+"?cursor="+before.path("firstPageCursor").asString(),token,200);
        var operation=operation(dev.ritmo.shared.Json.id(),1,createCommand(dev.ritmo.shared.Json.id()));
        var accepted=post("sync/push",token,batch(operation),200).at("/results/0/receipt");
        String hash=dev.ritmo.shared.Json.canonicalHash(operation);
        assertThat(accepted.path("operationHash").asString()).isEqualTo(hash);
        // External storage fixture: represent JSON written by the previous API version.
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword())) {
            try(var update=owner.prepareStatement("update sync_operation_receipts set result=result-'operationHash' where user_id=?::uuid")) {
                update.setString(1,user);update.executeUpdate();
            }
            try(var update=owner.prepareStatement("update sync_changes set envelope=jsonb_set(envelope,'{operationResults}',jsonb_build_array((envelope->'operationResults'->0)-'operationHash')) where user_id=?::uuid")) {
                update.setString(1,user);update.executeUpdate();
            }
        }
        var replay=post("sync/push",token,batch(operation),200).at("/results/0/receipt");
        assertThat(replay).isEqualTo(accepted);
        var pulled=getSync("pull?cursor="+page.path("pullCursor").asString(),token,200);
        assertThat(pulled.at("/changes/0/operationResults/0")).isEqualTo(accepted);
        var snapshot=post("sync/snapshots",token,"{}",201);
        var queryBody=dev.ritmo.shared.Json.object().put("snapshotId",snapshot.path("snapshotId").asString());
        queryBody.set("operationIds",dev.ritmo.shared.Json.array().add(operation.path("operationId").asString()));String query=queryBody.toString();
        assertThat(post("sync/receipts",token,query,200).at("/results/0")).isEqualTo(accepted);
        var foreign=account("legacyProofB");String other=foreign.path("accessToken").asString();
        var otherSnapshot=post("sync/snapshots",other,"{}",201);
        String otherQuery=query.replace(snapshot.path("snapshotId").asString(),otherSnapshot.path("snapshotId").asString());
        var inaccessible=post("sync/receipts",other,otherQuery,200).at("/results/0");
        assertThat(inaccessible.path("status").asString()).isEqualTo("notProcessedAtH");
        assertThat(inaccessible.has("operationHash")).isFalse();
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.prepareStatement(
            "select jsonb_exists(result,'operationHash'), (select jsonb_exists(envelope->'operationResults'->0,'operationHash') from sync_changes where user_id=?::uuid limit 1) from sync_operation_receipts where user_id=?::uuid")) {
            statement.setString(1,user);statement.setString(2,user);
            try(var result=statement.executeQuery()) {assertThat(result.next()).isTrue();assertThat(result.getBoolean(1)).isFalse();assertThat(result.getBoolean(2)).isFalse();}
        }
    }

    @Test void mobilePreservesConflictingIdentityThroughTheRealHttpApi() throws Exception {
        var log=java.nio.file.Path.of("build/mobile-identity-receipts.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/identity-receipts.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void overlappingCyclesClassifyEveryMemberOfTheCycle() throws Exception {
        String token=account("overlapping").path("accessToken").asString();
        String a=dev.ritmo.shared.Json.id(),b=dev.ritmo.shared.Json.id(),c=dev.ritmo.shared.Json.id();
        var first=(tools.jackson.databind.node.ObjectNode)operation(a,1,createCommand(dev.ritmo.shared.Json.id()));
        var second=(tools.jackson.databind.node.ObjectNode)operation(b,2,createCommand(dev.ritmo.shared.Json.id()));
        var third=(tools.jackson.databind.node.ObjectNode)operation(c,3,createCommand(dev.ritmo.shared.Json.id()));
        first.set("dependsOn",dev.ritmo.shared.Json.array().add(b).add(c));second.set("dependsOn",dev.ritmo.shared.Json.array().add(a));
        third.set("dependsOn",dev.ritmo.shared.Json.array().add(b));
        var body=dev.ritmo.shared.Json.object();body.set("operations",dev.ritmo.shared.Json.array().add(first).add(second).add(third));
        var response=post("sync/push",token,body.toString(),200);
        for(int i=0;i<3;i++) assertThat(response.at("/results/"+i+"/receipt/error/code").asString()).isEqualTo("dependency_cycle");
    }

    @Test void dependenciesAreOrderedWithinTheBatchAndChangedReplaysDoNotRedefineTheGraph() throws Exception {
        String token=account("ordering").path("accessToken").asString(),habit=dev.ritmo.shared.Json.id(),a=dev.ritmo.shared.Json.id(),b=dev.ritmo.shared.Json.id();
        var create=(tools.jackson.databind.node.ObjectNode)operation(a,1,createCommand(habit));
        var mark=(tools.jackson.databind.node.ObjectNode)operation(b,2,dev.ritmo.shared.Json.read("""
            {"type":"habit.mark","habitId":"%s","dayKey":"2026-09-25","timeContext":{"timezone":"America/Sao_Paulo","dayStartHour":4},"observedUndoIds":[]}
            """.formatted(habit)));
        mark.set("dependsOn",dev.ritmo.shared.Json.array().add(a));
        var body=dev.ritmo.shared.Json.object();body.set("operations",dev.ritmo.shared.Json.array().add(mark).add(create));
        var response=post("sync/push",token,body.toString(),200);
        assertThat(response.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("2");
        assertThat(response.at("/results/1/receipt/acceptedRevision").asString()).isEqualTo("1");
        String c=dev.ritmo.shared.Json.id();
        var edit=(tools.jackson.databind.node.ObjectNode)operation(c,3,dev.ritmo.shared.Json.read("""
            {"type":"habit.patchMetadata","habitId":"%s","patch":{"title":"Caminhar cedo"}}
            """.formatted(habit)));
        edit.set("dependsOn",dev.ritmo.shared.Json.array().add(a));create.set("dependsOn",dev.ritmo.shared.Json.array().add(c));
        body.set("operations",dev.ritmo.shared.Json.array().add(edit).add(create));response=post("sync/push",token,body.toString(),200);
        assertThat(response.at("/results/0/status").asString()).isEqualTo("deferred");
        assertThat(response.at("/results/0/missingDependencyIds/0").asString()).isEqualTo(a);
        assertThat(response.at("/results/1/receipt/error/identityConflict/kind").asString()).isEqualTo("operation");
        var replay=post("sync/push",token,batch(operation(a,1,createCommand(habit))),200);
        assertThat(replay.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("1");
        assertThat(replay.at("/results/0/replayed").asBoolean()).isTrue();
    }

    @Test void paginatedSnapshotsRecoverThroughTheRealHttpApi() throws Exception {
        var log=java.nio.file.Path.of("build/snapshot-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/snapshots.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test void expiredSnapshotsRefuseBothPagesAndReceiptClassification() throws Exception {
        RESET_CLOCK.now=RESET_CLOCK.instant().minusSeconds(3600); // Deliberately separate API time from the database clock.
        var account=account("snapshot-expiry");
        String user=account.path("accountId").asString(),token=account.path("accessToken").asString();
        var snapshot=post("sync/snapshots",token,"{}",201);
        String snapshotId=snapshot.path("snapshotId").asString();
        // Expire only this fixture against the injected API clock, not the database's wall time.
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());
            var expire=owner.prepareStatement("update sync_snapshots set expires_at=?::timestamptz where user_id=?::uuid and id=?::uuid")) {
            expire.setString(1,RESET_CLOCK.instant().minusSeconds(1).toString());expire.setString(2,user);expire.setString(3,snapshotId);
            assertThat(expire.executeUpdate()).isEqualTo(1);
        }
        String cursor=java.net.URLEncoder.encode(snapshot.path("firstPageCursor").asString(),java.nio.charset.StandardCharsets.UTF_8);
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/snapshots/"+snapshotId+"?cursor="+cursor))
            .header("Authorization","Bearer "+token).header("X-Ritmo-Protocol","m1.1").header("X-App-Version","0.1.0").GET().build();
        var page=HttpClient.newHttpClient().send(request,HttpResponse.BodyHandlers.ofString());
        assertThat(page.statusCode()).isEqualTo(410);
        assertThat(dev.ritmo.shared.Json.read(page.body()).at("/error/code").asString()).isEqualTo("snapshot_expired");
        var query=dev.ritmo.shared.Json.object().put("snapshotId",snapshotId);
        query.set("operationIds",dev.ritmo.shared.Json.array().add(dev.ritmo.shared.Json.id()));
        assertThat(post("sync/receipts",token,query.toString(),410).at("/error/code").asString()).isEqualTo("snapshot_expired");
        assertThat(post("sync/snapshots",token,"{}",201).path("snapshotId").asString()).isNotEqualTo(snapshotId);
    }

    private int compatibilityStatus(String version,String protocol) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/v1/sync/pull"))
            .header("X-App-Version",version).header("X-Ritmo-Protocol",protocol).GET().build();
        return HttpClient.newHttpClient().send(request,HttpResponse.BodyHandlers.ofString()).statusCode();
    }
    @Test void minimumVersionIsReadFromConfigurationAndComparedNumericallyBeforeAuthentication() throws Exception {
        var account=account("compatibility");String token=account.path("accessToken").asString();
        var intent=operation(dev.ritmo.shared.Json.id(),1,createCommand(dev.ritmo.shared.Json.id()));
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.createStatement()) {
            try {
                statement.execute("update app_compatibility set min_supported_version='0.10.0' where singleton");
                for(String version:java.util.List.of("0.9.99","0.10.0-rc.1","0.10.0-rc.1+build","00.10.0","0.10.0-01","0.10.0+","0.10.0.1","0.10.0+"+"a".repeat(58)))
                    assertThat(compatibilityStatus(version,"m1.1")).as(version).isEqualTo(426);
                for(String version:java.util.List.of("0.10.0","0.10.0+build.123","0.11.0-rc.1+build","1.0.0","0.10.0+"+"a".repeat(57)))
                    assertThat(compatibilityStatus(version,"m1.1")).as(version).isEqualTo(401);
                assertThat(compatibilityStatus("1.0.0","future")).isEqualTo(426);
                post("sync/push",token,batch(intent),426);
            } finally {statement.execute("update app_compatibility set min_supported_version='0.1.0' where singleton");}
        }
        var accepted=post("sync/push",token,batch(intent),200);
        assertThat(accepted.at("/results/0/receipt/acceptedRevision").asString()).isEqualTo("1");
        assertThat(accepted.at("/results/0/replayed").asBoolean()).isFalse();
    }

    @Test void runtimeRolesCannotChangeCompatibilityAndMissingConfigurationIsUnavailable() throws Exception {
        try(var domain=connection("ritmo_domain","test-domain");var statement=domain.createStatement()) {
            try(var row=statement.executeQuery("select min_supported_version from app_compatibility where singleton")) {
                assertThat(row.next()).isTrue();assertThat(row.getString(1)).isEqualTo("0.1.0");
            }
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.execute("update app_compatibility set min_supported_version='0.0.0' where singleton"))
                .isInstanceOf(java.sql.SQLException.class).satisfies(e->assertThat(((java.sql.SQLException)e).getSQLState()).isEqualTo("42501"));
        }
        try(var identity=connection("ritmo_identity","test-identity");var statement=identity.createStatement()) {
            org.assertj.core.api.Assertions.assertThatThrownBy(()->statement.execute("update app_compatibility set min_supported_version='0.0.0' where singleton"))
                .isInstanceOf(java.sql.SQLException.class).satisfies(e->assertThat(((java.sql.SQLException)e).getSQLState()).isEqualTo("42501"));
        }
        try(var owner=connection(POSTGRES.getUsername(),POSTGRES.getPassword());var statement=owner.createStatement()) {
            try {
                statement.execute("delete from app_compatibility where singleton");
                assertThat(compatibilityStatus("0.1.0","m1.1")).isEqualTo(503);
            } finally {statement.execute("insert into app_compatibility(singleton,min_supported_version) values(true,'0.1.0') on conflict(singleton) do update set min_supported_version=excluded.min_supported_version");}
            try {
                statement.execute("revoke select on app_compatibility from ritmo_domain");
                assertThat(compatibilityStatus("0.1.0","m1.1")).isEqualTo(503);
            } finally {statement.execute("grant select on app_compatibility to ritmo_domain");}
        }
    }

    @Test void obsoleteMobileBuildPreservesWorkAndRecoversThroughTheRealHttpApi() throws Exception {
        var log=java.nio.file.Path.of("build/compatibility-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/compatibility.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(120,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_READER_MATRIX",matches="1")
    void androidReaderNavigatesLargeTextFormsSheetsAndErrors() throws Exception {
        assertThat(System.getenv("RITMO_ANDROID_JOURNEY_SERIAL")).matches("emulator-[0-9]+");
        if("1".equals(System.getenv("RITMO_READER_RECOVERY"))) {runAndroidPasswordRecovery(true);return;}
        String bootstrap=System.getenv("RITMO_READER_BOOTSTRAP");
        if(bootstrap!=null) java.nio.file.Files.writeString(java.nio.file.Path.of(bootstrap,"api-ready"),"ready");
        var log=java.nio.file.Path.of("build/android-reader-integration.log");
        String readerFile="1".equals(System.getenv("RITMO_READER_PERFORMANCE"))?"test/integration/android-performance.test.ts":"1".equals(System.getenv("RITMO_READER_PARTIAL_COPY"))?"test/integration/android-reader-partial-copy.test.ts":"1".equals(System.getenv("RITMO_READER_RETRY_EXHAUSTED"))?"test/integration/android-reader-retry-exhausted.test.ts":"1".equals(System.getenv("RITMO_READER_READONLY"))?"test/integration/android-reader-readonly.test.ts":"1".equals(System.getenv("RITMO_READER_SYNC_STATES"))?"test/integration/android-reader-sync-states.test.ts":"test/integration/android-reader-matrix.test.ts";
        var builder=new ProcessBuilder("node","--import","tsx","--test",readerFile)
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        builder.environment().put("RITMO_TEST_SERVER_TIME",RESET_CLOCK.instant().toString());
        var process=builder.start();
        boolean ended=process.waitFor(1830,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) {process.descendants().forEach(ProcessHandle::destroyForcibly);process.destroyForcibly();}
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_SERIAL",matches="emulator-[0-9]+")
    void androidRuntimeSynchronizesThroughNativeStorageAndHttp() throws Exception {
        var log=java.nio.file.Path.of("build/android-http-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-http.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(240,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>12000) output=output.substring(output.length()-12000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }


    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_SERIAL",matches="emulator-[0-9]+")
    void androidRuntimePreservesExceptionsAndAccountIsolationThroughNativeAdapters() throws Exception {
        var log=java.nio.file.Path.of("build/android-exceptions-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-exceptions.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(420,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }
    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductJourneyWorksOfflineAndSynchronizesAfterRestart() throws Exception {
        var log=java.nio.file.Path.of("build/android-journey-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-journey.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(930,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductTasksJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-tasks.test.ts",1830);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductNotificationsJourneyDeliversLocalReminders() throws Exception {
        runTimedAndroidJourney("test/integration/android-notifications.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductIntervalHabitsJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-intervals.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductWeekdayHabitsJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-weekdays.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductWeekdayHabitRemindersRingOnlyOnChosenDays() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-weekday-reminders.test.ts",930);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductWeeklyHabitsJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-weekly.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductHabitHistoryJourneyRecordsRetroactivelyAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-history.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductHabitArchiveJourneyReactivatesWithANewSeries() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-archive.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductQuantitativeHabitsJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-quantitative.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductNegativeHabitsJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-negative.test.ts",1230);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductHabitTypeCorrectionJourneyWorksOfflineAndConverges() throws Exception {
        runTimedAndroidJourney("test/integration/android-habit-type-correction.test.ts",1830);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidTimezoneBannerJourneyAsksKeepsAndUpdatesTheProfileZone() throws Exception {
        runTimedAndroidJourney("test/integration/android-timezone-banner.test.ts",1230);
    }

    private void runTimedAndroidJourney(String testFile,long timeoutSeconds) throws Exception {
        // The emulator clock may run ahead of this host (e.g. API in WSL, emulator on Windows): follow the device so its
        // createdAt/completedAt are not "future" here (Q96). One second absorbs drift during the run; never behind.
        RESET_CLOCK.liveOffsetMillis=Math.max(0,emulatorClockAheadMillis())+1000;RESET_CLOCK.live=true;
        var log=java.nio.file.Path.of("build/android-journey-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test",testFile)
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(timeoutSeconds,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    static long emulatorClockAheadMillis() throws Exception {
        String adb=System.getenv().getOrDefault("RITMO_ADB","adb");
        long before=System.currentTimeMillis();
        // Only stdout: the WSL interop relay may print diagnostics to stderr when adb.exe runs from Linux.
        var date=new ProcessBuilder(adb,"-s",System.getenv("RITMO_ANDROID_JOURNEY_SERIAL"),"shell","date","+%s%3N").redirectError(ProcessBuilder.Redirect.DISCARD).start();
        String device=new String(date.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.US_ASCII).trim();
        assertThat(date.waitFor(30,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        return Long.parseLong(device)-(before+System.currentTimeMillis())/2;
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductAppearancePersistsAcrossSessions() throws Exception {
        var log=java.nio.file.Path.of("build/android-journey-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-appearance.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(930,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductSessionRecoveryPreservesAccountIsolation() throws Exception {
        var log=java.nio.file.Path.of("build/android-journey-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-session.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(930,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductSynchronizationShowsRecoverableAndUncertainIntent() throws Exception {
        var log=java.nio.file.Path.of("build/android-journey-integration.log");
        var builder=new ProcessBuilder("node","--import","tsx","--test","test/integration/android-sync.test.ts")
            .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
        builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
        var process=builder.start();
        boolean ended=process.waitFor(930,java.util.concurrent.TimeUnit.SECONDS);
        if(!ended) process.destroyForcibly();
        String output=java.nio.file.Files.readString(log);
        if(output.length()>16000) output=output.substring(output.length()-16000);
        assertThat(ended).as(output).isTrue();
        assertThat(process.exitValue()).as(output).isZero();
        System.out.println(output);
    }


    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="RITMO_ANDROID_JOURNEY_SERIAL",matches="emulator-[0-9]+")
    void androidProductPasswordRecoveryPreservesPendingWork() throws Exception {runAndroidPasswordRecovery(false);}

    private void runAndroidPasswordRecovery(boolean reader) throws Exception {
        // SMTP mailbox and clock control are loopback-only test ports, absent from the API artifact.
        var bridge=com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1",0),0);
        bridge.createContext("/",exchange->{
            byte[] response;int status=200;
            try {
                var query=new java.util.HashMap<String,String>();
                String raw=exchange.getRequestURI().getRawQuery();
                if(raw!=null) for(String pair:raw.split("&")) {
                    String[] parts=pair.split("=",2);
                    query.put(java.net.URLDecoder.decode(parts[0],java.nio.charset.StandardCharsets.UTF_8),parts.length==2?java.net.URLDecoder.decode(parts[1],java.nio.charset.StandardCharsets.UTF_8):"");
                }
                String action=exchange.getRequestURI().getPath();
                String email=query.getOrDefault("email","");
                var data=dev.ritmo.shared.Json.object();
                if(action.equals("/advance")&&exchange.getRequestMethod().equals("POST")) {
                    long seconds=Long.parseLong(query.getOrDefault("seconds","0"));
                    if(seconds<1||seconds>3600)throw new IllegalArgumentException();RESET_CLOCK.advance(seconds);data.put("advanced",true);
                } else if((action.equals("/link")||action.equals("/count"))&&email.endsWith("@example.test")) {
                    if(action.equals("/count"))data.put("count",MAIL.getReceivedMessagesForDomain(email).length);
                    else {int index=Integer.parseInt(query.getOrDefault("index","0"));if(index<0||index>2)throw new IllegalArgumentException();data.put("link",resetLink(email,index));}
                } else throw new IllegalArgumentException();
                response=data.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
            } catch(Exception ignored) {status=500;response="{}".getBytes(java.nio.charset.StandardCharsets.UTF_8);}
            exchange.getResponseHeaders().set("Content-Type","application/json");exchange.getResponseHeaders().set("Cache-Control","no-store");
            exchange.sendResponseHeaders(status,response.length);try(var output=exchange.getResponseBody()){output.write(response);}finally{exchange.close();}
        });
        bridge.start();
        try {
            if(reader&&System.getenv("RITMO_READER_BOOTSTRAP")!=null) java.nio.file.Files.writeString(java.nio.file.Path.of(System.getenv("RITMO_READER_BOOTSTRAP"),"api-ready"),"ready");
            var log=java.nio.file.Path.of(reader?"build/android-reader-integration.log":"build/android-journey-integration.log");
            var builder=new ProcessBuilder("node","--import","tsx","--test",reader?"test/integration/android-reader-recovery.test.ts":"test/integration/android-password-recovery.test.ts")
                .directory(java.nio.file.Path.of("../app").toFile()).redirectErrorStream(true).redirectOutput(log.toFile());
            builder.environment().put("RITMO_TEST_API","http://127.0.0.1:"+port);
            builder.environment().put("RITMO_RESET_MAILBOX","http://127.0.0.1:"+bridge.getAddress().getPort());
            var process=builder.start();boolean ended=process.waitFor(reader?1230:930,java.util.concurrent.TimeUnit.SECONDS);if(!ended){process.descendants().forEach(ProcessHandle::destroyForcibly);process.destroyForcibly();}
            String output=java.nio.file.Files.readString(log);if(output.length()>16000)output=output.substring(output.length()-16000);
            assertThat(ended).as(output).isTrue();assertThat(process.exitValue()).as(output).isZero();System.out.println(output);
        } finally {bridge.stop(0);}
    }
}
