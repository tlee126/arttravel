import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    qualities: [75, 90],
    localPatterns: [
      { pathname: "/**", search: "" },
      { pathname: "/banners/train-window-frame.webp", search: "?v=20261119-133126-2400x600" },
      { pathname: "/banners/landscapes/hai-van-lang-co.webp", search: "?v=20261119-144106-webp" },
      { pathname: "/banners/landscapes/mu-cang-chai.webp", search: "?v=20261119-142711-webp" },
      { pathname: "/banners/landscapes/ha-giang-ma-pi-leng.webp", search: "?v=20261119-142916-webp" },
      { pathname: "/banners/landscapes/ban-gioc-cao-bang.webp", search: "?v=20261119-143113-webp" },
      { pathname: "/banners/landscapes/ha-long-bay.webp", search: "?v=20261119-144355-webp" },
    ],
  },
  experimental: {
    serverActions: {
      // Six maximum-size images (cover + five gallery items) plus multipart overhead.
      bodySizeLimit: "32mb",
    },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "globals.css": {
        condition: { not: "foreign" },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
