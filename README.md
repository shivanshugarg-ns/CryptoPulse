# CryptoPulse

Crypto watchlist and price-alert dashboard backed by CoinGecko. Ships as a dockerized stack with FastAPI + Postgres + React (Vite) behind Nginx.

## Features
- Discover: trending coins and search (CoinGecko).
- Watchlist: add/remove coins (stored in Postgres).
- Prices: USD price + 24h change on refresh.
- Alerts: “above/below” price triggers, marked as TRIGGERED once crossed.
- Clean two-column dashboard (Discover | Watchlist), with filters and sorting.

## Stack
- Frontend: React 18 (Vite), served by Nginx.
- Backend: FastAPI, SQLAlchemy, httpx.
- Database: Postgres 16.
- Proxy: Nginx.
- Orchestration: Docker Compose.

## Prerequisites
- Docker + Docker Compose plugin installed.
- Ports 8080 (or 80/443 if you expose differently) available.
- Internet access to CoinGecko API.

## Quickstart (local, Docker)
Prereq: Docker Desktop running. From the `app/` folder:

```bash
cd app
docker compose up -d --build
```

Open:
- UI: http://localhost:8080
- Health: http://localhost:8080/api/health

Stop:
```bash
docker compose down
```

Reset DB (destructive):
```bash
docker compose down -v
```

Rebuild after code changes:
```bash
docker compose up -d --build
```

Logs (all services):
```bash
docker compose logs -f
```

## Environment
`.env.example` shows defaults. Copy to `.env` if needed.
- POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB / POSTGRES_HOST / POSTGRES_PORT
- DATABASE_URL (SQLAlchemy)
- COINGECKO_BASE_URL (default: https://api.coingecko.com/api/v3)
- CORS_ORIGINS (default: http://localhost:8080,http://127.0.0.1:8080)

## Stopping / Shutting down Docker
- Stop services, keep DB volume:
  ```bash
  docker compose down
  ```
- Stop and delete DB data (factory reset):
  ```bash
  docker compose down -v
  ```

## API (key endpoints)
- GET `/api/health`
- GET `/api/coins/trending`
- GET `/api/coins/search?q=...`
- GET `/api/watchlist` (returns watchlist + market data + alerts, marks alerts triggered when crossed)
- POST `/api/watchlist` `{ coin_id }`
- DELETE `/api/watchlist/{item_id}`
- POST `/api/watchlist/{item_id}/alerts` `{ direction: "above"|"below", target_price_usd }`
- DELETE `/api/alerts/{alert_id}`

## Rate limits (CoinGecko)
CoinGecko free tier can return 429 if refreshed too often. Backend now converts that to 503 with a clear message:
- “Price provider is rate limiting requests. Please try again in a minute.”
Avoid spamming refresh/add; wait ~30–60s between calls.

## Troubleshooting
- Docker daemon not running: start Docker Desktop, then `docker ps` should work.
- Port 8080 in use: stop whatever is on 8080 or change the published port in `docker-compose.yml`.
- DB reset: `docker compose down -v`.
- Network / 429 errors: wait and retry; CoinGecko free tier is strict.

## Deployment options
- **Single VM with Docker/Compose (fastest)**  
  - Set your `.env` and run `docker compose up -d --build` on the VM.  
  - Put a firewall / security group to expose only port 80/443.  
  - Add HTTPS via a reverse proxy or terminate TLS at a load balancer.

- **Render / Railway / Fly.io (Docker)**  
  - Use the repo’s Dockerfiles and `docker-compose.yml` as reference.  
  - Some platforms don’t run multi-container compose directly; split into services (frontend, backend, db, nginx) or use a single Dockerfile that builds frontend assets and serves via Nginx with the backend proxied.

- **Kubernetes**  
  - Create deployments/services for backend, frontend (static), nginx (or combine frontend+nginx), and Postgres as a stateful set.  
  - Ingress for 80/443. Use secrets for env.

- **Alternative (no Docker)**  
  - Postgres managed DB; run FastAPI (uvicorn/gunicorn) + serve built Vite assets via Nginx. Ensure CORS/proxy for `/api`.

Minimum friction recommendation: a single small VM (e.g., Lightsail / EC2 t4g.small / Droplet) with Docker + docker-compose; add a free Let’s Encrypt cert via Caddy or Nginx.

## Deploy: single VM with Docker/Compose (example flow)
1) Provision a small VM (e.g., 2 vCPU/4GB) and open ports 22 (SSH) + 80/443.  
2) Install Docker + Compose plugin.  
3) Copy this repo (or git clone) to the VM.  
4) In `app/`, create `.env` (copy from `.env.example` and set passwords).  
5) Run:
   ```bash
   docker compose up -d --build
   ```
6) Test on the VM:
   ```bash
   curl http://localhost:8080/api/health
   ```
7) Point your domain to the VM IP. Add HTTPS via Nginx/Caddy/Certbot or a cloud load balancer.

## Common commands (cheatsheet)
- Start / rebuild: `docker compose up -d --build`
- Stop (keep data): `docker compose down`
- Stop + wipe data: `docker compose down -v`
- Logs: `docker compose logs -f`
- Service status: `docker compose ps`
