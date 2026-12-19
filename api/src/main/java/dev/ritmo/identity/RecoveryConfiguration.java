package dev.ritmo.identity;
import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
@Configuration
@EnableConfigurationProperties(RefreshProperties.class)
class RecoveryConfiguration {
    @Bean Clock recoveryClock() {return Clock.systemUTC();}
}
