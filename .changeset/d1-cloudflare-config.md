---
"sv": patch
---

fix(better-auth): with Cloudflare D1, the `DB` binding is declared in `cloudflare.config.ts` and `cf` is installed, as `@sveltejs/adapter-cloudflare` v10 no longer reads Wrangler config. The drizzle next steps now suggest `cf d1 create`
