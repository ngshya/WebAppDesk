; Installer for Windows. Made by `npm run package:setup`, which gives the values.
;
; It installs for the present user only, in their own folder: no administrator is
; needed. With /S it asks nothing, and that is how `npm run update` uses it.

Unicode true
; Slow to make, but the file is much smaller than with zlib.
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"

!define NAME "WebAppDesk"
!define PROGRAM "${NAME}.exe"
!define FOLDER "$LOCALAPPDATA\Programs\${NAME}"
!define SHORTCUT "$SMPROGRAMS\${NAME}.lnk"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
!define LOGIN "Software\Microsoft\Windows\CurrentVersion\Run"
!define LOGIN_STATE "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"

Name "${NAME}"
OutFile "${OUTPUT}"
InstallDir "${FOLDER}"
RequestExecutionLevel user
BrandingText "${NAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${NAME} installer"
VIAddVersionKey "CompanyName" "Shuyi Yang"
VIAddVersionKey "LegalCopyright" "Shuyi Yang"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PROGRAM}"

!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Always the same folder, whatever is asked: it is removed whole, so it must
; never be one where there is something else.
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "${NAME} needs a 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  StrCpy $INSTDIR "${FOLDER}"
FunctionEnd

Function un.onInit
  StrCpy $INSTDIR "${FOLDER}"
FunctionEnd

; Closes the app and moves its folder aside. Windows refuses to move it while
; one of its programs runs: that tells when the app has really ended.
!macro SetAside
  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR.old"
  ${If} ${FileExists} "$INSTDIR\${PROGRAM}"
    DetailPrint "Closing ${NAME}"
    ExecWait '"$INSTDIR\${PROGRAM}" --quit'
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\*.*"
    StrCpy $0 0
    ${Do}
      ClearErrors
      Rename "$INSTDIR" "$INSTDIR.old"
      ${IfNot} ${Errors}
        ${ExitDo}
      ${EndIf}
      IntOp $0 $0 + 1
      ${If} $0 > 40
        MessageBox MB_ICONSTOP "${NAME} is still open. Quit it from its icon near the clock and try again. Nothing was changed." /SD IDOK
        SetErrorLevel 2
        Abort "${NAME} is still open."
      ${EndIf}
      Sleep 500
    ${Loop}
  ${EndIf}
!macroend

Section "Install"
  !insertmacro SetAside
  ClearErrors
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} ${Errors}
    ; The version of before comes back.
    SetOutPath "$TEMP"
    RMDir /r "$INSTDIR"
    Rename "$INSTDIR.old" "$INSTDIR"
    MessageBox MB_ICONSTOP "${NAME} could not be copied. Check the free space on the disk." /SD IDOK
    SetErrorLevel 2
    Abort "Files could not be copied."
  ${EndIf}
  RMDir /r "$INSTDIR.old"

  CreateShortcut "${SHORTCUT}" "$INSTDIR\${PROGRAM}"
  WriteRegStr HKCU "${ENTRY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${ENTRY}" "Publisher" "Shuyi Yang"
  WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "$INSTDIR\${PROGRAM}"
  WriteRegStr HKCU "${ENTRY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${ENTRY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${ENTRY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
  WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${ENTRY}" "EstimatedSize" $0
SectionEnd

; Settings and sign-ins stay in %APPDATA%\WebAppDesk, as on the other systems.
Section "Uninstall"
  !insertmacro SetAside
  RMDir /r "$INSTDIR.old"
  Delete "${SHORTCUT}"
  DeleteRegKey HKCU "${ENTRY}"
  DeleteRegValue HKCU "${LOGIN}" "${APP_ID}"
  DeleteRegValue HKCU "${LOGIN_STATE}" "${APP_ID}"
SectionEnd
