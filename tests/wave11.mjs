import fs from 'fs';
let pass=0,fail=0; const ok=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n);};
const cwd=new URL('..',import.meta.url).pathname;
const nsi=fs.readFileSync(cwd+'electron/installer.nsi','utf8');
const pkg=JSON.parse(fs.readFileSync(cwd+'package.json','utf8'));
const ps1=fs.readFileSync(cwd+'electron/close-running-hub.ps1','utf8');

// Upgrade lock: installer closes running Hub before extracting
ok('close function defined',nsi.includes('!macro CloseRunningHub')&&nsi.includes('Function ${UN}CloseRunningHub'));
ok('installer + uninstaller variants',nsi.includes('!insertmacro CloseRunningHub ""')&&nsi.includes('!insertmacro CloseRunningHub "un."'));
ok('called in .onInit',/Function \.onInit[\s\S]*?Call CloseHubWithRetry/.test(nsi.slice(nsi.indexOf('Function .onInit'),nsi.indexOf('Function un.onInit'))));
ok('called in un.onInit',/Function un\.onInit[\s\S]*?Call un\.CloseHubWithRetry\s+FunctionEnd/.test(nsi));
ok('called again at Install section start',/Section "Install"[\s\S]{0,600}Call CloseHubWithRetry/.test(nsi));
ok('called in Uninstall section',/Section "Uninstall"[\s\S]{0,400}Call un\.CloseHubWithRetry/.test(nsi));
ok('graceful quit signal first (no tree-kill)',ps1.includes("'--quit-for-update'")&&ps1.indexOf('--quit-for-update')<ps1.indexOf('CloseMainWindow')&&!ps1.includes('taskkill.exe'));
ok('force Stop-Process only as fallback',ps1.indexOf('CloseMainWindow')<ps1.indexOf('Stop-Process')&&ps1.includes('Stop-Process -Id $p.ProcessId -Force'));
ok('only install-dir Hub processes targeted',ps1.includes('StartsWith($root')&&ps1.includes('Test-StillHub $p.ProcessId')&&nsi.includes('-InstallDir "$INSTDIR" -ExeName "${EXENAME}"'));
ok('EXENAME is Hub exe',nsi.includes('!define EXENAME "NIKA AI HUB.exe"'));
ok('running check via CIM process enumeration',ps1.includes('Get-CimInstance Win32_Process')&&ps1.includes('function Get-HubProcesses'));
ok('wait loop until process gone',ps1.includes('function Wait-Gone')&&ps1.includes('Wait-Gone 15')&&ps1.includes('Start-Sleep -Milliseconds 250'));
ok('data preserved note, no appdata delete',nsi.includes('Your data is preserved')&&!nsi.includes('RMDir /r "$APPDATA"')&&!nsi.includes('Delete "$APPDATA'));

// Installer invariants (rc.2/rc.3 lessons)
ok('MUI_ICON before MUI2 include',nsi.indexOf('!define MUI_ICON')<nsi.indexOf('!include "MUI2.nsh"'));
ok('per-user install dir',nsi.includes('InstallDir "$LOCALAPPDATA\\Programs\\NIKA AI HUB"'));
ok('no admin required',nsi.includes('RequestExecutionLevel user'));
ok('version pkg 1.0.0-rc.121 + installer APPVERSION exact',pkg.version==='1.0.0-rc.121'&&nsi.includes('!define APPVERSION "1.0.0-rc.121"'));
ok('DisplayIcon + shortcut icons',nsi.includes('"DisplayIcon" "$INSTDIR\\${EXENAME}"')&&nsi.includes('CreateShortcut "$DESKTOP\\NIKA Hub.lnk" "$INSTDIR\\${EXENAME}" "" "$INSTDIR\\resources\\app.asar.unpacked\\electron\\icon.ico" 0'));
ok('finish run option',nsi.includes('MUI_FINISHPAGE_RUN "$INSTDIR\\${EXENAME}"'));

console.log(`\nwave11: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
