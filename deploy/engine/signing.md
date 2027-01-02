# Windows release signing

The Windows ZIP from CI is an intermediate build. Publish only the archive and matching checksum made by `deploy/engine/release.sh` on the release Mac. It signs when `RAEA_SIGN_ACCOUNT` is set, and otherwise says that Windows isn't signed: until there's an approved certificate, releases go out that way. Keep the signing identity out of builds from forks and pull requests.

1. Check out the commit of the successful release workflow. Review the changes and the workflow before signing. Use a fresh output folder.
2. Install the Azure CLI, Jsign and osslsigncode. The archive checks were tested with Jsign 7.6 and osslsigncode 2.16.
3. Log in with `az login` using an identity with the signer role on an active **public trust** Azure Artifact Signing certificate profile. Set `RAEA_SIGN_ACCOUNT` and `RAEA_SIGN_PROFILE` to the account and profile names. Set `RAEA_SIGN_ENDPOINT` to the regional host, for example `eus.codesigning.azure.net`. The token is requested at signing time.
4. Use a trusted OpenSSL root store that includes the signing, vendor and timestamp roots. Set `RAEA_SIGN_CA` to a PEM bundle if needed. Never add a leaf certificate or disable verification to pass the check.
5. With the usual Apple signing variables set, run `deploy/engine/release.sh VERSION RUN FOLDER`. The script checks the run and package version, preserves verified vendor signatures and signs unsigned EXEs, DLLs and native Node add-ons. It verifies every signature and timestamp before repacking and computing checksums. A failed check stops the release.

Before publishing, extract the final ZIP on a clean Windows 11 system with Smart App Control enabled. Use the Windows SDK's SignTool to verify the extracted binaries, including both launchers and all nested dependencies.

```powershell
$ErrorActionPreference = "Stop"
Get-ChildItem .\raea -Recurse -File -Include *.exe,*.dll,*.node | ForEach-Object {
  & signtool.exe verify /pa /all /tw $_.FullName
  if ($LASTEXITCODE -ne 0) { throw "Signature check failed for $($_.FullName)" }
}
.\raea\bin\raea.exe --version
.\raea\bin\raea.exe check .\hello.tsx --json
.\raea\bin\raea.exe render .\hello.tsx .\hello.mp4
```

Use the small `hello.tsx` scene from the release workflow. Check for Code Integrity blocks and play the result. A local test certificate can exercise the packaging process but does not establish public trust. Leave previously published files and checksums together. Ship the signed fix in a new release.
