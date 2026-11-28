export interface IgnoreRule { base: string; regex: RegExp; negate: boolean; directory: boolean; }
export const defaultPatterns = [".git/", ".operit/", "node_modules/", ".venv/", "__pycache__/", ".gradle/", "build/", "dist/", "target/", ".cache/", ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.keystore"];
export function glob(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") { i++; if (pattern[i + 1] === "/") { i++; out += "(?:.*/)?"; } else out += ".*"; }
    else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end > i + 1) { let cls = pattern.slice(i + 1, end); if (cls[0] === "!") cls = "^" + cls.slice(1); out += "[" + cls.replace(/\\/g, "\\\\") + "]"; i = end; }
      else out += "\\[";
    } else if (c === "\\" && i + 1 < pattern.length) out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + out + "$");
}
export function parseRules(text: string, base = ""): IgnoreRule[] {
  const out: IgnoreRule[] = [];
  for (let line of text.replace(/\r/g, "").split("\n")) {
    line = line.replace(/(?<!\\) +$/, "");
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    if (negate) line = line.slice(1);
    const directory = line.endsWith("/");
    if (directory) line = line.slice(0, -1);
    const anchored = line.startsWith("/");
    if (anchored) line = line.slice(1);
    if (!line) continue;
    const pattern = (anchored || line.includes("/") ? "" : "**/") + line;
    out.push({base, regex: glob(pattern), negate, directory});
  }
  return out;
}
export function ignored(path: string, directory: boolean, rules: IgnoreRule[]): boolean {
  const parts = path.split("/");
  for (let depth = 1; depth <= parts.length; depth++) {
    const prefix = parts.slice(0,depth).join("/");
    const isDir = depth < parts.length || directory;
    let excluded = false;
    for (const rule of rules) {
      if (rule.base && !prefix.startsWith(rule.base + "/")) continue;
      if (rule.directory && !isDir) continue;
      const rel = rule.base ? prefix.slice(rule.base.length+1) : prefix;
      if (rule.regex.test(rel)) excluded = !rule.negate;
    }
    // Git does not traverse an ignored parent, so a child cannot re-include itself.
    if (excluded) return true;
  }
  return false;
}
export function patterns(value: any): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value || "").split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
}
export function included(path: string, rules: string[]): boolean {
  return !rules.length || rules.some(pattern => glob((pattern.startsWith("/") || pattern.includes("/") ? "" : "**/") + pattern.replace(/^\//, "")).test(path));
}