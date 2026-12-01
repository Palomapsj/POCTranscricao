# Produção: gera o build do Vite e serve com o Caddy, que também faz o HTTPS automático
# (Let's Encrypt) e repassa /api para a API .NET. Microfone no navegador só funciona em HTTPS.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# VITE_API_URL vazio = mesma origem: o front chama /api e o Caddy repassa para a API.
ENV VITE_API_URL=""
RUN npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
