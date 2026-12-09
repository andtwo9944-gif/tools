import { applyToString } from '../engine.js';

// Определяем кодировку: UTF-8, иначе Windows-1251 (частая для русских .txt)
function decode(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

export async function openTxt(buffer) {
  let text = decode(buffer);
  const segment = { text, apply: (reps) => { text = applyToString(text, reps); } };
  return {
    segments: [segment],
    warnings: [],
    ext: 'txt',
    save: async () => new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' }),
  };
}
