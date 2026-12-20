package dev.ritmo.shared;

import io.github.bucket4j.TimeMeter;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

/** Auditoria de 18/12/2026: IPv6 counts per /64, and a full bucket leaves the table under pressure. */
class RateLimitsUnitTests {
    private final AtomicLong nanos=new AtomicLong(1_000_000_000L);
    private final TimeMeter time=new TimeMeter() {
        @Override public long currentTimeNanos() {return nanos.get();}
        @Override public boolean isWallClockBased() {return false;}
    };
    private RateLimits limits(int maxBuckets) {
        var minute=new RateLimitProperties.Limit(300,60);var reset=new RateLimitProperties.Limit(3,900);
        return new RateLimits(new RateLimitProperties(maxBuckets,minute,minute,minute,minute,reset,minute,minute,minute,minute,reset,reset,minute),time);
    }
    private static int status(Runnable call) {
        try {call.run();return 200;} catch(HttpFailure failure) {return failure.status;}
    }

    @Test void ipv6AddressesOfOnePrefixShareOneIdentity() {
        assertThat(RateLimits.network("2001:db8:1:2:0:0:0:1")).isEqualTo(RateLimits.network("2001:db8:1:2:ffff:ffff:ffff:ffff"));
        assertThat(RateLimits.network("2001:db8:1:2:0:0:0:1")).isNotEqualTo(RateLimits.network("2001:db8:1:3:0:0:0:1"));
        assertThat(RateLimits.network("203.0.113.7")).isEqualTo("203.0.113.7");
    }
    @Test void rotatingAddressesInsideOnePrefixCannotEscapeTheResetBudget() {
        var limits=limits(100);
        for(int i=1;i<=3;i++) {int host=i;assertThat(status(()->limits.checkIp("2001:db8:0:0:0:0:0:"+host,"/api/v1/auth/password-reset/request","POST"))).isEqualTo(200);}
        assertThat(status(()->limits.checkIp("2001:db8:0:0:0:0:0:99","/api/v1/auth/password-reset/request","POST"))).isEqualTo(429);
    }
    @Test void bucketsBackToFullCapacityLeaveTheTableButDebtStays() {
        var limits=limits(2);
        // One GET per address: a single token used, refilled after a fraction of a second.
        limits.checkIp("198.51.100.1","/api/v1/sync/pull","GET");
        limits.checkIp("198.51.100.2","/api/v1/sync/pull","GET");
        assertThat(status(()->limits.checkIp("198.51.100.3","/api/v1/sync/pull","GET"))).isEqualTo(503);
        nanos.addAndGet(1_000_000_000L);
        assertThat(status(()->limits.checkIp("198.51.100.3","/api/v1/sync/pull","GET"))).isEqualTo(200);
        // A bucket still in debt is never evicted to make room.
        for(int i=0;i<299;i++) limits.checkIp("198.51.100.3","/api/v1/sync/pull","GET");
        assertThat(status(()->limits.checkIp("198.51.100.4","/api/v1/sync/pull","GET"))).isEqualTo(200);
        assertThat(status(()->limits.checkIp("198.51.100.5","/api/v1/sync/pull","GET"))).isEqualTo(503);
        assertThat(status(()->limits.checkIp("198.51.100.3","/api/v1/sync/pull","GET"))).isEqualTo(429);
    }
}
