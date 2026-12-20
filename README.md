# InfoSec AI

InfoSec AI is a Hindi- and English-friendly AI chat and image-generation web app.

## Features
- AI chat through the OpenRouter API
- Image understanding for supported image inputs
- AI image generation through Cloudflare Workers AI
- Installable Progressive Web App (PWA)
- Password-protected website Admin Panel

## Admin Panel setup
1. Deploy the Worker using the checked-in `wrangler.jsonc`. Wrangler automatically provisions the `SITE_SETTINGS` KV namespace on deploy when supported by the installed Wrangler version.
2. In Cloudflare Dashboard, open Workers & Pages → select the `bugtan-ai` Worker → Settings → Variables and Secrets.
3. Add a Secret named `ADMIN_PASSWORD` with a strong value of at least 16 characters, then deploy.
4. Open `/admin.html` on the live website and sign in with that password.

The Admin Panel saves only public site settings (app name, tagline, description, welcome text, logo file path, and theme colors) to KV. Never store API keys, passwords, or personal information in these public settings. The admin password is not stored in the repository or browser storage.

The public site and Worker URL retain the existing Cloudflare project address while the product branding is InfoSec AI.
