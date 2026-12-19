import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png", "robots.txt"],
      manifest: {
        id: "/",
        name: "JanpengKaraoke",
        short_name: "JanpengKaraoke",
        description:
          "Local-first karaoke queue console: QR song requests, 10 independent stages and a live queue for every table.",
        lang: "th",
        dir: "ltr",
        theme_color: "#0c0914",
        background_color: "#0c0914",
        display: "standalone",
        display_override: ["standalone", "minimal-ui"],
        orientation: "any",
        start_url: "/?source=pwa",
        scope: "/",
        categories: ["music", "entertainment", "utilities"],
        prefer_related_applications: false,
        icons: [
          { src: "/icons/pwa-48.png", sizes: "48x48", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-72.png", sizes: "72x72", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-96.png", sizes: "96x96", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-128.png", sizes: "128x128", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-144.png", sizes: "144x144", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-152.png", sizes: "152x152", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-384.png", sizes: "384x384", type: "image/png", purpose: "any" },
          { src: "/icons/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [
          { name: "เวที (Stage)", short_name: "เวที", url: "/", icons: [{ src: "/icons/pwa-96.png", sizes: "96x96" }] },
          { name: "คิวเพลง (Queue)", short_name: "คิว", url: "/queue", icons: [{ src: "/icons/pwa-96.png", sizes: "96x96" }] },
          { name: "กลุ่ม & QR (Tables)", short_name: "QR", url: "/groups", icons: [{ src: "/icons/pwa-96.png", sizes: "96x96" }] },
          { name: "ตั้งค่า (Settings)", short_name: "ตั้งค่า", url: "/settings", icons: [{ src: "/icons/pwa-96.png", sizes: "96x96" }] },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff,woff2,webmanifest}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/yt-"),
            handler: "NetworkFirst",
            options: {
              cacheName: "janpeng-yt-api",
              networkTimeoutSeconds: 8,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 60, maxAgeSeconds: 3600 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname === "/api/qr",
            handler: "CacheFirst",
            options: {
              cacheName: "janpeng-qr-png",
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 30, maxAgeSeconds: 86400 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
            handler: "NetworkOnly",
            options: { cacheName: "janpeng-api-bypass" },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: true },
      "/ws": { target: "ws://localhost:8787", ws: true },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
