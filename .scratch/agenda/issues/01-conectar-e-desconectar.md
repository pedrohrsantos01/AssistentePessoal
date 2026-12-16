# 01 · Conectar e desconectar o Google

Status: done
Blocked by: none

Origem: REQ-AGD-001, 001a, 001b, 002, 005a; Q140, Q142, Q181, Q334, Q335.

## Escopo

Migration V26 com `calendar_accounts` (spec/00 §13.4), RLS e teste de vazamento; `calendars` e `calendar_events` entram nas issues 02 e 03, junto do código que as usa. Conexão OAuth server-side contra o Google simulado: `/api/v1/agenda/google/connect` com `state` assinado e vinculado à sessão, callback que troca o código, cifra o refresh token (AES-256-GCM, `RITMO_CALENDAR_TOKEN_KEY`, prefixo de key id) e volta ao app por `ritmo://agenda/connected`. Pull `calendarAccount` sem segredos. Em Ajustes, "Agenda Google" com conectar, estado (e-mail exibido) e "Desconectar", que revoga o token e apaga calendários e eventos no servidor e no aparelho. Uma conta Google por conta do Ritmo.

## Critérios de aceite

- `state` inválido, expirado ou de outra sessão é recusado sem efeito.
- O refresh token nunca sai do servidor nem aparece em log; a cifragem tem teste de rotação de chave.
- Desconectar remove os dados da Agenda dos dois lados, e reconectar recomeça do zero.
- Isolamento entre contas: A não vê a conexão de B (REST, pull e RLS).
- Checks: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado (16/12/2026)

- **API:** módulo Modulith `agenda`, com `Agenda`, `AgendaController`, a porta `GoogleCalendar` e o adaptador `HttpGoogleCalendar` (`java.net.http` e Jackson, sem SDK). `TokenCipher` usa AES-256-GCM, prefixo de key id e o id da conta como dado associado. `OAuthState` assina conta, sessão, nonce e validade de 10 min e deriva o PKCE do nonce. V26 cria `calendar_accounts` com RLS, unicidades parciais da conexão viva e CHECK que apaga segredos na desconexão. O access token ganha a claim `sid`. O feed recebe a mudança por evento síncrono (`AgendaChange`) na mesma transação; o canal `X-Ritmo-Agenda` leva `calendarAccount` no pull e no snapshot. O callback fica fora do filtro de protocolo e da autenticação.
- **Fluxo:** `POST /connect` devolve o endereço do Google. O navegador volta ao callback, que confere o `state` e redireciona para `ritmo://agenda/connected` com código e `state`. O app conclui por `POST /complete` com a própria sessão. Detalhes e motivo em spec/12 REQ-AGD-001a.
- **App:** migration SQLite `0009_calendar_account`, kind no protocolo, cabeçalho de sync, `HttpAgenda`, `connectGoogle` com `expo-web-browser` (`openAuthSessionAsync`), `AccountStore.calendarConnection()`, estado e ações na jornada e a seção "Agenda Google" em Ajustes: conectar, conta conectada, desconectar e avisos de recusa, cancelamento, falha, sem internet e serviço indisponível.
- **Testes:** API `AgendaConnectionTests` (5: fluxo completo e projeção sem segredos, `state` de outra sessão/conta/forjado/sessão revogada, recusa e consentimento sem escopo, desconexão/reconexão/troca de conta Google, vazamento entre contas por pull, snapshot, DELETE e RLS), `TokenCipherTests` (3), `ModularityTests`. App `agenda-connection.test.ts` (5) e `components/agenda-settings.test.tsx` (3).

### Limites

- Não rodou no Android: o retorno do navegador por `openAuthSessionAsync` em Custom Tabs fica para a jornada da issue 06, com o Google simulado.
- Não houve teste com o Google real (issue 07).
- A recifragem preguiçosa com a chave atual está implementada e testada no `TokenCipher`, mas só passa a ocorrer quando o token for usado na sincronização (issue 03). Nesta issue ele só é usado para revogar.
- Se o app morrer enquanto o navegador está aberto, o código que volta pelo link se perde e a pessoa conecta de novo; o link não abre rota nenhuma (`+native-intent` devolve `/`).
- Exclusão de conta ainda não existe na API; a revogação do token nesse caso (Q169) fica com ela.
- `validation-result.json` do contrato não foi regenerado (sem `pip` no ambiente); os exemplos foram verificados com Ajv.

