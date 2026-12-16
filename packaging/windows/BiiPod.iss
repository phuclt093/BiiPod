#ifndef MyAppVersion
  #define MyAppVersion "1.2.0"
#endif

[Setup]
AppId={{8D6B4F9A-7C2E-4E2F-9F1B-5A8D3C7B2E11}
AppName=BiiPod
AppVersion={#MyAppVersion}
AppPublisher=Pod Tools
AppPublisherURL=https://biipod.pages.dev
DefaultDirName={localappdata}\Programs\BiiPod
DefaultGroupName=BiiPod
PrivilegesRequired=lowest
OutputDir=..\..\dist
OutputBaseFilename=BiiPod-Setup-{#MyAppVersion}
SetupIconFile=..\..\desktop\windows\biipod.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\BiiPod.exe

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut for BiiPod"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "..\..\build-win\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BiiPod"; Filename: "{app}\BiiPod.exe"
Name: "{autodesktop}\BiiPod"; Filename: "{app}\BiiPod.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\BiiPod.exe"; Description: "Launch BiiPod"; Flags: nowait postinstall skipifsilent
