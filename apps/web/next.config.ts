import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The design review should show the app, not the framework's overlay.
  devIndicators: false,
  agentRules: false
};

export default nextConfig;
