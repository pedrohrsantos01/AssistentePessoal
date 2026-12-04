package dev.ritmo.shared;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Resolves only the quota identity; never changes request scheme, host or socket peer. */
@Component
public final class ClientOrigins {
    private final Set<String> trusted;
    private final List<Range> cloudflare;
    ClientOrigins(@Value("${ritmo.proxy.trusted-peers}") String peers,
                  @Value("${ritmo.proxy.cloudflare-ranges:}") String ranges,
                  @Value("${server.forward-headers-strategy:none}") String strategy,
                  @Value("${server.tomcat.remoteip.remote-ip-header:}") String nativeIp,
                  @Value("${server.tomcat.remoteip.protocol-header:}") String nativeProtocol) {
        // Explicit Tomcat headers can install RemoteIpValve even when the generic strategy is NONE.
        if(!strategy.equalsIgnoreCase("none")||!nativeIp.isBlank()||!nativeProtocol.isBlank())
            throw new IllegalArgumentException("generic_forwarding_forbidden");
        var parsed=new HashSet<String>();
        if(!peers.isBlank()) for(var peer:peers.split(",",-1)) {
            var ip=literal(peer.strip());
            if(ip==null) throw new IllegalArgumentException("invalid_trusted_proxy_peer");
            parsed.add(ip);
        }
        trusted=Set.copyOf(parsed);
        // Q210: empty disables Cloudflare; any malformed CIDR refuses startup instead of trusting less or more.
        var edges=new ArrayList<Range>();
        if(!ranges.isBlank()) for(var range:ranges.split(",",-1)) edges.add(Range.parse(range.strip()));
        cloudflare=List.copyOf(edges);
    }
    public String identity(HttpServletRequest request) {
        String raw=request.getRemoteAddr();String peer=literal(raw);
        if(peer==null) return raw;
        if(!trusted.contains(peer)) return peer;
        var headers=request.getHeaders("X-Forwarded-For");
        if(!headers.hasMoreElements()) return peer;
        String value=headers.nextElement();
        if(headers.hasMoreElements()) return peer;
        var client=literal(value.strip());
        if(client==null) return peer;
        if(!edge(client)) return client;
        // Only a Cloudflare edge forwarded by the trusted proxy may name the client; otherwise the edge stays.
        var connecting=request.getHeaders("CF-Connecting-IP");
        if(!connecting.hasMoreElements()) return client;
        var original=literal(connecting.nextElement().strip());
        return original==null||connecting.hasMoreElements()?client:original;
    }
    private boolean edge(String ip) {
        byte[] address=bytes(ip);
        for(var range:cloudflare) if(range.contains(address)) return true;
        return false;
    }
    private static byte[] bytes(String normalized) {
        try {return InetAddress.getByName(normalized).getAddress();}
        catch(UnknownHostException e) {throw new IllegalStateException("normalized_literal",e);}
    }
    private record Range(byte[] network,int prefix) {
        static Range parse(String value) {
            int slash=value.indexOf('/');
            if(slash<=0||!value.substring(slash+1).matches("0|[1-9][0-9]{0,2}"))
                throw new IllegalArgumentException("invalid_cloudflare_range");
            String text=value.substring(0,slash);var ip=literal(text);
            // IPv4-mapped IPv6 would silently change family and prefix meaning.
            if(ip==null||(text.indexOf(':')>=0)!=(ip.indexOf(':')>=0)) throw new IllegalArgumentException("invalid_cloudflare_range");
            byte[] network=bytes(ip);int prefix=Integer.parseInt(value.substring(slash+1));
            if(prefix>network.length*8) throw new IllegalArgumentException("invalid_cloudflare_range");
            var range=new Range(network,prefix);
            // Host bits must be zero, as in the published Cloudflare lists.
            if(!java.util.Arrays.equals(range.masked(network),network))
                throw new IllegalArgumentException("invalid_cloudflare_range");
            return range;
        }
        boolean contains(byte[] address) {
            return address.length==network.length&&java.util.Arrays.equals(masked(address),network);
        }
        private byte[] masked(byte[] address) {
            var result=new byte[address.length];
            for(int i=0;i<address.length;i++) {
                int bits=Math.max(0,Math.min(8,prefix-i*8));
                result[i]=(byte)(address[i]&(0xff<<(8-bits)));
            }
            return result;
        }
    }
    private static String literal(String value) {
        if(value==null||value.isEmpty()||value.length()>45) return null;
        try {
            if(value.indexOf(':')>=0) {
                // The colon and character restriction guarantee literal parsing, without DNS or zones.
                if(!value.matches("[0-9a-fA-F:.]+")) return null;
                return InetAddress.getByName(value).getHostAddress();
            }
            if(!value.matches("(0|[1-9][0-9]{0,2})([.](0|[1-9][0-9]{0,2})){3}")) return null;
            var parts=value.split("[.]");var bytes=new byte[4];
            for(int i=0;i<4;i++) {
                int octet=Integer.parseInt(parts[i]);if(octet>255) return null;bytes[i]=(byte)octet;
            }
            return InetAddress.getByAddress(bytes).getHostAddress();
        } catch(UnknownHostException e) {return null;}
    }
}
