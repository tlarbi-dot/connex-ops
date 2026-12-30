// Uploads may be up to 20 MB per file (also set on the storage bucket); the rest is form overhead.
/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '22mb' }, proxyClientMaxBodySize: '22mb' },
  turbopack: { root: import.meta.dirname },
  // The fonts of the printed waybill are read from disk.
  outputFileTracingIncludes: { '/waybill-pdf': ['./node_modules/pdfjs-dist/standard_fonts/LiberationSans-{Regular,Bold,Italic}.ttf', './node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed{,-Bold}.ttf'] },
  poweredByHeader: false,
  // No other website may show the app inside its own page, and browsers must not guess file types.
  headers: async () => [{ source: '/:path*', headers: [
    { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
  ] }],
};
export default nextConfig;
