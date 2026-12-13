import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack(config) {
    // The voice worker uses Kokoro’s browser bundle, never ONNX native bindings.
    const kokoroRequire = createRequire(require.resolve('kokoro-js'));
    config.resolve.alias['@huggingface/transformers$'] = join(
      dirname(kokoroRequire.resolve('@huggingface/transformers')), 'transformers.web.js'
    );
    return config;
  },
  typescript: {
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
