declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
  export function readFileSync(path: URL | string): Uint8Array;
}
declare module 'node:zlib' {
  export function inflateSync(buf: Uint8Array): Uint8Array;
  export function gunzipSync(buf: Uint8Array): Uint8Array;
}
