Unicode true
!ifdef MACHINE
RequestExecutionLevel admin
!define ROOTKEY HKLM
!define TARGET "$PROGRAMFILES64\Kivo"
!define SCOPE "all users"
!else
RequestExecutionLevel user
!define ROOTKEY HKCU
!define TARGET "$LOCALAPPDATA\Programs\Kivo"
!define SCOPE "your Windows account"
!endif
!ifdef SIGN_SCRIPT
!uninstfinalize '"${POWERSHELL}" -NoProfile -NonInteractive -File "${SIGN_SCRIPT}" -Path "%1"' = 0
!endif
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
Var Updating
Name "Kivo"
OutFile "${OUTPUT}"
InstallDir "${TARGET}"
SetCompressor /SOLID zlib
VIProductVersion "0.1.1.3"
VIAddVersionKey "ProductName" "Kivo"
VIAddVersionKey "FileDescription" "Kivo Setup"
VIAddVersionKey "FileVersion" "0.1.1.3"
VIAddVersionKey "LegalCopyright" "Kivo contributors"
!define MUI_ICON "..\branding\kivo.ico"
!define MUI_UNICON "..\branding\kivo.ico"
!ifdef BETA
!define MUI_WELCOMEPAGE_TITLE "Install Kivo Beta"
!define MUI_WELCOMEPAGE_TEXT "Install Kivo for ${SCOPE}. Keep your invitation code handy for your first launch.$\r$\n$\r$\nKivo checks for signed beta updates. Restart when prompted to install them.$\r$\n$\r$\nClose Kivo before installing."
!else
!define MUI_WELCOMEPAGE_TITLE "Install Kivo Preview"
!define MUI_WELCOMEPAGE_TEXT "Install Kivo for ${SCOPE} alongside your other browsers. Kivo starts with its own profile.$\r$\n$\r$\nThis preview has no automatic security updates. Use it for testing.$\r$\n$\r$\nClose Kivo before installing."
!endif
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipOnUpdate
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_SHOW ShowUpdate
!insertmacro MUI_PAGE_INSTFILES
!ifndef MACHINE
!define MUI_FINISHPAGE_RUN "$INSTDIR\Kivo.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open Windows Default apps for Kivo"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION Settings
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!endif
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipOnUpdate
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!define CLIENT "Software\Clients\StartMenuInternet\Kivo"
!define CAP "${CLIENT}\Capabilities"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Kivo"
!define TASK "Software\Mozilla\Kivo\TaskBarIDs"
!ifndef MACHINE
Function Settings
  ExecShell "open" "ms-settings:defaultapps?registeredAppUser=Kivo"
FunctionEnd
!endif
Function SkipOnUpdate
  StrCmp $Updating 1 0 +2
  Abort
FunctionEnd
Function ShowUpdate
  ${If} $Updating == 1
    !insertmacro MUI_HEADER_TEXT "Updating Kivo" "Kivo will reopen automatically when installation finishes."
    SetAutoClose true
    ShowWindow $HWNDPARENT ${SW_SHOW}
  ${EndIf}
FunctionEnd
!macro guard PREFIX
Function ${PREFIX}.onInit
!if "${PREFIX}" == ""
  ${GetParameters} $0
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $Updating 1
  ${ElseIf} ${Silent}
    ; The previous launcher passes /S to hash-named queued packages.
    StrLen $1 $EXEFILE
    StrCpy $2 $EXEDIR "" -26
    ${If} $1 == 68
    ${AndIf} $2 == "Kivo\Updates\machine-local"
      StrCpy $Updating 1
      SetSilent normal
    ${EndIf}
  ${EndIf}
  ClearErrors
!endif
!ifdef MACHINE
  SetShellVarContext all
!else
  SetShellVarContext current
!endif
  SetRegView 64
  ${IfNot} ${RunningX64}
    Abort
  ${EndIf}
  StrCpy $INSTDIR "${TARGET}"
  IfFileExists "$INSTDIR\*.*" 0 done
  ReadRegStr $0 ${ROOTKEY} "${UN}" "InstallLocation"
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
  WriteRegStr ${ROOTKEY} "Software\Classes\${ID}" "" "${LABEL}"
  WriteRegStr ${ROOTKEY} "Software\Classes\${ID}\DefaultIcon" "" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr ${ROOTKEY} "Software\Classes\${ID}\shell\open\command" "" '"$INSTDIR\Kivo.exe" --open "%1"'
!macroend
!include "install_files.nsh"
Section
  !insertmacro InstallKivoFiles
  WriteRegStr ${ROOTKEY} "${UN}" "InstallLocation" "$INSTDIR"
  WriteRegStr ${ROOTKEY} "${UN}" "DisplayName" "Kivo"
  WriteRegStr ${ROOTKEY} "${UN}" "DisplayVersion" "0.1.1.3"
  WriteRegStr ${ROOTKEY} "${UN}" "Publisher" "Kivo"
  WriteRegStr ${ROOTKEY} "${UN}" "DisplayIcon" "$INSTDIR\Kivo.exe,0"
  WriteRegStr ${ROOTKEY} "${UN}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD ${ROOTKEY} "${UN}" "NoModify" 1
  WriteRegDWORD ${ROOTKEY} "${UN}" "NoRepair" 1
  !insertmacro handler KivoURL "Kivo web link"
  !insertmacro handler KivoHTML "Kivo HTML document"
  WriteRegStr ${ROOTKEY} "Software\Classes\KivoURL" "URL Protocol" ""
  WriteRegStr ${ROOTKEY} "Software\Classes\.html\OpenWithProgids" "KivoHTML" ""
  WriteRegStr ${ROOTKEY} "Software\Classes\.htm\OpenWithProgids" "KivoHTML" ""
  WriteRegStr ${ROOTKEY} "${CLIENT}" "" "Kivo"
  WriteRegStr ${ROOTKEY} "${CLIENT}\DefaultIcon" "" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr ${ROOTKEY} "${CLIENT}\shell\open\command" "" '"$INSTDIR\Kivo.exe"'
  WriteRegStr ${ROOTKEY} "${CAP}" "ApplicationName" "Kivo"
  WriteRegStr ${ROOTKEY} "${CAP}" "ApplicationDescription" "Browse with live cards, flows and workspaces."
  WriteRegStr ${ROOTKEY} "${CAP}" "ApplicationIcon" '"$INSTDIR\Kivo.exe",0'
  WriteRegStr ${ROOTKEY} "${CAP}\StartMenu" "StartMenuInternet" "Kivo"
  WriteRegStr ${ROOTKEY} "${CAP}\URLAssociations" "http" "KivoURL"
  WriteRegStr ${ROOTKEY} "${CAP}\URLAssociations" "https" "KivoURL"
  WriteRegStr ${ROOTKEY} "${CAP}\FileAssociations" ".htm" "KivoHTML"
  WriteRegStr ${ROOTKEY} "${CAP}\FileAssociations" ".html" "KivoHTML"
  WriteRegStr ${ROOTKEY} "Software\RegisteredApplications" "Kivo" "${CAP}"
  WriteRegStr ${ROOTKEY} "${TASK}" "$INSTDIR\runtime" "Kivo.Browser"
  CreateShortcut "$SMPROGRAMS\Kivo.lnk" "$INSTDIR\Kivo.exe"
  ExecWait '"$INSTDIR\Kivo.exe" --stamp-shortcut "$SMPROGRAMS\Kivo.lnk"' $0
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\Kivo.lnk"
  DeleteRegValue ${ROOTKEY} "Software\RegisteredApplications" "Kivo"
  DeleteRegValue ${ROOTKEY} "${TASK}" "$INSTDIR\runtime"
  DeleteRegValue ${ROOTKEY} "Software\Classes\.html\OpenWithProgids" "KivoHTML"
  DeleteRegValue ${ROOTKEY} "Software\Classes\.htm\OpenWithProgids" "KivoHTML"
  DeleteRegKey ${ROOTKEY} "Software\Classes\KivoHTML"
  DeleteRegKey ${ROOTKEY} "Software\Classes\KivoURL"
  DeleteRegKey ${ROOTKEY} "${CLIENT}"
  DeleteRegKey ${ROOTKEY} "${UN}"
  !insertmacro RemoveKivoFiles
  System::Call 'shell32::SHChangeNotify(i 0x08000000,i 0,p 0,p 0)'
SectionEnd
