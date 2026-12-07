export function decodePng(input: Uint8Array | ArrayBuffer): { width: number; height: number; data: Uint8Array }
export function encodePng(width: number, height: number, channels: 1 | 3 | 4, data: Uint8Array): Buffer
