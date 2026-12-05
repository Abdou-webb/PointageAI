import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isProd = process.env.NODE_ENV === "production";

// script-src 'unsafe-inline' : Next injecte ses scripts d'hydratation sans nonce ici
const csp = [
  "default-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  // le lint tourne à la racine du monorepo (pnpm lint), inutile de le refaire au build
  eslint: { ignoreDuringBuilds: true },
  transpilePackages: [
    "@pointage/db",
    "@pointage/excel",
    "@pointage/rules",
    "@pointage/shared",
    "@pointage/storage",
  ],
  serverExternalPackages: ["@node-rs/argon2", "pg-boss", "pg", "pino", "exceljs", "xlsx", "@prisma/client"],
  experimental: {
    serverActions: { bodySizeLimit: "5mb" }, // import CSV des employés
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          ...(isProd
            ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
            : []),
        ],
      },
    ];
  },
};

export default withNextIntl(config);
