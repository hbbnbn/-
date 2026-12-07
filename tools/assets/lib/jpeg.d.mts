export function decodeJpegRows(buf: Uint8Array, onRows: (y0: number, rows: Uint8ClampedArray, count: number) => void): { width: number; height: number; channels: number }
export function jpegInfo(buf: Uint8Array): { width: number; height: number; channels: number }
export function decodeJpeg(buf: Uint8Array): { width: number; height: number; channels: number; data: Uint8Array }
