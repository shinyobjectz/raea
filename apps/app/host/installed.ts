// Whether this host is the installed desktop app, on any system: every launcher sets RAEA_APP_VERSION (the Mac's
// launch.sh, Windows' launch.ps1, Linux's launch.sh); only the Mac's sets RAEA_APP_BUNDLE, its .app's path, which is
// for what only a Mac bundle does (moving into Applications, swapping in an update). Until 0.1.7 the switches below
// read RAEA_APP_BUNDLE, so the Windows and Linux apps skipped onboarding (no sign-in, Your AI or workspace asked for:
// a Windows 10 PC opened on an empty app and couldn't make anything) and never fetched git or the agent registry.
export const installedApp = () => !!(process.env.RAEA_APP_BUNDLE || process.env.RAEA_APP_VERSION)
