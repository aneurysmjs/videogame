# Firebase and auth

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

**Firebase** (`src/lib/firebase.ts`) is configured from `VITE_FIREBASE_*` variables in
`.env.local` (not committed; `.env.example` lists them). The values are inlined into the bundle:
Firebase's web config is public by design, and Auth, its authorized domains and security rules
are what protect the project. `readFirebaseConfig` validates them with zod (pure, tested);
`getFirebaseApp()` / `getFirebaseAuth()` create the app on first use, never at import. Add other
Firebase products (Firestore…) there the same way. The project is `lady-drones`.

**Auth** (`src/modules/auth/`) is **Google sign-in only**: signing in with Google the first time
creates the account, so there is no separate sign-up. What enforces "Google only" is the Firebase
console (Authentication → Sign-in method: only Google enabled), not the code.

- `infra/auth.ts` wraps Firebase (`watchUser`, `signInWithGoogle` with a popup and
  `prompt: select_account`, `signOut`, and for deleting an account `reauthenticate` and
  `deleteSignedInUser`) and hands out plain `AuthUser` data (`lib/user.ts`), never Firebase's
  `User`.
- `AuthProvider` (in the root) loads Firebase with `import()` in an effect, so it stays out of the
  shell and the first bundle, and exposes `useAuth()` →
  `{ state, signIn, signOut, reauthenticate, deleteUser, accountSyncHeld, holdAccountSync }`.
  `signOut` says whether the player is signed out now (false when Firebase failed, in a toast).
  `infra/auth.ts` rejects as Firebase does, with a `code`, even with nobody signed in
  (`auth/null-user`).
  `state` is `loading` until Firebase reports the session (kept across reloads by Firebase
  itself), and `unavailable` when Firebase isn't configured: then nobody can sign in, so nobody
  can play.
- `SignInButton` is "Sign in with Google", disabled until Firebase has loaded so the popup opens
  straight from the click (browsers block popups opened later). The header's `AccountMenu` shows
  it, then the player's menu once signed in (the language, the leaderboard with an API,
  Settings, Sign out, and Delete account); the
  landing page shows a large one. Sign-in errors become a toast (`signInErrorMessage` gives the
  message's key); closing the popup is not an error and says nothing.
- **Firebase is still the sign-in, though the site is on Amplify** (see Hosting): the popup is
  Firebase's, on `lady-drones.firebaseapp.com`. Every domain the site is served on must be under
  Authentication → Settings → Authorized domains, or sign-in fails there
  (`auth/unauthorized-domain`, "Sign-in isn’t enabled for this address yet."). `localhost` and
  `lady-drones.firebaseapp.com` are there by default. `videogame.jero.dev` was added by hand, and
  lets in `www.videogame.jero.dev` too: Firebase takes a listed domain's subdomains. An Amplify
  branch's URL (`main.d24byiwzgxjifk.amplifyapp.com`, or `<branch>.d24byiwzgxjifk.amplifyapp.com`
  for another branch connected) is not on the list, so add it by hand to sign in there.
  `lady-drones.web.app` is the old Firebase Hosting site. The list can be read without signing
  in: Google's `getProjectConfig`, with the bundle's API key, answers `authorizedDomains`.
- **Only signed-in players play.** `/` renders `Home` (`src/modules/home/`): a spinner while
  `loading` (so a signed-in player never sees the landing page flash past), once signed in the
  loadout screen and then the game (a visit, keyed by `uid`: another player gets a new one, on
  the screen; see [docs/loadout.md](loadout.md)'s "The flow at `/`"; an admin whose role arrives
  once the game has started gets a new game), and `Landing` otherwise. Signing out unmounts the
  visit.
- **Admins: the account's role**, read with `useAdminStatus()` → `{ isAdmin, pending }`
  (`adminStatus` in `lib/user.ts`, pure and tested). An admin gets the editor and their saved
  settings (`AdminGame`, which `Home` loads with `import()` for an admin only: see "The studio"),
  and the workbench; everyone else gets only the Menu button and plays with `DEFAULT_TUNING`.
  - **With an API, the account's role decides** (`role` on `PUT /v1/users/accounts/me`: `player`
    or `admin`). The API sets it from its own `ADMIN_EMAILS`, for a Google-verified email only, and
    holds every admin's route to it, so the page agrees with what the API allows. Until the
    account's sync answers it is `pending`; a failed sync leaves nobody an admin, and so does one
    held while the account is deleted, before it was read.
  - **A player's game is never held for the account.** `Home` keeps the visit by uid, and shows a
    player's game (`GameView`) or an admin's (`AdminGame`), so the admin's game, started as a
    player's while the sync is on its way, starts again as theirs when it answers (a component of
    another type: `GameView` takes its tuning and its editor when it starts), with the same pick. With an API,
    the admin's game then waits (a spinner) for their draft to be read from their account (see
    Saved tuning), so it still starts once, from it. The workbench shows a spinner while it is
    `pending`.
  - **With no API** (`VITE_API_URL` unset) **there is no admin**: no account says so, and the page
    never decides it alone. `pnpm dev:local` has admins, through the local API's `ADMIN_EMAILS`.
    The browser's own list of admins, `VITE_ADMIN_EMAIL`, was removed in the API plan's Phase 6:
    it put the admins' addresses in the site's JavaScript.
- **Deleting the account** (`AccountMenu` → Delete account → `DeleteAccountDialog`, run by
  `useDeleteAccount`), in the one order that leaves nothing behind: Google asks who this is in a
  popup opened from the click (`reauthenticate`: Firebase deletes a user only after a recent
  sign-in, and nothing is deleted before it says yes); then `DELETE /v1/users/accounts/me` (the
  API's own 404, its `{ "error": … }` and nothing else, counts as done: any other, a proxy's or
  a wrong `VITE_API_URL`'s, never reached it); then Firebase deletes the user, which signs them out. If Firebase fails, they
  are signed out anyway and told to sign in and delete again. Before the DELETE the account's sync
  is held (`holdAccountSync`, in `AuthProvider`: `useAccount` is then disabled, its account still
  shown, and `useAdminStatus` no longer pending on one never read), and a sync already on its way
  is waited for, or its PUT could land after the DELETE and make the account again; one with no
  answer after `SYNC_WAIT` (60 s) fails the deletion, nothing sent. The hold is released only if
  nothing was surely deleted (`deletedNothing`: not sent, the API itself said no, or a 4xx from in
  front of it, given before the request was passed on). With no answer, or a gateway's 5xx, the
  API may have deleted it, so the hold stays and the toast says it cannot tell (trying again
  finishes the job, a 404 counting as done). Otherwise it lasts while that player stays signed
  in, so a sign-out that fails too (told in its own toast) syncs nothing; their next sign-in syncs
  afresh. **Both deletions are the clicking player's alone**: `deleteAccount({ uid })` sends that
  player's own token (`idTokenOf`, which the token middleware leaves as it is) and sends nothing
  once someone else is signed in, and `deleteSignedInUser(uid)` refuses anyone else
  (`auth/user-mismatch`), who is then not signed out either. Closing the popup says nothing;
  every other ending is a toast.
  The hold lives in the page: a reload while still signed in syncs, and so does another tab or
  device still open on the game, with a token from before the delete, good for up to an hour.
  Either makes a new, empty account: an open decision in the API's plan, not handled here.
