package dev.ritmo.shared;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.assertj.core.api.Assertions.*;

/** Q210: CF-Connecting-IP counts only behind a trusted peer whose single XFF is a Cloudflare edge. */
class ClientOriginsTests {
    private static final String PROXY="10.0.0.2";
    private static final String RANGES="198.51.100.0/24, 2001:db8:cf00::/40";
    private static ClientOrigins origins(String peers,String ranges) {return new ClientOrigins(peers,ranges,"none","","");}
    private static String identity(ClientOrigins origins,String peer,List<String> xff,List<String> cf) {
        var request=new MockHttpServletRequest();request.setRemoteAddr(peer);
        for(var value:xff) request.addHeader("X-Forwarded-For",value);
        for(var value:cf) request.addHeader("CF-Connecting-IP",value);
        return origins.identity(request);
    }
    private final ClientOrigins cloudflare=origins(PROXY,RANGES);

    @Test void trustedChainUsesConnectingIp() {
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7"),List.of("203.0.113.5"))).isEqualTo("203.0.113.5");
        assertThat(identity(cloudflare,PROXY,List.of("2001:db8:cf12::1"),List.of("2001:DB8:0:0:0:0:0:A"))).isEqualTo("2001:db8:0:0:0:0:0:a");
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7"),List.of("::ffff:203.0.113.5"))).isEqualTo("203.0.113.5");
    }
    @Test void spoofedConnectingIpFromNonCloudflareForwarderIsIgnored() {
        assertThat(identity(cloudflare,PROXY,List.of("192.0.2.40"),List.of("203.0.113.5"))).isEqualTo("192.0.2.40");
        assertThat(identity(cloudflare,PROXY,List.of("2001:db8::40"),List.of("203.0.113.5"))).isEqualTo("2001:db8:0:0:0:0:0:40");
    }
    @Test void untrustedPeerKeepsSocketIdentity() {
        assertThat(identity(cloudflare,"10.0.0.9",List.of("198.51.100.7"),List.of("203.0.113.5"))).isEqualTo("10.0.0.9");
        assertThat(identity(cloudflare,"198.51.100.7",List.of(),List.of("203.0.113.5"))).isEqualTo("198.51.100.7");
    }
    @Test void ambiguousForwarderKeepsPeerAndNeverReadsConnectingIp() {
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7","198.51.100.8"),List.of("203.0.113.5"))).isEqualTo(PROXY);
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7, 198.51.100.8"),List.of("203.0.113.5"))).isEqualTo(PROXY);
        assertThat(identity(cloudflare,PROXY,List.of(),List.of("203.0.113.5"))).isEqualTo(PROXY);
    }
    @Test void missingRepeatedOrInvalidConnectingIpFallsBackToForwarder() {
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7"),List.of())).isEqualTo("198.51.100.7");
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7"),List.of("203.0.113.5","203.0.113.6"))).isEqualTo("198.51.100.7");
        for(var invalid:List.of("203.0.113.5, 203.0.113.6","example.test","203.0.113.5:80","999.1.2.3","[2001:db8::1]",
                "fe80::1%eth0","01.2.3.4","","a".repeat(46)))
            assertThat(identity(cloudflare,PROXY,List.of("198.51.100.7"),List.of(invalid))).as(invalid).isEqualTo("198.51.100.7");
    }
    @Test void rangeBoundariesAreExact() {
        assertThat(identity(cloudflare,PROXY,List.of("198.51.100.255"),List.of("203.0.113.5"))).isEqualTo("203.0.113.5");
        assertThat(identity(cloudflare,PROXY,List.of("198.51.101.0"),List.of("203.0.113.5"))).isEqualTo("198.51.101.0");
        assertThat(identity(cloudflare,PROXY,List.of("2001:db8:ceff:ffff::1"),List.of("203.0.113.5"))).isEqualTo("2001:db8:ceff:ffff:0:0:0:1");
        assertThat(identity(cloudflare,PROXY,List.of("::ffff:198.51.100.7"),List.of("203.0.113.5"))).isEqualTo("203.0.113.5");
    }
    @Test void emptyRangesDisableCloudflare() {
        var off=origins(PROXY,"");
        assertThat(identity(off,PROXY,List.of("198.51.100.7"),List.of("203.0.113.5"))).isEqualTo("198.51.100.7");
        var blank=origins(PROXY,"  ");
        assertThat(identity(blank,PROXY,List.of("198.51.100.7"),List.of("203.0.113.5"))).isEqualTo("198.51.100.7");
    }
    @Test void malformedRangesRefuseStartup() {
        for(var invalid:List.of("198.51.100.0","198.51.100.0/33","198.51.100.0/-1","198.51.100.0/024","198.51.100.1/24",
                "2001:db8::/129","2001:db8::1/32","cloudflare.example/24","198.51.100.0/24,","198.51.100.0/24,,2001:db8::/32",
                "::ffff:198.51.100.0/120","fe80::%eth0/64","198.51.100.0/24 2001:db8::/32","/24"))
            assertThatThrownBy(()->origins(PROXY,invalid)).as(invalid)
                .isInstanceOf(IllegalArgumentException.class).hasMessage("invalid_cloudflare_range");
    }
}
