; File replacement is shared with the unprivileged installer rehearsal.
; Report the failed operation in the isolated rehearsal. Setup retains its
; existing exit code and compiles to the same branches without diagnostics.
!macro CheckKivoSwap target code
!ifdef KIVO_SWAP_DIAGNOSTICS
  IfErrors 0 +3
  SetErrorLevel ${code}
  Goto ${target}
!else
  IfErrors ${target}
!endif
!macroend

!macro InstallKivoFiles
  ClearErrors
  SetOutPath "$INSTDIR"
  !insertmacro CheckKivoSwap swapFailed 10
  ; Unpack before switching. The old launcher may be waiting for us.
  GetTempFileName $R8 "$INSTDIR"
  !insertmacro CheckKivoSwap swapFailed 11
  Delete "$R8"
  !insertmacro CheckKivoSwap swapFailed 12
  CreateDirectory "$R8"
  !insertmacro CheckKivoSwap swapFailed 13
  SetOutPath "$R8"
  !insertmacro CheckKivoSwap discardPayload 14
  File /r "${STAGE}\*"
  !insertmacro CheckKivoSwap discardPayload 15
  SetOutPath "$INSTDIR"
  !insertmacro CheckKivoSwap discardPayload 16
  IfFileExists "$INSTDIR\previous-runtime\*.*" 0 noPreviousRuntime
!ifdef KIVO_SWAP_DIAGNOSTICS
  SetErrorLevel 23
!endif
  Goto discardPayload
  noPreviousRuntime:
  Delete "$INSTDIR\previous-launcher.exe"
  Delete "$INSTDIR\previous-update.conf"
  ClearErrors
  IfFileExists "$INSTDIR\runtime\Kivo.exe" 0 +2
  Rename "$INSTDIR\runtime" "$INSTDIR\previous-runtime"
  !insertmacro CheckKivoSwap discardPayload 17
  IfFileExists "$INSTDIR\Kivo.exe" 0 +2
  Rename "$INSTDIR\Kivo.exe" "$INSTDIR\previous-launcher.exe"
  !insertmacro CheckKivoSwap restoreRuntime 18
  IfFileExists "$INSTDIR\update.conf" 0 +2
  Rename "$INSTDIR\update.conf" "$INSTDIR\previous-update.conf"
  !insertmacro CheckKivoSwap restoreLauncher 19
  ; A freshly extracted directory can be temporarily busy. Retry only the
  ; same rename for up to two seconds. Never remove a blocking destination.
  StrCpy $R7 20
  activateRuntime:
  ClearErrors
  Rename "$R8\runtime" "$INSTDIR\runtime"
  IfErrors 0 runtimeReady
  IntCmp $R7 0 runtimeBusy
  IntOp $R7 $R7 - 1
  Sleep 100
  Goto activateRuntime
  runtimeBusy:
  SetErrors
  !insertmacro CheckKivoSwap restoreConfig 20
  runtimeReady:
  Rename "$R8\update.conf" "$INSTDIR\update.conf"
  !insertmacro CheckKivoSwap undoRuntime 21
  Rename "$R8\Kivo.exe" "$INSTDIR\Kivo.exe"
  !insertmacro CheckKivoSwap undoConfig 22
  RMDir "$R8"
  IfFileExists "$INSTDIR\previous-runtime\Kivo.exe" 0 +2
  RMDir /r "$INSTDIR\previous-runtime"
  Delete "$INSTDIR\previous-launcher.exe"
  Delete "$INSTDIR\previous-update.conf"
  Goto swapped
  undoConfig:
  Delete "$INSTDIR\update.conf"
  undoRuntime:
  Rename "$INSTDIR\runtime" "$R8\runtime"
  restoreConfig:
  Rename "$INSTDIR\previous-update.conf" "$INSTDIR\update.conf"
  restoreLauncher:
  Rename "$INSTDIR\previous-launcher.exe" "$INSTDIR\Kivo.exe"
  restoreRuntime:
  Rename "$INSTDIR\previous-runtime" "$INSTDIR\runtime"
  discardPayload:
  ; Only the incoming files belong to this attempt. Leave recovery copies
  ; intact if a lock prevented restoring any part of the prior installation.
  SetOutPath "$INSTDIR"
  Push $INSTDIR
  StrCpy $INSTDIR "$R8"
  Delete "$INSTDIR\update.conf"
  !include "${STAGE}.nsh"
  RMDir "$INSTDIR"
  Pop $INSTDIR
  swapFailed:
!ifndef KIVO_SWAP_DIAGNOSTICS
  SetErrorLevel 2
!endif
  Abort
  swapped:
  WriteUninstaller "$INSTDIR\Uninstall.exe"
!macroend

!macro RemoveKivoFiles
  Delete "$INSTDIR\update.conf"
  Delete "$INSTDIR\previous-launcher.exe"
  !include "${STAGE}.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
!macroend
