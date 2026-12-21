package dev.ritmo.identity;

/**
 * REQ-CTA-011 (Q169): an account deletion was committed. Published after the commit of Identity's transaction, so a
 * listener's failure (an external provider, for instance) never undoes or delays the deletion itself. Modules holding
 * credentials of the account at third parties (the Agenda's Google grant, the assistant's own key; PostHog when its slice lands)
 * revoke them here; the domain rows wait for the daily purge.
 */
public record AccountDeleted(String accountId) {}
