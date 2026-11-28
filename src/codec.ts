// Portable byte codecs and Git object hashing; no Node or Android dependencies.
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function utf8(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) cp = 0x10000 + ((cp - 0xd800) << 10) + text.charCodeAt(++i) - 0xdc00;
    else if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 128) out.push(cp);
    else if (cp < 2048) out.push(192 | cp >> 6, 128 | cp & 63);
    else if (cp < 65536) out.push(224 | cp >> 12, 128 | cp >> 6 & 63, 128 | cp & 63);
    else out.push(240 | cp >> 18, 128 | cp >> 12 & 63, 128 | cp >> 6 & 63, 128 | cp & 63);
  }
  return out;
}
export function toBase64(bytes: ArrayLike<number>): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] || 0, c = bytes[i + 2] || 0;
    out.push(alphabet[a >> 2] + alphabet[(a & 3) << 4 | b >> 4] + (i + 1 < bytes.length ? alphabet[(b & 15) << 2 | c >> 6] : "=") + (i + 2 < bytes.length ? alphabet[c & 63] : "="));
  }
  return out.join("");
}
export function fromBase64(value: string): Uint8Array {
  const s = value.replace(/\s/g, "");
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  if (s.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(s) || s.slice(0, s.length-padding).includes("=")) throw new Error("无效Base64数据");
  const out = new Uint8Array(s.length/4*3-padding);
  let at = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (alphabet.indexOf(s[i]) << 18) | (alphabet.indexOf(s[i + 1]) << 12) | ((s[i + 2] === "=" ? 0 : alphabet.indexOf(s[i + 2])) << 6) | (s[i + 3] === "=" ? 0 : alphabet.indexOf(s[i + 3]));
    out[at++] = n >> 16 & 255;
    if (s[i + 2] !== "=") out[at++] = n >> 8 & 255;
    if (s[i + 3] !== "=") out[at++] = n & 255;
  }
  return out;
}
export function textFromBytes(bytes: ArrayLike<number>): string {
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 128) { out += String.fromCharCode(first); continue; }
    const n = first >= 0xf0 && first <= 0xf4 ? 3 : first >= 0xe0 ? 2 : first >= 0xc2 ? 1 : 0;
    if (!n || i + n > bytes.length) { out += "\ufffd"; continue; }
    let cp = first & (n === 3 ? 7 : n === 2 ? 15 : 31), valid = true;
    for (let j = 0; j < n; j++) { if ((bytes[i + j] & 192) !== 128) {valid = false; break;} cp = cp << 6 | bytes[i + j] & 63; }
    if (!valid) { out += "\ufffd"; continue; }
    i += n;
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || cp < (n === 3 ? 65536 : n === 2 ? 2048 : 128)) out += "\ufffd";
    else out += String.fromCodePoint(cp);
  }
  return out;
}
function rotate(n: number, bits: number): number { return n << bits | n >>> (32 - bits); }
export function sha1(bytes: ArrayLike<number>): string {
  const size = bytes.length, blockSize = Math.ceil((size + 9) / 64) * 64;
  const words = new Int32Array(80);
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476, e = 0xc3d2e1f0;
  for (let offset = 0; offset < blockSize; offset += 64) {
    for (let i = 0; i < 16; i++) {
      let value = 0;
      for (let j = 0; j < 4; j++) {
        const at = offset + i * 4 + j;
        const byte = at < size ? bytes[at] : at === size ? 128 : at >= blockSize - 4 ? ((size * 8) >>> ((blockSize - at - 1) * 8)) & 255 : 0;
        value = value << 8 | byte;
      }
      words[i] = value;
    }
    for (let i = 16; i < 80; i++) words[i] = rotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1);
    let aa = a, bb = b, cc = c, dd = d, ee = e;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (bb & cc) | (~bb & dd) : i < 40 ? bb ^ cc ^ dd : i < 60 ? (bb & cc) | (bb & dd) | (cc & dd) : bb ^ cc ^ dd;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const t = rotate(aa, 5) + f + ee + k + words[i] | 0;
      ee = dd; dd = cc; cc = rotate(bb, 30); bb = aa; aa = t;
    }
    a = a + aa | 0; b = b + bb | 0; c = c + cc | 0; d = d + dd | 0; e = e + ee | 0;
  }
  return [a,b,c,d,e].map(x => (x >>> 0).toString(16).padStart(8,"0")).join("");
}
export function blobSha(base64: string): string { const bytes = fromBase64(base64); return hashBlobBytes(bytes); }
export async function readBytes(path: string): Promise<{base64: string; size: number; sha: string}> {
  const value = await Tools.Files.readBinary(path);
  if (typeof value.contentBase64 !== "string") throw new Error("Host 未返回结构化Base64文件内容");
  const bytes = fromBase64(value.contentBase64);
  if (value.size !== bytes.length) throw new Error("Host 文件大小与读取内容不一致");
  return {base64: value.contentBase64, size: bytes.length, sha: hashBlobBytes(bytes)};
}
function hashBlobBytes(bytes: Uint8Array): string {
  const prefix = utf8("blob " + bytes.length + "\0");
  const all = new Uint8Array(prefix.length + bytes.length);
  all.set(prefix); all.set(bytes,prefix.length);
  return sha1(all);
}
