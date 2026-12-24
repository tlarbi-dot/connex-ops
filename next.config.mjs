// Uploads may be up to 20 MB per file (also set on the storage bucket); the rest is form overhead.
/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '22mb' }, proxyClientMaxBodySize: '22mb' },
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
};
export default nextConfig;
