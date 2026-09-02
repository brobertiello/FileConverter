# Stage 1: build. devDependencies are needed here (tsc, vite, tailwind).
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: serve the static bundle. The container listens on 3000; the droplet's host nginx
# terminates TLS and proxies convert.brobertiello.com to this port (see deploy/nginx/).
FROM nginx:stable-alpine

RUN rm /etc/nginx/conf.d/default.conf
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/isolation-headers.conf /etc/nginx/includes/isolation-headers.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 3000

CMD ["nginx", "-g", "daemon off;"]
