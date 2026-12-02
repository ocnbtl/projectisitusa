import type { NextConfig } from "next";

import researchDataDelivery from "./src/data/research/research-data-delivery.json";
import { validateResearchDataDelivery } from "./src/lib/research/research-data-delivery";

const isDevelopment = process.env.NODE_ENV !== "production";
const legacyResearchProjectionOrigin = process.env.VERCEL === "1"
  ? "https://raw.githubusercontent.com/ocnbtl/projectisitusa/main/public/generated/research"
  : null;

const validatedResearchDataDelivery = validateResearchDataDelivery(researchDataDelivery);

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      `script-src 'self' 'unsafe-inline' https://us-assets.i.posthog.com https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com https://checkout.stripe.com${isDevelopment ? " 'unsafe-eval'" : ""}`,
      "worker-src 'self' blob: data:",
      "frame-src 'self' https://challenges.cloudflare.com https://js.stripe.com https://*.js.stripe.com https://checkout.stripe.com https://hooks.stripe.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://upload.wikimedia.org https://thumb.wikimedia.org https://inaturalist-open-data.s3.amazonaws.com/photos/ https://*.stripe.com https://cnbcqzecxydgpeejeegy.supabase.co",
      "font-src 'self' data:",
      `connect-src 'self' https://o4510917263032320.ingest.us.sentry.io https://cnbcqzecxydgpeejeegy.supabase.co https://us.i.posthog.com https://us-assets.i.posthog.com https://data.isitusa.com https://challenges.cloudflare.com https://api.stripe.com https://checkout.stripe.com${isDevelopment ? " ws: http: https:" : ""}`,
      "manifest-src 'self'",
      "upgrade-insecure-requests",
    ].join("; "),
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  typedRoutes: true,
  typescript: { tsconfigPath: "tsconfig.app.json" },
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: true,
  },
  async rewrites() {
    const rewrites = [];
    if (legacyResearchProjectionOrigin) {
      rewrites.push({
        source: "/generated/research/:path*",
        destination: `${legacyResearchProjectionOrigin}/:path*`,
      });
    }
    if (validatedResearchDataDelivery.mode === "r2") {
      rewrites.push({
        source: "/research-data/:path*",
        destination: `${validatedResearchDataDelivery.r2.origin}/:path*`,
      });
    }
    return rewrites;
  },
  async headers() {
    if (isDevelopment) {
      return [];
    }

    return [
      { source: "/brand/v3/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/favicon.ico", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      { source: "/site.webmanifest", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      { source: "/isitusa-logo.png", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      { source: "/research-snapshots/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/optimized-species/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/measurement/ga4.html",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'none'",
              "frame-ancestors 'self'",
              "base-uri 'none'",
              "form-action 'none'",
              "script-src 'self' https://www.googletagmanager.com",
              "connect-src https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com",
              "img-src https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com",
            ].join("; "),
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "upload.wikimedia.org",
      },
      {
        protocol: "https",
        hostname: "thumb.wikimedia.org",
        pathname: "/wikipedia/commons/thumb/**",
      },
      {
        protocol: "https",
        hostname: "inaturalist-open-data.s3.amazonaws.com",
        pathname: "/photos/**",
      },
    ],
  },
  outputFileTracingRoot: process.cwd(),
  outputFileTracingExcludes: { "/*": ["./public/research-snapshots/**"] },
};

export default nextConfig;
