package dev.ritmo.aiorchestrator;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Where a person's own key is used: always the preset's address (issue assistente/05). There is no setting for it, neither for
 * the person nor for the operator, so the server never calls an address someone typed. Tests replace the bean by a local fixture.
 */
interface ProviderAddress {
    String of(ProviderPreset preset);

    @Configuration(proxyBeanMethods=false)
    class Presets {
        @Bean ProviderAddress providerAddress() {return ProviderPreset::baseUrl;}
    }
}
