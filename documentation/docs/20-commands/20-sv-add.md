---
title: sv add
---

`sv add` updates an existing project with new functionality.

## Usage

```sh
npx sv add
```

```sh
npx sv add [add-ons]
```

You can select multiple space-separated add-ons from [the list below](#Official-add-ons), or you can use the interactive prompt.

After every successful run. `sv add` will run the repo's (or monorepo's) `format` or `fmt` script when one exists.

## Options

### `-C`, `--cwd`

Path to the root of your Svelte(Kit) project.

### `--no-git-check`

Do not warn about uncommitted changes.

### `--no-download-check`

Do not warn about downloads from community add-ons.

> [!NOTE]
> Svelte maintainers have not reviewed community add-ons for malicious code! Use at your discretion.

### `--update-catalogs`

Allow add-ons to update shared pnpm, Yarn or Bun catalog entries without prompting. By default, `sv add` shows the proposed changes and asks for confirmation before writing them. All workspace packages using those entries will get the new versions. Declining does not undo other files the add-on has already edited.

### `--install <package-manager>`

Installs dependencies with a specified package manager:

- `npm`
- `pnpm`
- `yarn`
- `bun`
- `deno`

### `--package-manager <package-manager>`

Uses a specified package manager without prompting. Same values as `--install`. Combine with `--no-install` to set up the project for it without installing.

### `--no-install`

Do not prompt to install dependencies.

## Official add-ons

Official add-ons are developed and maintained in the [Svelte CLI repository](https://github.com/sveltejs/cli) by the Svelte team, and have been vetted for both quality and safety. The set is intentionally small — it covers widely used, best-in-class integrations, while everything else is published as a [community add-on](#Community-add-ons). Each add-on's page describes what it sets up and the options available for it.

- [AI tools](ai-tools) (`ai-tools`)
- [Better Auth](better-auth) (`better-auth`)
- [DevTools](devtools) (`devtools`)
- [Drizzle](drizzle) (`drizzle`)
- [Enhanced images](enhanced-img) (`enhanced-img`)
- [ESLint](eslint) (`eslint`)
- [mdsvex](mdsvex) (`mdsvex`)
- [Paraglide JS](paraglide) (`paraglide`)
- [Playwright](playwright) (`playwright`)
- [Prettier](prettier) (`prettier`)
- [Storybook](storybook) (`storybook`)
- [SvelteKit adapter](sveltekit-adapter) (`sveltekit-adapter`)
- [Tailwind CSS](tailwind) (`tailwindcss`)
- [Vitest](vitest) (`vitest`)

## Community add-ons

> [!NOTE]
> Svelte maintainers have not reviewed community add-ons for malicious code!

Community add-ons are npm packages published by the community. Look out for add-ons from your favourite libraries and tools. Many developers are building `sv` add-ons to make their integrations a one-liner. You can find them on [npmx](https://www.npmx.dev/search?q=keyword:sv-add) by searching for the keyword: `sv-add`.

To search from your project, run `npx sv add` without arguments. Use the arrow keys to highlight `[community]`, press Space to select it, then press Enter. Type part of a package name or description to filter the list. Check the package and version before confirming a download.

```sh
# Install a community add-on
npx sv add my-addon

# Also works with org names
npx sv add @supacool/sv

# As a shorthand, packages named `sv` can be omitted
npx sv add @supacool

# Use a local add-on (for development or internal use)
npx sv add file:../path/to/my-addon

# Mix and match official and community add-ons
npx sv add eslint @supacool

# Also works when creating a new project directly
npx sv create --add eslint @supacool
```

> [!NOTE]
> On Windows PowerShell, `@` is a special character that should be escaped with single quotes. For example: `npx sv add '@supacool'`.

Want to create your own? Check the [Add-on Docs](community).
