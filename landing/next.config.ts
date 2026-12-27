import type { NextConfig } from 'next';

// The dashboard finds vehicles in the browser. These headers let it use more than one processor core.
const headers = [
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
];
const config: NextConfig = {
  turbopack: { root: import.meta.dirname },
  headers: async () => ['/dashboard/:path*', '/yolo/:path*'].map((source) => ({ source, headers })),
};
export default config;
