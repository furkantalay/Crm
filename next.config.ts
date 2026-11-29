import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dekont yükleme (fotoğraf/PDF, en çok 10 MB)
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
};

export default nextConfig;
