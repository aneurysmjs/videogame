# Hosting

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

**Hosting** is **AWS Amplify Hosting**: the `videogame` app (`d24byiwzgxjifk`, us-east-1),
connected to this GitHub repository, at **https://videogame.jero.dev**. Firebase stays for sign-in
only (see Auth).

- **The domain** is the app's, for `main`: `videogame.jero.dev` and `www.videogame.jero.dev`.
  Its DNS is at name.com: both are CNAMEs to the app's CloudFront
  (`d117qtp3p4o72i.cloudfront.net`), and a third is the certificate's validation record, which
  has to stay there for the certificate to be renewed. All three, and the domain's status, come
  from `aws amplify get-domain-association --app-id d24byiwzgxjifk --domain-name <domain>`.
  It was verified on 2026-12-15. Until a domain is, it serves CloudFront's own certificate,
  which browsers refuse.
- **A merge deploys, the server first.** `main`'s site is built by the last job of the Game
  server run (`.github/workflows/play.yml`, [game-server.md](game-server.md)'s "Deploying"), from
  the merge's commit, once the droplet runs the server that commit builds: right after the
  comparison when the server did not change (most merges), after its deploy when it did, and not
  at all when a check, the image's push or the deploy failed. So the site is never ahead of the
  server, as it was whenever a deploy failed while Amplify built every push on its own. The job
  starts a `RELEASE` job of that commit, waits for it (about two minutes), and reads in its log
  which commit Amplify checked out. A run whose commit `main` has moved past builds nothing: the
  newer commit's run does. Amplify's auto-build is off for `main` once that job has built it: off
  is the last step of switching the job on, and on again the way back. With it on, Amplify also
  builds every push itself.

  ```sh
  aws amplify update-branch --app-id d24byiwzgxjifk --branch-name main --no-enable-auto-build
  aws amplify update-branch --app-id d24byiwzgxjifk --branch-name main --enable-auto-build
  ```

  The site is served at https://videogame.jero.dev and https://main.d24byiwzgxjifk.amplifyapp.com.
  Another branch is built once it is connected to the app, then on each push, at
  `https://<branch>.d24byiwzgxjifk.amplifyapp.com` (a `/` written `-`: `chore/amplify` is
  `chore-amplify`). There is no deploy script. Amplify only builds, and it publishes the commit it
  is given: the checks come before the merge, in the pre-push hook and in CI on the pull request
  ([commands.md](commands.md)), and when the server changed, in the Game server run before its
  deploy. To connect a branch, and to build one again:

  ```sh
  aws amplify create-branch --app-id d24byiwzgxjifk --branch-name <branch> --stage DEVELOPMENT --enable-auto-build
  aws amplify start-job --app-id d24byiwzgxjifk --branch-name <branch> --job-type RELEASE
  ```

- **The build is `amplify.yml`**, which wins over the console's build settings. On Amazon Linux
  2023, as a user with `sudo`: `libatomic` (Node 26 does not start without it), `.nvmrc`'s Node
  through nvm (without the image's default global packages, 45 s a build), the pnpm that
  `packageManager` pins through npm (Node 25 and later ship no corepack),
  `pnpm install --frozen-lockfile` (pnpm's store cached), then `pnpm build`; `dist/client` is
  served. About two minutes.
- **Its `VITE_*` are the app's environment variables**, never `.env.local`, which is not in git:
  each of `.env.example`'s that is set, and `VITE_API_URL` (`https://videogame-api.jero.dev`) for a
  site that calls the API. The code reads each `VITE_*` by name, never `import.meta.env` whole, so
  Vite writes into the bundle only the variables it reads; a variable set here and read by nothing
  stays out of the site. Set them in the console, or
  with `aws amplify update-app --environment-variables`, which replaces them all. Without them the
  build passes and nobody can sign in. A change shows at the next build.
- **A page is the shell, a file is a file.** The rewrite rule lives on the app, not in the repo
  (`aws amplify update-app --app-id d24byiwzgxjifk --custom-rules file://<file>`):

  ```json
  [{ "source": "</^[^.]+$/>", "target": "/index.html", "status": "200" }]
  ```

  A path with no dot gets the shell with a 200 (`/workbench`, `/workbench/`, `/no-such-page`,
  where the app's own 404 page shows, `src/routes/$.tsx`). A path with a dot is a file, or
  Amplify's 404, so a file missing under `/assets/` (one a page left open from before a deploy
  asks for) never comes back as the shell: on Firebase it once did, with a 200, and the game
  failed with a MIME error. It replaced Amplify's default rule (`/<*>` → `/index.html`,
  `404-200`), under which `/workbench` was a 301 to `/workbench/`, and that a 404. Don't take the
  rewrite example in Amplify's docs either: it lists the extensions to leave alone, without
  `.glb`, `.wav` or `.mp3`, so the game's models and sounds would be the shell. A client route
  with a dot in it would be a 404: don't make one.

- **The headers are `customHttp.yml`**, which wins over the console's. Amplify's CDN honours its
  `Cache-Control`, and each deploy clears the CDN's cache. `no-cache` on every page, so a deploy
  is picked up at once, and `public, max-age=31536000, immutable` on `/assets/*`, whose names
  change with their content. Both patterns match an asset, and `/assets/*`'s is the one sent.
- **Done when it held**: `chore/amplify` was connected and built (Node 26.15.0, pnpm 10.13.1). On
  its URL, `/`, `/workbench`, `/workbench/`, `/settings/account` and `/no-such-page` were the
  shell with a 200 and `no-cache`; a `.js`, a `.glb` and a `.wav` under `/assets/` came back as
  themselves, for a year and `immutable`; `/assets/no-such-file.js` was a 404 with no HTML; and
  the bundle carried the Firebase config. Sign-in was not tried there: that URL is not among
  Firebase's authorized domains (see Auth). On `https://videogame.jero.dev` it was, on
  2026-12-15: Google sign-in, a game, and the best on the exit screen.
- **The game server is not on Amplify.** It runs on the API's droplet, behind the API's nginx,
  at `wss://videogame-api.jero.dev/play`, and its own workflow deploys it: see
  [game-server.md](game-server.md)'s "Deploying".
- The old Firebase site (`lady-drones.web.app`) still serves its last deploy. Taking it down is
  undecided, and whatever is done must leave Firebase's sign-in page
  (`lady-drones.firebaseapp.com/__/auth/handler`, where the popup opens) answering.
