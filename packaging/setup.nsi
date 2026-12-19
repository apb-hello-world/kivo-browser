Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
Name "Kivo"
OutFile "..\dist\KivoSetup.exe"
InstallDir "$LOCALAPPDATA\Programs\Kivo"
SetCompressor /SOLID zlib
VIProductVersion "0.1.0.32"
VIAddVersionKey "ProductName" "Kivo"
VIAddVersionKey "FileDescription" "Kivo Setup"
VIAddVersionKey "FileVersion" "0.1.0.32"
VIAddVersionKey "LegalCopyright" "Kivo contributors"
!define MUI_ICON "..\branding\kivo.ico"
!define MUI_UNICON "..\branding\kivo.ico"
!define MUI_WELCOMEPAGE_TITLE "Install Kivo Preview"
!define MUI_WELCOMEPAGE_TEXT "Install Kivo for your Windows account alongside your other browsers. Kivo starts with its own profile.$\r$\n$\r$\nThis unsigned preview has no automatic security updates. Use it for testing.$\r$\n$\r$\nClose Kivo before installing."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Kivo.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open Windows Default apps for Kivo"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION Settings
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!define CLIENT "Software\Clients\StartMenuInternet\Kivo"
!define CAP "${CLIENT}\Capabilities"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Kivo"
!define TASK "Software\Mozilla\Kivo\TaskBarIDs"
Function Settings
  ExecShell "open" "ms-settings:defaultapps?registeredAppUser=Kivo"
FunctionEnd
!macro guard PREFIX
Function ${PREFIX}.onInit
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${RunningX64}
    Abort
  ${EndIf}
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Kivo"
  IfFileExists "$INSTDIR\*.*" 0 done
  ReadRegStr $0 HKCU "${UN}" "InstallLocation"
  ${If} $0 != "$INSTDIR"
    MessageBox MB_OK|MB_ICONSTOP "The Kivo folder is already in use by another installation." /SD IDOK
    Abort
  ${EndIf}
  IfFileExists "$INSTDIR\runtime\Kivo.exe" 0 done
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\runtime\Kivo.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p.r0'
  ${If} $0 == -1
    MessageBox MB_OK|MB_ICONSTOP "Close Kivo and try again." /SD IDOK
    Abort
  ${EndIf}
  System::Call 'kernel32::CloseHandle(p r0)'
  done:
FunctionEnd
!macroend
!insertmacro guard ""
!insertmacro guard "un"
!macro handler ID LABEL
  WriteRegStr HKCU "Software\Classes\${ID}" "" "${LABEL}"
  WriteRegStr HKCU "Software\Classes\${ID}\DefaultIcon" "" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr HKCU "Software\Classes\${ID}\shell\open\command" "" '"$INSTDIR\Kivo.exe" --open "%1"'
!macroend
Section
  SetOutPath "$INSTDIR"
  File /r "${STAGE}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UN}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UN}" "DisplayName" "Kivo"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "0.1.0.32"
  WriteRegStr HKCU "${UN}" "Publisher" "Kivo"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\Kivo.exe,0"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UN}" "NoModify" 1
  WriteRegDWORD HKCU "${UN}" "NoRepair" 1
  !insertmacro handler KivoURL "Kivo web link"
  !insertmacro handler KivoHTML "Kivo HTML document"
  WriteRegStr HKCU "Software\Classes\KivoURL" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\.html\OpenWithProgids" "KivoHTML" ""
  WriteRegStr HKCU "Software\Classes\.htm\OpenWithProgids" "KivoHTML" ""
  WriteRegStr HKCU "${CLIENT}" "" "Kivo"
  WriteRegStr HKCU "${CLIENT}\DefaultIcon" "" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr HKCU "${CLIENT}\shell\open\command" "" '"$INSTDIR\Kivo.exe"'
  WriteRegStr HKCU "${CAP}" "ApplicationName" "Kivo"
  WriteRegStr HKCU "${CAP}" "ApplicationDescription" "Browse with live cards, flows and workspaces."
  WriteRegStr HKCU "${CAP}" "ApplicationIcon" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr HKCU "${CAP}\StartMenu" "StartMenuInternet" "Kivo"
  WriteRegStr HKCU "${CAP}\URLAssociations" "http" "KivoURL"
  WriteRegStr HKCU "${CAP}\URLAssociations" "https" "KivoURL"
  WriteRegStr HKCU "${CAP}\FileAssociations" ".htm" "KivoHTML"
  WriteRegStr HKCU "${CAP}\FileAssociations" ".html" "KivoHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Kivo" "${CAP}"
  WriteRegStr HKCU "${TASK}" "$INSTDIR\runtime" "Kivo.Browser"
  CreateShortcut "$SMPROGRAMS\Kivo.lnk" "$INSTDIR\Kivo.exe"
  ExecWait '"$INSTDIR\Kivo.exe" --stamp-shortcut "$SMPROGRAMS\Kivo.lnk"' $0
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\Kivo.lnk"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Kivo"
  DeleteRegValue HKCU "${TASK}" "$INSTDIR\runtime"
  DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "KivoHTML"
  DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "KivoHTML"
  DeleteRegKey HKCU "Software\Classes\KivoHTML"
  DeleteRegKey HKCU "Software\Classes\KivoURL"
  DeleteRegKey HKCU "${CLIENT}"
  DeleteRegKey HKCU "${UN}"
  !include "${STAGE}.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd






