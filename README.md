# InfoSec AI

InfoSec AI is a Hindi- and English-friendly AI chat and image-generation web app.

## Features
- AI chat through the OpenRouter API
- Image understanding for supported image inputs
- AI image generation through Cloudflare Workers AI
- Installable Progressive Web App (PWA)
- Password-protected website Admin Panel

## Admin Panel setup
1. Deploy the Worker using the checked-in `wrangler.jsonc`. Create a Cloudflare KV namespace for `SITE_SETTINGS` and add its actual namespace ID to the `kv_namespaces` entry in `wrangler.jsonc` before deploying.
2. In Cloudflare Dashboard, open Workers & Pages → select the `infosec-ai` Worker → Settings → Variables and Secrets.
3. Add a Secret named `ADMIN_PASSWORD` with a strong value of at least 16 characters, then deploy.
4. Open `/admin.html` on the live website and sign in with that password.

The Admin Panel saves only public site settings (app name, tagline, description, welcome text, logo file path, and theme colors) to KV. Never store API keys, passwords, or personal information in these public settings. The admin password is not stored in the repository or browser storage.

The Worker is configured as `infosec-ai`. After it is successfully deployed and the `workers.dev` subdomain is enabled, its expected address is `https://infosec-ai.dhakarbhanu777.workers.dev/`.
