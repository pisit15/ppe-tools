import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { '/api/permit/[...path]': ['./data/permit-templates/*.pdf', './public/fonts/NotoSansThai.ttf'], '/api/ppe/requests': ['./public/fonts/NotoSansThai.ttf'] },
  // The PPE dashboard and the stock page became one page; old links keep their company.
  redirects: async () => [{ source: '/ppe/inventory', destination: '/ppe', permanent: false }],
};

export default nextConfig;
