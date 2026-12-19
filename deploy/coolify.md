# Deploy on Coolify (Dockerfile)

This repo ships a `Dockerfile` so it can run as a single container on Coolify with WebSocket support.

1. Create an **Application** from the public Git repository `https://github.com/gamemysterio/janpengkaraoke`, branch `main`, Build Pack **Dockerfile**.
2. Set the exposed port to **8787** and the health check path to **`/api/health`**.
3. Add a domain such as `karaoke.45-136-236-132.sslip.io` and enable HTTPS (Let's Encrypt via Coolify's proxy).
4. Optional environment variables:
   - `PORT=8787` (default)
   - `HOST=0.0.0.0` (default)
   - `ALLOWED_ORIGINS=https://your-domain.example` (empty allows every origin)
   - `LOG_LEVEL=info`
5. No volume or database is required. Host state lives in the host browser's `localStorage`; the relay is in-memory.
6. The proxy must forward WebSocket upgrades on `/ws`. Coolify's Traefik/nginx proxy does this automatically for HTTP applications.

Build the image locally with `docker build -t janpengkaraoke .` and run it with `docker run -p 8787:8787 janpengkaraoke` if you want to test the container first.
