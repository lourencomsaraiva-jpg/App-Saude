import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["fit-file-parser"],
  experimental: {
    serverActions: { bodySizeLimit: "8mb" },
    // separadores guardados no telemóvel: a barra de baixo pré-carrega-os por inteiro (prefetch={true})
    // e mudar de separador é instantâneo durante 2 min; gravar algo (server actions) invalida a cache.
    staleTimes: { dynamic: 60, static: 120 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
