// Stops a release when a Windows exe isn't signed the way auto-update needs, before electron-builder uploads it.
//
// Azure's certificates last three days, so a file signed without a timestamp works on release day and then fails
// everywhere. electron-updater also refuses an update whose publisher isn't the one in app-update.yml.
const childProcess = require("child_process");
const path = require("path");

const READ_SIGNATURE = `
$ErrorActionPreference = 'Stop'
$s = Get-AuthenticodeSignature -LiteralPath $env:WOWUP_SIGNED_FILE
@{
  status = [string]$s.Status
  message = [string]$s.StatusMessage
  publisher = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo('SimpleName', $false) } else { '' }
  timestamped = $null -ne $s.TimeStamperCertificate
} | ConvertTo-Json -Compress
`;

function readSignature(filePath) {
  // Windows PowerShell can't load its own security module when it inherits PowerShell 7's module path, which is the
  // default shell on GitHub's Windows runners.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "psmodulepath"));
  const output = childProcess.execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", READ_SIGNATURE],
    { encoding: "utf8", env: { ...env, WOWUP_SIGNED_FILE: filePath } },
  );
  return JSON.parse(output);
}

/** Only builds that sign through Azure are checked, so local builds may stay unsigned. */
function verifyWindowsSignature(packager, filePath, read = readSignature) {
  const azureSignOptions = packager.platformSpecificBuildOptions.azureSignOptions;
  if (packager.platform.nodeName !== "win32" || azureSignOptions == null || path.extname(filePath) !== ".exe") {
    return;
  }

  const name = path.basename(filePath);
  const signature = read(filePath);
  if (signature.status !== "Valid") {
    throw new Error(`${name} has no valid signature: ${signature.status} ${signature.message}`);
  }
  if (signature.publisher !== azureSignOptions.publisherName) {
    throw new Error(`${name} is signed by "${signature.publisher}", expected "${azureSignOptions.publisherName}"`);
  }
  if (!signature.timestamped) {
    throw new Error(`${name} has no timestamp, so its signature would expire with the certificate`);
  }
  console.log(`Verified the signature of ${name} (${signature.publisher}, timestamped)`);
}

module.exports = { readSignature, verifyWindowsSignature };
