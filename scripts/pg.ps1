<#
.SYNOPSIS
Local PostgreSQL control and backup/restore verification for SeatVerse (no Docker).

.DESCRIPTION
Manages the local PostgreSQL 16 instance on 127.0.0.1:5433 and supports
custom-format pg_dump backups, pg_restore restores, and end-to-end backup
verification into a temporary database.

Environment overrides (matching scripts/pg.sh):
  SEATVERSE_PG_BIN         PostgreSQL bin directory (default: C:\Development\tools-pg\x\pgserver\pginstall\bin)
  SEATVERSE_PGDATA         Data directory (default: <repo>\backend\.pgdata)
  SEATVERSE_PGLOG          Log file path (default: <repo>\backend\postgres.log)
  SEATVERSE_PGBACKUP_DIR   Backup directory (default: <repo>\backend\.pgdata\backups)
  SEATVERSE_PGHOST         Host address (default: 127.0.0.1)
  SEATVERSE_PGPORT         TCP port (default: 5433)
  SEATVERSE_PGUSER         Database role (default: seatverse)
  SEATVERSE_PGDB           Application database name (default: seatverse)
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("init", "start", "stop", "status", "backup", "restore", "verify", "help")]
    [string]$Command = "status",

    [Parameter(Position = 1)]
    [string]$File = "",

    [string]$TargetDb = ""
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$PgBin = if ($env:SEATVERSE_PG_BIN) { $env:SEATVERSE_PG_BIN } else { "C:\Development\tools-pg\x\pgserver\pginstall\bin" }
$DataDir = if ($env:SEATVERSE_PGDATA) { $env:SEATVERSE_PGDATA } else { Join-Path $Root "backend\.pgdata" }
$LogFile = if ($env:SEATVERSE_PGLOG) { $env:SEATVERSE_PGLOG } else { Join-Path $Root "backend\postgres.log" }
$BackupDir = if ($env:SEATVERSE_PGBACKUP_DIR) { $env:SEATVERSE_PGBACKUP_DIR } else { Join-Path $DataDir "backups" }
$HostAddr = if ($env:SEATVERSE_PGHOST) { $env:SEATVERSE_PGHOST } else { "127.0.0.1" }
$Port = if ($env:SEATVERSE_PGPORT) { $env:SEATVERSE_PGPORT } else { "5433" }
$DbUser = if ($env:SEATVERSE_PGUSER) { $env:SEATVERSE_PGUSER } else { "seatverse" }
$DbName = if ($env:SEATVERSE_PGDB) { $env:SEATVERSE_PGDB } else { "seatverse" }

function Get-PgExe([string]$Name) {
    $exe = Join-Path $PgBin "$Name.exe"
    if (Test-Path $exe) { return $exe }
    $unixStyle = Join-Path $PgBin $Name
    if (Test-Path $unixStyle) { return $unixStyle }
    throw "PostgreSQL binary '$Name' not found in '$PgBin'. Set SEATVERSE_PG_BIN."
}

function Assert-SafeDbName([string]$Name) {
    if ($Name -notmatch "^[A-Za-z0-9_]+$") {
        throw "Unsafe database identifier '$Name'. Use only letters, digits, and underscores."
    }
}

function Test-PgReady {
    $pgIsReady = Get-PgExe "pg_isready"
    & $pgIsReady -h $HostAddr -p $Port -U $DbUser -d postgres *> $null
    return ($LASTEXITCODE -eq 0)
}

function Assert-PgRunning {
    if (-not (Test-PgReady)) {
        throw "PostgreSQL is not accepting connections on ${HostAddr}:${Port}. Run '.\scripts\pg.ps1 start' first."
    }
}

function Test-DbExists([string]$Name) {
    Assert-SafeDbName $Name
    $psql = Get-PgExe "psql"
    $exists = & $psql -h $HostAddr -p $Port -U $DbUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$Name'"
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to query PostgreSQL database list."
    }
    return (($exists | Out-String).Trim() -eq "1")
}

function Ensure-DbExists([string]$Name) {
    if (-not (Test-DbExists $Name)) {
        $createdb = Get-PgExe "createdb"
        & $createdb -h $HostAddr -p $Port -U $DbUser $Name
        if ($LASTEXITCODE -ne 0) {
            throw "createdb failed for '$Name'."
        }
    }
}

function Clear-StalePidFile {
    $pidPath = Join-Path $DataDir "postmaster.pid"
    if (Test-Path $pidPath) {
        $firstLine = Get-Content $pidPath -TotalCount 1 -ErrorAction SilentlyContinue
        if ($firstLine -match "^\d+$") {
            $pidVal = [int]$firstLine
            $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
            if ($null -eq $proc) {
                Remove-Item $pidPath -Force
            }
        }
    }
}

function Invoke-Init {
    $pgVersion = Join-Path $DataDir "PG_VERSION"
    if (Test-Path $pgVersion) {
        Write-Host "PostgreSQL data directory already initialized at $DataDir"
        return
    }
    New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
    $initdb = Get-PgExe "initdb"
    & $initdb -D $DataDir -U $DbUser --auth=trust --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) {
        throw "initdb failed with exit code $LASTEXITCODE."
    }
}

function Invoke-Start {
    if (Test-PgReady) {
        Write-Host "PostgreSQL already running on ${HostAddr}:${Port}"
    } else {
        $pgVersion = Join-Path $DataDir "PG_VERSION"
        if (-not (Test-Path $pgVersion)) {
            Invoke-Init
        }
        Clear-StalePidFile
        $logParent = Split-Path -Parent $LogFile
        if ($logParent) {
            New-Item -ItemType Directory -Force -Path $logParent | Out-Null
        }
        $pgCtl = Get-PgExe "pg_ctl"
        & $pgCtl -D $DataDir -l $LogFile -o "-p $Port -h $HostAddr" -w start
        if ($LASTEXITCODE -ne 0) {
            throw "pg_ctl start failed with exit code $LASTEXITCODE. Check $LogFile."
        }
    }
    Ensure-DbExists $DbName
    $pgIsReady = Get-PgExe "pg_isready"
    & $pgIsReady -h $HostAddr -p $Port -U $DbUser -d postgres
    if ($LASTEXITCODE -ne 0) {
        throw "PostgreSQL failed readiness check after start."
    }
}

function Invoke-Stop {
    $pidPath = Join-Path $DataDir "postmaster.pid"
    if (-not (Test-PgReady) -and -not (Test-Path $pidPath)) {
        Write-Host "PostgreSQL is not running."
        return
    }
    $pgCtl = Get-PgExe "pg_ctl"
    & $pgCtl -D $DataDir -m fast stop
    if ($LASTEXITCODE -ne 0) {
        throw "pg_ctl stop failed with exit code $LASTEXITCODE."
    }
}

function Invoke-Status {
    $pgIsReady = Get-PgExe "pg_isready"
    & $pgIsReady -h $HostAddr -p $Port -U $DbUser -d postgres
    exit $LASTEXITCODE
}

function Invoke-Backup([string]$OutFile) {
    Assert-PgRunning
    Assert-SafeDbName $DbName
    if (-not $OutFile) {
        New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
        $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
        $OutFile = Join-Path $BackupDir "${DbName}_${stamp}.dump"
    } else {
        $parent = Split-Path -Parent $OutFile
        if ($parent) {
            New-Item -ItemType Directory -Force -Path $parent | Out-Null
        }
    }
    $pgDump = Get-PgExe "pg_dump"
    $pgRestore = Get-PgExe "pg_restore"
    & $pgDump -h $HostAddr -p $Port -U $DbUser -Fc -f $OutFile $DbName
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE."
    }
    $toc = & $pgRestore --list $OutFile
    if ($LASTEXITCODE -ne 0) {
        throw "pg_restore --list failed to validate archive '$OutFile'."
    }
    $items = ($toc | Where-Object { $_ -and $_ -notmatch "^;" }).Count
    $sizeBytes = (Get-Item $OutFile).Length
    Write-Host "Backup created: $OutFile ($sizeBytes bytes, $items archive entries)"
    return $OutFile
}

function Invoke-Restore([string]$InFile, [string]$DestDb) {
    Assert-PgRunning
    if (-not $InFile) {
        throw "Usage: .\scripts\pg.ps1 restore <backup_file.dump> [-TargetDb <db_name>]"
    }
    if (-not (Test-Path $InFile)) {
        throw "Backup file not found: $InFile"
    }
    $dest = if ($DestDb) { $DestDb } else { $DbName }
    Assert-SafeDbName $dest
    $pgRestore = Get-PgExe "pg_restore"
    & $pgRestore --list $InFile *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "Backup archive '$InFile' failed TOC validation."
    }
    Ensure-DbExists $dest
    & $pgRestore -h $HostAddr -p $Port -U $DbUser -d $dest --clean --if-exists --no-owner --no-privileges --exit-on-error $InFile
    if ($LASTEXITCODE -ne 0) {
        throw "pg_restore failed into '$dest' with exit code $LASTEXITCODE."
    }
    Write-Host "Restored '$InFile' into database '$dest'."
}

function Invoke-Verify([string]$InFile) {
    Assert-PgRunning
    $createdTempBackup = $false
    $backupPath = $InFile
    if (-not $backupPath) {
        New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
        $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
        $backupPath = Join-Path $BackupDir "${DbName}_verify_${stamp}.dump"
        $backupPath = Invoke-Backup $backupPath
        $createdTempBackup = $true
    } elseif (-not (Test-Path $backupPath)) {
        throw "Backup file not found: $backupPath"
    }

    $verifyDb = "${DbName}_verify_$(Get-Date -Format 'yyyyMMddHHmmss')"
    Assert-SafeDbName $verifyDb
    $createdb = Get-PgExe "createdb"
    $dropdb = Get-PgExe "dropdb"
    $pgRestore = Get-PgExe "pg_restore"
    $psql = Get-PgExe "psql"

    try {
        & $createdb -h $HostAddr -p $Port -U $DbUser $verifyDb
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to create temporary verification database '$verifyDb'."
        }
        & $pgRestore -h $HostAddr -p $Port -U $DbUser -d $verifyDb --no-owner --no-privileges --exit-on-error $backupPath
        if ($LASTEXITCODE -ne 0) {
            throw "pg_restore verification failed into '$verifyDb' with exit code $LASTEXITCODE."
        }
        $tableCount = & $psql -h $HostAddr -p $Port -U $DbUser -d $verifyDb -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
        if ($LASTEXITCODE -ne 0) {
            throw "Verification query failed on '$verifyDb'."
        }
        Write-Host "Backup verified via pg_restore into '$verifyDb': $(($tableCount | Out-String).Trim()) public tables restored cleanly."
    } finally {
        & $dropdb -h $HostAddr -p $Port -U $DbUser --if-exists $verifyDb *> $null
        if ($createdTempBackup -and (Test-Path $backupPath)) {
            Remove-Item $backupPath -Force -ErrorAction SilentlyContinue
        }
    }
}

switch ($Command) {
    "init" { Invoke-Init }
    "start" { Invoke-Start }
    "stop" { Invoke-Stop }
    "status" { Invoke-Status }
    "backup" { $null = Invoke-Backup $File }
    "restore" { Invoke-Restore $File $TargetDb }
    "verify" { Invoke-Verify $File }
    "help" {
        Write-Host "Usage: .\scripts\pg.ps1 {init|start|stop|status|backup [file]|restore <file> [-TargetDb <db>]|verify [file]}"
    }
}
