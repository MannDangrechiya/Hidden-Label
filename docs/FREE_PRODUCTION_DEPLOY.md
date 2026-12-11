# The Hidden Label — Free-Tier High-Concurrency Deployment Guide

This guide deploys **The Hidden Label** on **100% free-tier infrastructure** optimized for **maximum concurrent active users** with zero cold-start sleep on the backend.

## Architecture

| Component | Free Provider | Capacity / Why |
|---|---|---|
| **Storefront** (`apps/storefront`) | **Vercel (Hobby Free)** | Global Edge CDN, 100 GB bandwidth/mo, ISR caching |
| **Admin** (`apps/admin`) | **Vercel (Hobby Free)** | Isolated deployment, automatic HTTPS |
| **Backend + PostgreSQL 18 + Redis 7 + Caddy HTTPS** | **Oracle Cloud Always Free (OCI)** | Up to **4 ARM OCPUs + 24 GB RAM + 200 GB storage**, never sleeps |
| **Product Media / Uploads** | **Cloudflare R2 (Free)** | 10 GB storage/mo + **0 egress fees** |
| **Email** | **Resend (Free)** | 3,000 emails/mo (100/day) |

---

## Step 1: Provision Free Accounts & DNS

1. **Oracle Cloud (OCI):** Create an Always Free account (choose Mumbai/Hyderabad region for lowest India latency).
   - Launch an **Ubuntu 24.04** VM using shape **VM.Standard.A1.Flex** (4 OCPUs, 24 GB RAM).
   - In OCI **Virtual Cloud Network → Security List**, open **TCP ports `80` and `443`** from `0.0.0.0/0`.
   - Also open ports `80` and `443` in Ubuntu firewall (`sudo ufw allow 80,443/tcp`).
2. **Cloudflare DNS & R2:**
   - Point `api.yourdomain.com` (`A` record) to your Oracle Cloud VM public IP (**DNS only / grey cloud** initially so Caddy can issue the Let's Encrypt TLS certificate, then you can enable Cloudflare proxy).
   - Create an R2 bucket and API token for `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and a public custom domain (`https://cdn.yourdomain.com`).
3. **Vercel:** Connect your GitHub repo (`MannDangrechiya/Hidden-Label`).

---

## Step 2: Deploy Backend + DB + Redis on Oracle Cloud

SSH into your Oracle Cloud VM and install Docker + Docker Compose:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker

git clone https://github.com/MannDangrechiya/Hidden-Label.git
cd Hidden-Label
```

Generate strong production secrets:

```bash
node scripts/generate-prod-secrets.mjs
```

Create `.env.production` (root) and `apps/backend/.env.production` from their `.env.production.example` templates, pasting in the generated secrets, `BACKEND_DOMAIN=api.yourdomain.com`, `STOREFRONT_ORIGIN=https://yourdomain.com`, `ADMIN_ORIGIN=https://admin.yourdomain.com`, and your live Razorpay/R2/Resend keys.

> **Important:** `apps/backend/src/lib/env-guard.ts` blocks startup in `NODE_ENV=production` if `OTP_DEV_ECHO=true`, `rzp_test_*` keys are used, or secrets are `< 32` characters.

Start PostgreSQL, Redis, Backend, and Caddy HTTPS:

```bash
docker compose -f deploy/docker-compose.oci-backend.yml --env-file .env.production up -d --build
```

Run database migrations, then the one-time production bootstrap. (`seed.ts` is the demo seed — it
refuses to run in production, so do **not** use it here.) The bootstrap creates the INR region, GST
tax setup, sales channel, storefront publishable key, stock location, shipping options and your first
admin owner — no demo products or customers. Choose your own admin password (12+ characters) and do
not save it in any file:

```bash
docker compose -f deploy/docker-compose.oci-backend.yml exec backend pnpm --filter @thl/backend exec medusa db:migrate
docker compose -f deploy/docker-compose.oci-backend.yml exec \
  -e BOOTSTRAP_ADMIN_EMAIL=owner@yourdomain.com -e BOOTSTRAP_ADMIN_PASSWORD='<your-strong-password>' \
  backend pnpm --filter @thl/backend exec medusa exec ./src/scripts/bootstrap-production.ts
docker compose -f deploy/docker-compose.oci-backend.yml exec backend pnpm --filter @thl/backend exec medusa exec ./src/scripts/setup-payments.ts
```

The bootstrap prints `MEDUSA_PUBLISHABLE_KEY=pk_...` — copy it into the storefront and admin env
(Step 3). It is safe to re-run. Then add your real products, brands and policy pages in the admin.

> **Media uploads:** production requires Cloudflare R2 (or any S3-compatible bucket). The backend
> refuses to start without `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
> and an https `S3_PUBLIC_BASE_URL`. For R2 use `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
> and `S3_REGION=auto`. Without this, uploaded product images would get `localhost` URLs.

Verify health: `curl https://api.yourdomain.com/healthz`

---

## Step 3: Deploy Storefront & Admin on Vercel

Create **two** Vercel projects from the same GitHub repository:

1. **Storefront Project:**
   - **Root Directory:** `apps/storefront` (uses `apps/storefront/vercel.json`)
   - **Environment Variables:** Copy from `apps/storefront/.env.production.example`, setting:
     - `MEDUSA_URL=https://api.yourdomain.com`
     - `NEXT_PUBLIC_MEDUSA_URL=https://api.yourdomain.com`
     - `MEDUSA_PUBLISHABLE_KEY` / `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` (from Step 2 seed/admin)
     - `NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_live_...`
     - `S3_PUBLIC_BASE_URL=https://cdn.yourdomain.com`
     - `NEXT_PUBLIC_SITE_URL=https://yourdomain.com`
     - `NEXT_PUBLIC_ALLOW_INDEXING=true` (production only — this is what lets Google index the site; leave it unset on previews)
     - `NEXT_PUBLIC_IMAGE_HOSTS=cdn.yourdomain.com,yourdomain.com,api.yourdomain.com`

2. **Admin Project:**
   - **Root Directory:** `apps/admin` (uses `apps/admin/vercel.json`)
   - **Environment Variables:** Copy from `apps/admin/.env.production.example`, setting:
     - `BACKEND_URL=https://api.yourdomain.com`
     - `NEXT_PUBLIC_MEDUSA_BACKEND_URL=https://api.yourdomain.com`
     - `NEXT_PUBLIC_ADMIN_URL=https://admin.yourdomain.com`

---

## Step 4: Final Live Verification

- Register `https://api.yourdomain.com/webhooks/razorpay` (and Shiprocket webhook) in their respective dashboards.
- Fill in statutory business details (`BUSINESS_GSTIN`, `BUSINESS_CIN`, support/grievance contacts) before taking real orders.
- Complete a live ₹1 end-to-end checkout test to verify payment capture, webhook delivery, and Resend order confirmation email.
