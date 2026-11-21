# 02 — Executar a spike no aparelho Android físico e escolher a rota

Status: ready-for-human
Blocked by: .scratch/fatia-08-notificacoes/issues/01-spike-acao-rapida-android.md

## Problema e resultado

Q109 exige o aparelho físico em build release. Pedro instala o build da issue 01, executa o roteiro e registra os resultados; o agente consolida no relatório e marca a rota da issue 06.

## Escopo

- Pedro instala o APK release da variante da spike no aparelho físico (conta sintética, G3/G95).
- Executa cada cenário do protocolo Q246 e registra contagens e atrasos (Q247) no roteiro da issue 01.
- O agente lê os resultados (via `adb`, se o aparelho estiver conectado, ou pelo registro de Pedro), completa o relatório e atualiza a issue 06 com a rota.

## Aceite

- Relatório da spike com a seção "aparelho físico" preenchida: modelo, versão do Android, cenários, contagens, atrasos.
- Rota decidida pelo limiar de Q246 (40/40, sem duplicata): **segundo plano** (aprovada) ou **fallback** de Q109 (reprovada). Nenhuma promessa de "sem abrir o app" na UI sem aprovação.
- spec/02 REQ-HAB-008b e PRD Q6 anotados com o resultado e a data.

## Arquivos prováveis

`docs/analises/*-spike-acao-rapida-android.md`, `specs/02-habitos.md`, `PRD.md`, `.scratch/fatia-08-notificacoes/issues/06-acao-rapida-pela-notificacao.md`.

## Comments

Execução humana: só Pedro tem o aparelho físico.

21/11/2026: protocolo fixado por Q246/Q247 (rodada 16 de `lacunas.md`). Continua `ready-for-human`.
