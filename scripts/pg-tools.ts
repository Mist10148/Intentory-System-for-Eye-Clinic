import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Finds the PostgreSQL programs: PG_BIN first, then the newest Windows install, then PATH.
export function pgTool(name: string) {
  const suffix = process.platform === "win32" ? ".exe" : "";
  const folders = [process.env.PG_BIN];
  if (process.platform === "win32") {
    const base = join(process.env.ProgramFiles ?? "C:\\Program Files", "PostgreSQL");
    if (existsSync(base)) {
      const versions = readdirSync(base).filter((version) => Number(version) >= 16).sort((a, b) => Number(b) - Number(a));
      folders.push(...versions.map((version) => join(base, version, "bin")));
    }
  }
  const folder = folders.find((path) => path && existsSync(join(path, name + suffix)));
  return folder ? join(folder, name) : name;
}
