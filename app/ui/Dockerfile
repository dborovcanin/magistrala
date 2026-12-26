# Copyright (c) Abstract Machines
# SPDX-License-Identifier: Apache-2.0

# The files are the same on every platform, so build them on this one.
FROM --platform=$BUILDPLATFORM node:24-alpine AS builder
WORKDIR /ui
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.html' \) -exec gzip -9 -k {} +

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /ui/dist /usr/share/nginx/html
