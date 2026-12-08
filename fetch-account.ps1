param(
    [string]$GameName = 'jonnyplayslive',
    [string]$TagLine = 'euw',
    [string]$Platform = 'euw1',
    [string]$Region = 'europe'
)

$ErrorActionPreference = 'Stop'
$apiKey = $env:RIOT_API_KEY
$envFile = Join-Path $PSScriptRoot '.env'
if (-not $apiKey -and (Test-Path -LiteralPath $envFile)) {
    foreach ($line in Get-Content -LiteralPath $envFile) {
        if ($line -match '^\s*RIOT_API_KEY\s*=\s*(.*?)\s*$') {
            $apiKey = $Matches[1].Trim('"', "'")
        }
    }
}
if (-not $apiKey -or $apiKey -eq 'replace_with_your_riot_development_key') {
    throw 'Set RIOT_API_KEY in your environment or in the local .env file before running this script.'
}
if ($Platform -notmatch '^[a-z0-9]+$' -or $Region -notin @('americas', 'asia', 'europe', 'sea')) {
    throw 'Invalid Riot routing values.'
}

function Get-RiotData([string]$Uri) {
    try {
        Invoke-RestMethod -Uri $Uri -Headers @{ 'X-Riot-Token' = $apiKey } -TimeoutSec 30
    } catch {
        $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'network error' }
        throw "Riot request failed ($status) at $Uri. Check the key, routing, and account ID."
    }
}

$name = [Uri]::EscapeDataString($GameName)
$tag = [Uri]::EscapeDataString($TagLine)
$account = Get-RiotData "https://$Region.api.riotgames.com/riot/account/v1/accounts/by-riot-id/$name/$tag"
$puuid = [Uri]::EscapeDataString($account.puuid)
$summoner = Get-RiotData "https://$Platform.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/$puuid"
$rank = Get-RiotData "https://$Platform.api.riotgames.com/lol/league/v4/entries/by-puuid/$puuid"
$games = @()
$matchOffset = 0
$pageSize = 3
while ($games.Count -lt 3) {
    $matchIds = @(Get-RiotData "https://$Region.api.riotgames.com/lol/match/v5/matches/by-puuid/$puuid/ids?queue=420&start=$matchOffset&count=$pageSize")
    if ($matchIds.Count -eq 0) { break }
    foreach ($matchId in $matchIds) {
        $match = Get-RiotData "https://$Region.api.riotgames.com/lol/match/v5/matches/$matchId"
        # Riot identifies remakes with this participant flag; normal surrenders still count.
        # Check all participants so the result does not depend on which team remade.
        $isRemake = @($match.info.participants | Where-Object { $_.gameEndedInEarlySurrender -eq $true }).Count -gt 0
        if ($isRemake) { continue }
        $player = $match.info.participants | Where-Object { $_.puuid -eq $account.puuid }
        $games += [pscustomobject]@{
            matchId = $matchId
            champion = $player.championName
            win = $player.win
            kills = $player.kills
            deaths = $player.deaths
            assists = $player.assists
            startedAt = $match.info.gameStartTimestamp
        }
        if ($games.Count -eq 3) { break }
    }
    if ($matchIds.Count -lt $pageSize) { break }
    $matchOffset += $matchIds.Count
}
$result = [pscustomobject]@{
    fetchedAt = [DateTimeOffset]::UtcNow.ToString('o')
    account = $account
    platform = $Platform
    level = $summoner.summonerLevel
    profileIconId = $summoner.profileIconId
    ranked = @($rank)
    recentSoloQueueGames = $games
}
$result | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'account-data.json') -Encoding utf8
$result | ConvertTo-Json -Depth 10
