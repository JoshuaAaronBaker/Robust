/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  distDir: process.env.NEXT_DIST_DIR || '.next',
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
  outputFileTracingIncludes: { '/*': ['./public/branding/rave-logo.png'] },
};
export default nextConfig;
