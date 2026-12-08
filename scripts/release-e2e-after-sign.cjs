// electron-builder afterSign hook for scripts/release-update-e2e.mjs: signs the
// packaged app with the run's disposable identity before electron-builder
// builds the ZIP/DMG, block maps and latest-mac.yml, so the update metadata
// describes exactly the signed bytes. Squirrel.Mac only installs an update
// whose signature satisfies the running app's designated requirement, which a
// shared identity provides the way the release Developer ID does.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async function signWithFixtureIdentity(context) {
    if (context.electronPlatformName !== "darwin") return;
    const identity = process.env.E2E_SIGN_IDENTITY;
    const keychain = process.env.E2E_SIGN_KEYCHAIN;
    if (!identity || !keychain) throw new Error("E2E signing identity is not configured");
    const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    execFileSync("/usr/bin/codesign", ["--force", "--sign", identity, "--keychain", keychain, "--timestamp=none", app], { stdio: "inherit" });
    execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
};
