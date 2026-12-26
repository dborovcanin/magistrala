// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { services } from "./dev/services.ts";

export default defineConfig({
  plugins: [react(), services()],
  // By number: in Studio's container "localhost" is only its IPv6 address,
  // where Studio does not look.
  server: { host: "127.0.0.1", port: Number(process.env.PORT ?? 5173), strictPort: true },
  build: { target: "es2023", assetsInlineLimit: 0 },
});
