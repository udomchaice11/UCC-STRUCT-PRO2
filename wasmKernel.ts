// Precompiled WebAssembly numeric micro-kernel. Keeping the bytes in source lets
// Vite bundle the solver into the existing Worker without a separate fetch or
// Cloudflare asset rule. The surrounding sparse symbolic code remains TypeScript.
const bytes = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x08, 0x01, 0x60, 0x03, 0x7c, 0x7c, 0x7c, 0x01, 0x7c,
  0x03, 0x02, 0x01, 0x00,
  0x07, 0x0a, 0x01, 0x06, 0x6d, 0x75, 0x6c, 0x53, 0x75, 0x62, 0x00, 0x00,
  0x0a, 0x0c, 0x01, 0x0a, 0x00, 0x20, 0x00, 0x20, 0x01, 0x20, 0x02, 0xa2, 0xa1, 0x0b,
]);

type Kernel = { mulSub(accumulator: number, left: number, right: number): number };
let kernel: Kernel | null = null;
try {
  kernel = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Kernel;
} catch {
  // Deterministic fallback for engines where WebAssembly is disabled by policy.
}

export const wasmKernelAvailable = !!kernel;
export const wasmMulSub = kernel?.mulSub ?? ((accumulator: number, left: number, right: number) => accumulator - left * right);
