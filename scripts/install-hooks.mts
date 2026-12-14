// Installs the git hook that runs the checks before every push:
//
//   pnpm hooks          (also run by `pnpm install`, as the `prepare` script)
//
// It writes .git/hooks/pre-push (wherever git keeps this checkout's hooks), which runs
// `pnpm check`: typecheck, lint, format check and the tests. A push goes only if they all pass;
// `git push --no-verify` skips them when it must. It first stops, saying why, on a Node that
// package.json's `engines` does not take, which the checks would fail on with nothing but
// ERR_UNKNOWN_FILE_EXTENSION.
//
// Safe to run again: the hook it wrote is rewritten as it is. A pre-push hook it did not write
// (another tool's, or one written by hand) is left alone, and it says so. Outside a git checkout
// (a package unpacked from a tarball, say) there is nowhere to install it, and it does nothing.

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
/** In every hook this writes: how it knows one of its own. */
const MARK = '# Installed by scripts/install-hooks.mts';

const PRE_PUSH = `#!/bin/sh
${MARK} (pnpm hooks). Edit that script, not this file.
# The checks before a push: pnpm check (typecheck, lint, format, tests).
# Skip them once with: git push --no-verify

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pre-push: pnpm is not on the PATH, so the checks cannot run." >&2
  echo "pre-push: install it, or push with --no-verify to skip them." >&2
  exit 1
fi

# The Node package.json's engines takes (^22.18.0 || >=24), which pnpm only warns about. An older
# one cannot run the scripts' TypeScript, and the checks would fail with ERR_UNKNOWN_FILE_EXTENSION.
node_version=$(node --version 2>/dev/null)
node_major=\${node_version#v}
node_major=\${node_major%%.*}
node_minor=\${node_version#*.}
node_minor=\${node_minor%%.*}

if ! { [ "$node_major" -ge 24 ] || { [ "$node_major" -eq 22 ] && [ "$node_minor" -ge 18 ]; }; } 2>/dev/null; then
  echo "pre-push: the checks need Node 22.18 or later, but not 23; this is \${node_version:-no Node at all}." >&2
  echo "pre-push: switch to the one in .nvmrc (nvm use), or push with --no-verify to skip them." >&2
  exit 1
fi

echo "pre-push: running pnpm check…"
exec pnpm check
`;

/** Where git keeps this checkout's hooks (it follows `core.hooksPath` and worktrees), or null. */
function hooksDir(): string | null {
  try {
    const path = execFileSync('git', ['rev-parse', '--git-path', 'hooks'], {
      cwd: REPO,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

    return resolve(REPO, path);
  } catch {
    return null;
  }
}

interface InstallParams {
  name: string;
  content: string;
}

/** Write the hook `name` unless someone else's is there. Whether it was written. */
function install(dir: string, { name, content }: InstallParams): boolean {
  const path = join(dir, name);

  if (existsSync(path) && !readFileSync(path, 'utf8').includes(MARK)) {
    console.warn(`${path} is not one of ours: left as it is. Remove it to have it installed.`);
    return false;
  }

  mkdirSync(dir, { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, 0o755);
  console.log(`${name} hook installed: ${path}`);
  return true;
}

const dir = hooksDir();

if (dir === null) {
  console.log('Not a git checkout: no hooks to install.');
} else {
  install(dir, { name: 'pre-push', content: PRE_PUSH });
}
