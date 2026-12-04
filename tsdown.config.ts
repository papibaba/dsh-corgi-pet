import { defineConfig } from 'tsdown'

// 宿主半边：Node 库，输出 lib/index.js，供 cordis 插件行按包名加载。
const lib = {
  entry: ['src/index.ts'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  dts: true,
  clean: true,
  fixedExtension: false,
}

// 浏览器半边：dsh 的 client-modules 期待 __ModuleLoader__.load 握手格式。
// react 由浏览器平台模块表提供，是唯一运行时外部依赖。
const CLIENT_EXTERNALS = ['react', 'react/jsx-runtime']

const client = {
  name: 'dsh-corgi-pet/client',
  entry: { client: 'src/client/index.ts' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  dts: false,
  clean: false,
  sourcemap: true,
  external: CLIENT_EXTERNALS,
  noExternal: (id: string) => (CLIENT_EXTERNALS.includes(id) ? undefined : true),
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  outputOptions: {
    entryFileNames: 'client.js',
    banner: 'window.__ModuleLoader__.load({ id: "dsh-corgi-pet", factory: (require) => {',
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

export default defineConfig([lib, client])
