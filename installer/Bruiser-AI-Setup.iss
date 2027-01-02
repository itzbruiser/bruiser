; Bruiser AI — Single-Click Windows Installer (Inno Setup 6)
; Bundles BruiserAI.exe, BruiserSetup.exe, portable Node.js 22 runtime, and prebuilt dist/
; Preserves user .env, data/, and logs/ across upgrades and reinstalls.

#ifndef AppVersion
  #define AppVersion "0.6.1"
#endif

[Setup]
AppId={{8F4C7B2D-6E1A-4D89-B231-9A55A10C0600}
AppName=Bruiser AI
AppVersion={#AppVersion}
AppVerName=Bruiser AI v{#AppVersion}
AppPublisher=Bruiser AI Contributors
AppPublisherURL=https://github.com/itzbruiser/bruiser
AppSupportURL=https://github.com/itzbruiser/bruiser/issues
AppUpdatesURL=https://github.com/itzbruiser/bruiser/releases
DefaultDirName={localappdata}\Bruiser AI
DefaultGroupName=Bruiser AI
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\release-out
OutputBaseFilename=Bruiser-AI-Setup-v{#AppVersion}
SetupIconFile=..\scripts\bruiser-icon.ico
UninstallDisplayIcon={app}\scripts\bruiser-icon.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Bruiser AI desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "setupicon"; Description: "Create a &Bruiser AI Setup Helper desktop shortcut (for API keys)"; GroupDescription: "Shortcuts:"; Flags: unchecked

[Files]
; Native Windows zero-console launcher & GUI setup helper
Source: "..\release-exe-stage\BruiserAI.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\BruiserSetup.exe"; DestDir: "{app}"; Flags: ignoreversion

; Bundled portable Node.js 22 runtime (zero manual Node install required)
Source: "..\release-exe-stage\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

; Prebuilt Bruiser AI application & production dependencies
Source: "..\release-exe-stage\dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\server\*"; DestDir: "{app}\server"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\src\*"; DestDir: "{app}\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\scripts\*"; DestDir: "{app}\scripts"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\docs\*"; DestDir: "{app}\docs"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\node_modules\*"; DestDir: "{app}\node_modules"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\release-exe-stage\server.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\tsconfig.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\vite.config.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\index.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\metadata.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\.env.example"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\Start-Bruiser-AI.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\Stop-Bruiser-AI.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\Configure-Bruiser-AI.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\PATCH_NOTES.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\CHANGELOG.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release-exe-stage\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Bruiser AI"; Filename: "{app}\BruiserAI.exe"; IconFilename: "{app}\scripts\bruiser-icon.ico"
Name: "{group}\Bruiser AI Setup Helper"; Filename: "{app}\BruiserSetup.exe"; IconFilename: "{app}\scripts\bruiser-icon.ico"
Name: "{group}\Stop Bruiser AI"; Filename: "{app}\Stop-Bruiser-AI.bat"
Name: "{group}\Uninstall Bruiser AI"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Bruiser AI"; Filename: "{app}\BruiserAI.exe"; IconFilename: "{app}\scripts\bruiser-icon.ico"; Tasks: desktopicon
Name: "{autodesktop}\Bruiser AI Setup Helper"; Filename: "{app}\BruiserSetup.exe"; IconFilename: "{app}\scripts\bruiser-icon.ico"; Tasks: setupicon

[Run]
Filename: "{app}\BruiserSetup.exe"; Description: "Open Bruiser AI Setup Helper (add your free Gemini API key)"; Flags: nowait postinstall skipifsilent
Filename: "{app}\BruiserAI.exe"; Description: "Launch Bruiser AI now"; Flags: nowait postinstall skipifsilent unchecked
