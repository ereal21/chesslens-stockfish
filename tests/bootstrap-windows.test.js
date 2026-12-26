'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'bootstrap-windows.ps1');
const win = process.platform === 'win32';
const quote = s => "'" + s.replaceAll("'", "''") + "'";
function harness(t, command) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chesslens bootstrap '));
  t.after(() => fs.rmSync(d, {force:true, recursive:true}));
  // Exercise inbox Windows PowerShell, not a separately installed pwsh/Node.
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const code = "$ErrorActionPreference='Stop'; $d=" + quote(d) + "; . " + quote(script) + "; " + command;
  const r = spawnSync(exe, ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',code], {
    cwd:d, encoding:'utf8', windowsHide:true, timeout:30000
  });
  assert.ifError(r.error);
  assert.equal(r.status, 0, String(r.stdout) + String(r.stderr));
  return {d, text:r.stdout};
}
test('Windows launcher references its own directory, waits on errors only for interactive use', () => {
  const cmd = fs.readFileSync(path.join(root, 'Start ChessLens.cmd'),'utf8');
  assert.match(cmd, /"%~dp0scripts\\bootstrap-windows\.ps1"/i);
  assert.match(cmd, /exit \/b %CHESSLENS_EXIT%/i);
  const optional = fs.readFileSync(path.join(root, 'Enable Screen Capture.cmd'),'utf8');
  assert.match(optional, /call "%~dp0Start ChessLens\.cmd" -EnableCapture %\*/i);
  assert.match(optional, /exit \/b %CHESSLENS_EXIT%/i);
});
test('runtime integrity checks use the exact streamed bytes', {skip:!win}, t => {
  harness(t, "$f=Join-Path $d 'sample'; [IO.File]::WriteAllText($f,'abc'); if(-not (Test-Hash $f 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')){throw 'Wrong SHA'}; if(Test-Hash $f $ArchiveSha){throw 'Wrong file accepted'}; if(Test-Hash (Join-Path $d 'missing') $ArchiveSha){throw 'Missing file accepted'}");
});
test('bad archive or network interruption keeps the prior directory and removes temporary stages', {skip:!win}, t => {
  const {d} = harness(t, "$dest=Join-Path $d $NodeName; [IO.Directory]::CreateDirectory($dest)|Out-Null; [IO.File]::WriteAllText((Join-Path $dest 'sentinel'),'keep'); function Invoke-WebRequest { param([switch]$UseBasicParsing,$Uri,$OutFile,$TimeoutSec) [IO.File]::WriteAllText($OutFile,'damaged'); if($script:interrupted){throw 'network interrupted'} }; foreach($state in $false,$true){$script:interrupted=$state;$failed=$false; try{Get-PrivateRuntime $d|Out-Null}catch{$failed=$true; if($_.Exception.Message -notmatch 'checksum|interrupted'){throw}}; if(-not $failed){throw 'Accepted invalid download'}; if(@(Get-ChildItem -LiteralPath $d -Directory -Filter 'stage-*').Count){throw 'Stage retained'} }; if([IO.File]::ReadAllText((Join-Path $dest 'sentinel')) -ne 'keep'){throw 'Prior directory changed'}");
  assert.deepEqual(fs.readdirSync(d), ['node-v24.24.0-win-x64']);
});
test('a concurrent bootstrap refuses the second installer before any download', {skip:!win}, t => {
  harness(t, "$project=Join-Path $d 'source';$cache=Join-Path $project '.chesslens-runtime';$scripts=Join-Path $project 'scripts'; [IO.Directory]::CreateDirectory($cache)|Out-Null;[IO.Directory]::CreateDirectory($scripts)|Out-Null;[IO.File]::WriteAllText((Join-Path $project 'package-lock.json'),'{}');$copy=Join-Path $scripts 'bootstrap-windows.ps1';Copy-Item -LiteralPath " + quote(script) + " -Destination $copy; . $copy; $h=[IO.File]::Open((Join-Path $cache 'setup.lock'),'OpenOrCreate','Write','None'); try {$failed=$false;try {Invoke-Bootstrap}catch{if($_.Exception.Message -notlike 'Another setup*'){throw};$failed=$true};if(-not $failed){throw 'Lock ignored'}}finally{$h.Dispose()}");
});
