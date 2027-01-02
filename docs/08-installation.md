# 08 · Installing Raqim

For an organization or developer who wants to run their own copy. The licence (AGPL-3.0) allows this; whoever offers a changed version as a service must offer its users the source code.

You need: Node.js 24 or newer, a [Supabase](https://supabase.com) project, and a place to run a Next.js site. This guide uses Vercel, whose free plan is for non-commercial use only; any server that runs Node.js also works.

## 1. Database

```
npm install
npx supabase login
npx supabase link --project-ref <your project>
npx supabase db push
```

This applies everything in `supabase/migrations`. In Supabase, under Authentication > URL Configuration, add the address of your site followed by `/auth/callback**` to the redirect URLs. Supabase's built-in email reaches only members of your Supabase organization; set up an email sender of your own before others sign up.

## 2. Website

Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in its three values. Use the publishable key, never the secret one.

```
npm run dev        # to try it, on http://localhost:3000
npm run build && npm start -w apps/web
```

On Vercel, import the repository with `apps/web` as root directory and set the same three variables. `/api/health` answers `"ok": true` when the site is configured and Supabase responds.

## 3. Climate values

The website shows climate values but does not fetch them. A small Python program does, once a week, with a database role that can read where sites are, write climate values, and do nothing else.

1. In the SQL editor of Supabase, let that role sign in. Choose a long random password and keep it out of files and chats:

   ```sql
   alter role raqim_worker with login password '…';
   ```

2. Take the connection string of the **session pooler** from the Connect page of your project, and replace the user `postgres` with `raqim_worker` (so that it reads `raqim_worker.<your project>`) and the password with the new one. A password may hold any sign; the program encodes those that mean something else in an address.
3. In your copy of the repository on GitHub, under Settings > Secrets and variables > Actions, add it as `CLIMATE_DATABASE_URL`.
4. Under Actions > Climate values, press "Run workflow". The first run reads every month since 1991 and takes longer; later ones fetch only what is new.

The program reads only Iraq from the rain files while all sites lie there, and the whole region otherwise, which takes longer. To keep it to Iraq, set the variable `CLIMATE_REGION` to `iraq`.

Instead of GitHub, any computer with Python can run `python -m climate`; see [services/worker](../services/worker/README.md).

**Before you publish the values:** NASA asks to be told when its data is passed on ([how](https://power.larc.nasa.gov/docs/referencing/)), and the [methods](04-climate-data.md) are still waiting for review by a climate specialist.

## 4. Phone app

`apps/mobile` is built with Expo and has settings of its own in `apps/mobile/.env.example`. It is not finished; the [roadmap](06-roadmap.md) tells its state.

## What has been tried

Steps 1 and 2 are how the staging site was made, except that its migrations were pasted into the SQL editor. Step 3 has run on an in-memory database in the tests, **not yet on a Supabase project or from GitHub**.
