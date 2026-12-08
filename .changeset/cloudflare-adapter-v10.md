---
"sv": major
---

breaking(sveltekit-adapter): the `cloudflare` adapter now installs `@sveltejs/adapter-cloudflare` v10 and no longer sets up Wrangler. Projects get no `wrangler.jsonc`, no `wrangler types` scripts, and preview runs with `vite preview`. The `cfTarget` option is removed because Cloudflare Pages is no longer supported, so use `sveltekit-adapter="adapter:cloudflare"`
