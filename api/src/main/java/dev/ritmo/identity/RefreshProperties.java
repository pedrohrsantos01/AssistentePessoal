package dev.ritmo.identity;
import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/** G262: how long after a rotation the previous refresh token may be presented again while its successor is unused. */
@Validated
@ConfigurationProperties("ritmo.identity")
record RefreshProperties(@DefaultValue("60") @Min(1) @Max(300) int refreshGraceSeconds) {}
