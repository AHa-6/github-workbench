/// <reference path="../../types/index.d.ts" />
export type Params = Record<string, any>;
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
export interface ToolParam { name: string; type: string; description: string; required: boolean; }
export interface ToolSpec { name: string; description: string; parameters: ToolParam[]; }
export type Handlers = Record<string, (p: Params) => Promise<any>>;
export function param(name: string, type: string, description: string, required = false): ToolParam { return {name, type, description, required}; }
export function required(p: Params, key: string): string {
  const value = p[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`请提供 ${key}`);
  return value.trim();
}
export function num(p: Params, key: string, fallback = 1, min = 1, max = 2147483647): number {
  const value = p[key] === undefined || p[key] === "" ? fallback : Number(p[key]);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${key} 必须是 ${min} 到 ${max} 的整数`);
  return value;
}
export function bool(p: Params, key: string, fallback = false): boolean {
  if (p[key] === undefined || p[key] === null || p[key] === "") return fallback;
  if (p[key] === true || p[key] === "true") return true;
  if (p[key] === false || p[key] === "false") return false;
  throw new Error(`${key} 必须为 true 或 false`);
}
export function arr(p: Params, key: string): any[] | undefined {
  let value = p[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "string") { try { value = JSON.parse(value); } catch (_) { throw new Error(`${key} 必须是数组或 JSON 数组`); } }
  if (!Array.isArray(value)) throw new Error(`${key} 必须是数组`);
  return value;
}
export function pick(p: Params, fields: string[]): Params {
  const out: Params = {};
  for (const key of fields) if (p[key] !== undefined && p[key] !== null) out[key] = p[key];
  return out;
}
export const enc = (s: string): string => encodeURIComponent(s);
export function repoName(value: string): string {
  let name = value.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "").replace(/\.git$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(name) || name.split("/").some(x => x === "." || x === "..")) throw new Error("仓库格式应为 owner/repo 或 GitHub 仓库链接");
  return name;
}
export function remotePath(value: string, allowEmpty = false): string {
  const s = value.replace(/\\/g, "/");
  if ((!s && !allowEmpty) || s.startsWith("/") || /[\x00-\x1f\x7f]/.test(s) || s.split("/").some(x => x === "." || x === ".." || (x === "" && s !== ""))) throw new Error("仓库路径应为相对路径，不能包含空段、. 或 ..");
  return s;
}
export function branchName(value: string): string {
  if (!value || value === "@" || value.startsWith("-") || value.startsWith("/") || value.endsWith("/") || value.endsWith(".") || /[\x00-\x20\x7f~^:?*\[\\]/.test(value) || value.includes("..") || value.includes("@{") || value.includes("//") || value.split("/").some(s => s.startsWith(".") || s.endsWith(".lock"))) throw new Error("分支名不符合 Git 引用规则");
  return value;
}
export const repoParam = param("repo", "string", "owner/repo 或 GitHub 仓库链接；省略使用工作台默认仓库");
export const pagingParams = [param("page", "number", "页码，默认1"), param("per_page", "number", "每页1-100条，默认30")];
