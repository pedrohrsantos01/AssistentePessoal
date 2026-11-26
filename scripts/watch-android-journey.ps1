param([ValidateSet('journey','session','sync','recovery','appearance','accessibility','reader-matrix','performance','tasks','notifications')][string]$Suite='journey',[Parameter(Mandatory=$true)][string]$Log,[Parameter(Mandatory=$true)][string]$CompletionPath)
$Host.UI.RawUI.WindowTitle='Ritmo — jornada visível no Android'
$taskDeadline=(Get-Date).AddMinutes($(if($Suite -in @('reader-matrix','performance','tasks','notifications')){30}else{15}))
$taskPosition=0
if($Suite -eq 'notifications') {
 Write-Host 'RITMO | NOTIFICACOES NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Primeiro lembrete → permissão → tarefa e hábito → toque na bandeja → convergência'
} elseif($Suite -eq 'tasks') {
 Write-Host 'RITMO | TAREFAS NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Briefing offline em 2 toques → grupos → busca → arrastar → etiquetas → edição → desfazer → série → lote → convergência'
} elseif($Suite -eq 'performance') {
 Write-Host 'RITMO | MEDIDAS NATIVAS: ABERTURA, CARDS E FEEDBACK' -ForegroundColor Cyan
 Write-Host 'Preparação real → dez processos frios offline → vinte marcações/desmarcações → convergência'
} elseif($Suite -eq 'reader-matrix') {
 Write-Host 'RITMO | TALKBACK 200%: FORMULARIOS, TECLADO, SHEETS E ERROS' -ForegroundColor Cyan
 Write-Host 'Cadastro e onboarding reais → hábitos → foco de sheets → sincronização → falhas preservadas'
} elseif($Suite -eq 'accessibility') {
 Write-Host 'RITMO | REVISAO FINAL E TALKBACK NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Seis paletas 100%/200% → foco com TalkBack → marcar/desfazer hábito → selecionar aparência'
} elseif($Suite -eq 'appearance') {
 Write-Host 'RITMO | APARENCIA E PREFERENCIAS NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Seis paletas → texto 200% → modo do sistema → logout/troca de conta → falhas preservadas'
} elseif($Suite -eq 'sync') {
 Write-Host 'RITMO | RESULTADOS DE SINCRONIZACAO NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Recusa → correção → identidade incerta → independentes → 429/503 → snapshot → atualização'
} elseif($Suite -eq 'session') {
 Write-Host 'RITMO | SESSAO E RECUPERACAO NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Cofre → saída offline → B isolada → reentrada A → abertura bloqueada → autenticação'
} else {
 Write-Host 'RITMO | JORNADA E GESTAO NO ANDROID' -ForegroundColor Cyan
 Write-Host 'Cadastro → onboarding → Briefing → offline → reabertura → sincronização → editar/ordenar → excluir'
}
while ((Get-Date) -lt $taskDeadline -and -not (Test-Path -LiteralPath $CompletionPath)) {
 if (Test-Path -LiteralPath $Log) {
  $taskLines=@(Get-Content -LiteralPath $Log -ErrorAction SilentlyContinue)
  while($taskPosition -lt $taskLines.Count) {
   $taskLine=$taskLines[$taskPosition];$taskPosition++
   if($taskLine -match 'phase|passed|fail|tests |BUILD |FAILED|PASSED|Preparando') {Write-Host $taskLine -ForegroundColor Cyan}
  }
 }
 Start-Sleep -Milliseconds 400
}
Write-Host 'Acompanhamento encerrado.'
