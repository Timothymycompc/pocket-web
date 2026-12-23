// secrets.ts — loads secrets from a local file on the server, never from a cloud service.
// Keys live on the box (the Pulse way), not in Google Secret Manager. The file is a plain
// NAME=value list (one per line, # for comments), mode 600, owned by the service user. On the
// RackNerd server it is populated from the gateway key vault at deploy time (deploy/release.sh).
// A value already in the environment wins, so local development can still export the key by hand.
import fs from "node:fs";

export async function loadSecrets(names: string[]): Promise<void> {
  const file = process.env.POCKET_SECRETS_FILE || "/etc/pocket-web/secrets.env";
  let fromFile: Map<string, string> = new Map();
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      const eq = s.indexOf("=");
      if (eq <= 0) continue;
      fromFile.set(s.slice(0, eq).trim(), s.slice(eq + 1).trim());
    }
  } catch {
    // No file is fine: fall back to the environment only (local dev, tests).
  }
  for (const name of names) {
    if (process.env[name]) continue;
    const value = fromFile.get(name);
    if (value) { process.env[name] = value; console.log(`Loaded ${name} from ${file}`); }
    else console.warn(`Secret ${name} not set (no env var, not in ${file}).`);
  }
}
