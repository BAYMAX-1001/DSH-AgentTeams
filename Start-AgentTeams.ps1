# Stop the previous DSH Web server normally before restarting.
# Installation and profile edits do not belong in this launcher.
param([string]$DshPath = 'dsh', [Parameter(ValueFromRemainingArguments=$true)][string[]]$WebArgs)
$ErrorActionPreference = 'Stop'
$command = Get-Command -Name $DshPath -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1
& $command.Source web @WebArgs
exit $LASTEXITCODE
