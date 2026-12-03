import os from "node:os";

// Next.js 16 memblokir (403) file /_next/* di mode dev bila diakses dari alamat selain localhost,
// termasuk HP lewat IP LAN -> halaman di HP tidak bisa aktif. Izinkan alamat LAN laptop ini.
const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => i.address);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: [
    ...new Set([
      ...lan,
      "192.168.*.*",
      "10.*.*.*",
      "172.*.*.*",
      "*.local",
      ...(process.env.ALLOWED_DEV_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) ?? []),
    ]),
  ],
};
export default nextConfig;
