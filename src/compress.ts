import { Module, waitInitialized } from '../node_modules/@bokuweb/zstd-wasm/dist/web/module.js';
import { compress } from '../node_modules/@bokuweb/zstd-wasm/dist/web/simple/compress.js';
import wasm from '../node_modules/@bokuweb/zstd-wasm/dist/web/zstd.wasm';

let ready: Promise<void> | undefined;

export async function packCareer(bytes: Uint8Array) {
  if (!ready) {
    Module.init(wasm);
    ready = waitInitialized();
  }

  await ready;
  // Single-shot compression includes the content size and uses a 512 KiB window.
  return compress(bytes, 1);
}
