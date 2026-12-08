$ErrorActionPreference = 'Stop'
$fetchScript = Join-Path (Split-Path $PSScriptRoot -Parent) 'fetch-account.ps1'

# Replace network and file writes, exercising the real fetch script entirely offline.
function Invoke-RestMethod {
    param([string]$Uri, $Headers, [int]$TimeoutSec)
    if ($Uri -match '/accounts/by-riot-id/') { return [pscustomobject]@{ puuid = 'test-player'; gameName = 'Test'; tagLine = 'EUW' } }
    if ($Uri -match '/summoners/by-puuid/') { return [pscustomobject]@{ summonerLevel = 100; profileIconId = 1 } }
    if ($Uri -match '/entries/by-puuid/') { return @() }
    if ($Uri -match '/ids\?queue=420&start=(\d+)&count=3$') {
        $offset = [int]$Matches[1]
        $requestedPages.Add($offset)
        return @($history | Select-Object -Skip $offset -First 3)
    }
    if ($Uri -match '/matches/([^/]+)$' -and $fixtures.ContainsKey($Matches[1])) { return $fixtures[$Matches[1]] }
    throw "Unexpected offline request: $Uri"
}
function Set-Content {
    param([Parameter(ValueFromPipeline)]$Value, [string]$LiteralPath, [string]$Encoding)
    process { $testCapture.Writes++ }
}
function New-MatchFixture([bool]$PlayerRemake, [bool]$OtherRemake, [bool]$Win, [bool]$Surrender, [int]$Duration = 1800) {
    return [pscustomobject]@{ info = [pscustomobject]@{
        gameDuration = $Duration
        gameStartTimestamp = 1700000000000
        participants = @(
            [pscustomobject]@{ puuid = 'test-player'; championName = 'Ahri'; win = $Win; gameEndedInEarlySurrender = $PlayerRemake; gameEndedInSurrender = $Surrender; kills = 1; deaths = 2; assists = 3 },
            [pscustomobject]@{ puuid = 'other-player'; gameEndedInEarlySurrender = $OtherRemake }
        )
    } }
}
$fixtures = @{
    'player-remake' = New-MatchFixture $true $false $false $false 120
    'other-remake' = New-MatchFixture $false $true $true $false 180
    'win' = New-MatchFixture $false $false $true $false
    'surrender-loss' = New-MatchFixture $false $false $false $true 900
    'short-valid' = New-MatchFixture $false $false $true $false 200
}
$cases = @(
    @{ Name = 'Skips remakes from either team and backfills; counts surrender losses and short valid games'; History = @('player-remake', 'other-remake', 'win', 'surrender-loss', 'short-valid'); Expected = 'win,surrender-loss,short-valid'; Pages = '0,3' },
    @{ Name = 'Returns fewer than three games when history is exhausted'; History = @('player-remake', 'win'); Expected = 'win'; Pages = '0' },
    @{ Name = 'Returns an empty array when every available game is a remake'; History = @('player-remake', 'other-remake'); Expected = ''; Pages = '0' },
    @{ Name = 'Stops when three valid games are collected'; History = @('win', 'surrender-loss', 'short-valid', 'player-remake'); Expected = 'win,surrender-loss,short-valid'; Pages = '0' },
    @{ Name = 'Handles an account without matches'; History = @(); Expected = ''; Pages = '0' }
)
$previousKey = $env:RIOT_API_KEY
try {
    $env:RIOT_API_KEY = 'offline-test-key'
    foreach ($case in $cases) {
        $history = $case.History
        $requestedPages = [System.Collections.Generic.List[int]]::new()
        $testCapture = @{ Writes = 0 }
        $result = (& $fetchScript | Out-String) | ConvertFrom-Json
        $actualIds = @($result.recentSoloQueueGames | ForEach-Object { $_.matchId }) -join ','
        if ($actualIds -ne $case.Expected) { throw "$($case.Name): unexpected games '$actualIds'" }
        if (($requestedPages -join ',') -ne $case.Pages) { throw "$($case.Name): unexpected pagination" }
        if ($testCapture.Writes -ne 1) { throw "$($case.Name): expected one captured JSON write" }
        if ($result.recentSoloQueueGames -isnot [array]) { throw "$($case.Name): games must remain an array" }
        Write-Output "PASS: $($case.Name)"
    }
} finally {
    $env:RIOT_API_KEY = $previousKey
}
