import { describe, expect, it } from 'vitest';
import {
  type BuiltFile,
  importedAtOnce,
  loadedWith,
  namedByPage,
  NEW_RENDERER_MARK,
  newRendererChunks,
  newRendererProblems,
} from '@/modules/game/infra/builtChunks';

const HTML = `<!doctype html><html><head>
<link rel="modulepreload" href="/assets/routes-AAAA1111.js">
<link rel="stylesheet" href="/assets/styles-CCCC3333.css">
<script type="module" async src="/assets/index-BBBB2222.js"></script>
</head><body></body></html>`;

/** A build as it should be: the new renderer in a chunk only an `import()` reaches. */
const BUILT: BuiltFile[] = [
  {
    path: 'dist/client/assets/index-BBBB2222.js',
    text: 'import{a as b}from"./routes-AAAA1111.js";const g=()=>import("./createGame-DDDD4444.js");',
  },
  {
    path: 'dist/client/assets/routes-AAAA1111.js',
    text: 'export const a=1;const d=()=>import("./nodeDrawer-FFFF6666.js");',
  },
  {
    path: 'dist/client/assets/createGame-DDDD4444.js',
    text: 'import"./three.core-EEEE5555.js";import{n}from"./nodes-GGGG7777.js";export{x}from"./nodes-GGGG7777.js";',
  },
  {
    path: 'dist/client/assets/createOnlineGame-HHHH8888.js',
    text: 'import*as t from"./three.core-EEEE5555.js";',
  },
  { path: 'dist/client/assets/three.core-EEEE5555.js', text: 'export class Object3D{}' },
  { path: 'dist/client/assets/nodes-GGGG7777.js', text: 'import"./three.core-EEEE5555.js";' },
  {
    path: 'dist/client/assets/nodeDrawer-FFFF6666.js',
    text: `import{n}from"./nodes-GGGG7777.js";const format="${NEW_RENDERER_MARK}";`,
  },
  { path: 'dist/client/assets/styles-CCCC3333.css', text: `.a{content:"${NEW_RENDERER_MARK}"}` },
];

/** `BUILT` with `path`'s text changed. */
function withText(path: string, text: string): BuiltFile[] {
  return BUILT.map((file) => (file.path.endsWith(path) ? { ...file, text } : file));
}

describe('importedAtOnce', () => {
  it('names what a chunk cannot run without, however it is imported', () => {
    expect(
      importedAtOnce(
        'import{a as b,c}from"./one-1.js";import"./two-2.js";import d from"./three-3.js";' +
          'import*as e from"./four-4.js";export{f}from"./five-5.js";export*from"./six-6.js";',
      ),
    ).toEqual(['one-1.js', 'two-2.js', 'three-3.js', 'four-4.js', 'five-5.js', 'six-6.js']);
  });

  it('leaves out what a chunk asks for later', () => {
    expect(
      importedAtOnce(
        'const a=()=>import("./later-1.js");const b=__vite__mapDeps([0]),c=()=>h(()=>import("./later-2.js"),b)',
      ),
    ).toEqual([]);
  });
});

describe('namedByPage', () => {
  it('names the scripts the page asks for by itself, not its styles', () => {
    expect(namedByPage(HTML)).toEqual(['routes-AAAA1111.js', 'index-BBBB2222.js']);
  });
});

describe('loadedWith', () => {
  it('follows what is imported at once, to the end, and nothing asked for later', () => {
    expect([...loadedWith(BUILT, ['createGame-DDDD4444.js'])].sort()).toEqual([
      'createGame-DDDD4444.js',
      'nodes-GGGG7777.js',
      'three.core-EEEE5555.js',
    ]);
    expect(loadedWith(BUILT, namedByPage(HTML)).has('createGame-DDDD4444.js')).toBe(false);
  });
});

describe('newRendererProblems', () => {
  it('finds nothing wrong where only an import() reaches the new renderer', () => {
    expect(newRendererProblems({ files: BUILT, html: HTML })).toEqual({
      unmarked: false,
      missing: [],
      inPage: [],
      inEngine: [],
    });
    expect(newRendererChunks(BUILT)).toEqual(['nodeDrawer-FFFF6666.js']);
  });

  it('names the chunk every visitor would be sent', () => {
    const files = withText(
      'routes-AAAA1111.js',
      'import"./nodeDrawer-FFFF6666.js";export const a=1;',
    );

    expect(newRendererProblems({ files, html: HTML }).inPage).toEqual(['nodeDrawer-FFFF6666.js']);
  });

  it('names the chunk that comes with the engine: the renderer bundled with the node materials', () => {
    const files = withText('nodes-GGGG7777.js', `const format="${NEW_RENDERER_MARK}";`);

    expect(newRendererProblems({ files, html: HTML }).inEngine).toEqual(['nodes-GGGG7777.js']);
  });

  it('says so when no chunk holds the mark, and when the engine is not found by name', () => {
    const unmarked = withText('nodeDrawer-FFFF6666.js', 'export const n=1;');
    const renamed = BUILT.filter(({ path }) => !path.includes('createOnlineGame'));

    expect(newRendererProblems({ files: unmarked, html: HTML }).unmarked).toBe(true);
    expect(newRendererProblems({ files: renamed, html: HTML }).missing).toEqual([
      'createOnlineGame',
    ]);
  });
});
