# Deployment

This repo deploys itself: GitHub Actions builds a Docker image, pushes it to the repo's GitHub
Container Registry, and updates the droplet over SSH. Nothing here depends on the current
brobertiello.com site or its GitLab pipeline. The two only share the droplet, so host ports must
not collide until that site is retired.

## Topology

```
browser ──TLS──▶ host nginx (Let's Encrypt) ──▶ 127.0.0.1:3003 ──▶ container nginx :3000 (dist/ + COOP/COEP/CSP)
```

| Environment | Branch    | Domain                           | Host port | Droplet dir               | Image tag          |
| ----------- | --------- | -------------------------------- | --------- | ------------------------- | ------------------ |
| production  | `main`    | convert.brobertiello.com         | 3003      | `~/sites/convert`         | `production-<sha>` |
| staging     | `staging` | staging.convert.brobertiello.com | 3013      | `~/sites/convert-staging` | `staging-<sha>`    |

Ports 3000–3002 and 3010–3012 are taken by the current site's containers, and `app.` is taken as
a subdomain; `convert.` on 3003/3013 avoids both. Images are `ghcr.io/<owner>/<repo>:<tag>`.

The isolation headers live in the **container's** nginx (`nginx/isolation-headers.conf`) so they
ship with the image and can be tested locally. The host nginx only terminates TLS and proxies;
its server block must not use `add_header`, or nginx would replace ours.

## Pipeline (`.github/workflows/ci-cd.yml`)

| Job      | Runs on                     | Does                                                                                                                  |
| -------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `check`  | every push and pull request | `npm ci`, lint, typecheck, unit tests, build                                                                          |
| `e2e`    | every push and pull request | Playwright smoke tests in Chromium against the production build                                                       |
| `build`  | `main` and `staging` only   | Docker image → GHCR, tagged `<environment>-<sha>` and `<environment>-latest`                                          |
| `deploy` | after `build`               | copies the compose file, pulls, `docker compose up -d`, installs the host nginx site file, reloads, curls the headers |

Registry auth uses the job's own `GITHUB_TOKEN` on both the runner and the droplet, and logs out
afterwards, so no long-lived registry credential lives on the server.

Repository secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`. GitHub creates the
`production` and `staging` environments on first use; add required reviewers there later if
production deploys should need a click.

The `build` and `deploy` jobs are switched off until the repository variable `DEPLOY_ENABLED`
(Settings → Secrets and variables → Actions → Variables) is `true`. Until then, pushes to `main`
and `staging` only run `check` and `e2e`, so the repo stays green before the droplet is ready.

## One-time droplet setup

Everything below is idempotent and independent of the old site's setup. Skip steps that already hold.

1. **Deploy user** in the `docker` group, with passwordless sudo for exactly the nginx commands the
   workflow runs:

   ```bash
   sudo usermod -aG docker deploy
   echo 'deploy ALL=(ALL) NOPASSWD: /bin/cp, /bin/ln, /usr/sbin/nginx, /usr/bin/systemctl reload nginx' | sudo tee /etc/sudoers.d/deploy-nginx
   sudo chmod 440 /etc/sudoers.d/deploy-nginx
   ```

2. **SSH key.** Generate a dedicated key pair locally (`ssh-keygen -t ed25519 -C github-deploy-convert`),
   append the public key to the deploy user's `~/.ssh/authorized_keys`, and paste the private key
   into the `DEPLOY_SSH_KEY` secret. Never reuse a personal key.
3. **DNS.** `A`/`AAAA` records for `convert` and `staging.convert` pointing at the droplet.
4. **Certificate.** The host configs reference `/etc/letsencrypt/live/convert.brobertiello.com/`,
   and `nginx -t` fails if that path is missing, so issue the cert before the first deploy:

   ```bash
   # temporary HTTP-only block so certbot's nginx plugin has something to match
   sudo tee /etc/nginx/sites-available/convert.brobertiello.com >/dev/null <<'EOF'
   server {
       listen 80;
       listen [::]:80;
       server_name convert.brobertiello.com staging.convert.brobertiello.com;
       root /var/www/html;
   }
   EOF
   sudo ln -sf /etc/nginx/sites-available/convert.brobertiello.com /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d convert.brobertiello.com -d staging.convert.brobertiello.com
   ```

   The first deploy overwrites that temporary file with the real one from `deploy/nginx/`.

5. **First deploy.** Add the three secrets, set the repository variable `DEPLOY_ENABLED` to
   `true`, then push to `staging`. The workflow's last step curls the site and fails if the
   `Cross-Origin-Embedder-Policy` header is missing. Then open it: the trust line should read
   "multithreaded", which means `crossOriginIsolated === true`.

## Rollback

Every image is tagged with its commit SHA. Re-run the `deploy` job of an earlier workflow run, or
on the droplet:

```bash
cd ~/sites/convert && IMAGE=ghcr.io/<owner>/<repo> IMAGE_TAG=production-<sha> docker compose up -d
```

## Local production-like run

```bash
docker compose up --build
```

Then open http://localhost:3000 and check the response headers in DevTools. This is the fastest
way to confirm a CSP change before it reaches the droplet.

## Future: one droplet, many repos

The plan is a new brobertiello.com with each subdomain in its own GitHub repo, all hosted on the
same droplet. The pattern above already fits that (each repo owns its container, port, directory,
and workflow), but two things are shared state that every repo would have to touch: the host
nginx site files and the certificates. The clean way to remove that coupling is a single edge
proxy container on the droplet that owns ports 80/443 and TLS, with sites discovered by labels:

- **Caddy** (simplest, automatic HTTPS) or **Traefik** (labels, dashboards) runs once, from its own
  small "platform" repo, attached to a shared Docker network (`edge`).
- Each site's compose file joins `edge`, drops its `ports:` mapping, and adds two or three labels
  (`host = convert.brobertiello.com`, `port = 3000`). No host nginx, no certbot, no sudo.
- Response headers stay in each site's container, so this repo's isolation headers are untouched.

Migrating this repo then means: delete `deploy/nginx/` and the nginx step in the workflow, add the
network and labels to the two compose files. Everything else stays. Until the new site exists,
the per-site host nginx file is the pragmatic choice because it works with the droplet as it is.

## Go-live checklist (what is left after phase 5)

Everything in the repository is ready: the image builds from the Dockerfile, the container nginx
serves the isolation headers plus `no-cache` for `index.html`, `sw.js` and the manifest, the host
nginx configs in `deploy/nginx/` proxy both names, and the workflow builds, pushes and deploys on
`main` and `staging`. The remaining steps need the droplet and the GitHub settings:

1. On the droplet: create the deploy user (docker group, the nginx sudoers rule from above) and an
   SSH key pair whose public half goes into its `authorized_keys`.
2. DNS: `A`/`AAAA` records for `convert` and `staging.convert` pointing at the droplet.
3. Certificate: `sudo certbot --nginx -d convert.brobertiello.com -d staging.convert.brobertiello.com`
   (one certificate covers both; the host configs expect that path).
4. GitHub → Settings → Secrets and variables → Actions: secrets `DEPLOY_HOST`, `DEPLOY_USER`,
   `DEPLOY_SSH_KEY`; variable `DEPLOY_ENABLED=true`.
5. `git push origin main:staging` and watch the run: build → deploy → the header smoke check.
6. In a browser: the Capabilities modal's WebAssembly tile says "Multithreaded" and it reports cross-origin
   isolation, a HEIC converts, and after one visit the site loads with the network off.
7. Merge to `main` (or push) for production.

Rollback: re-run the last green deploy from the Actions tab, or on the droplet
`IMAGE_TAG=<previous> docker compose up -d` in the site directory.
