import type { EngineInterface } from 'claude-code'

import { joinPath } from './moves'

// 從 Bash 指令找出「這次執行中被寫入的檔案」：
// 指令裡提到的路徑 → 它們所在的資料夾（加上上一層）→ 列出修改時間落在這次執行期間的檔案
const MAX_TOKENS = 80
const MAX_DIRS = 40
const SLACK_MS = 1500
const SKIP_DIR = [
  /\/\.git(\/|$)/,
  /\/node_modules(\/|$)/,
  /\/__pycache__(\/|$)/,
  /\/\.venv(\/|$)/,
  /\/\.claude\/projects(\/|$)/,
  /^\/(private\/)?tmp(\/|$)/,
  /^\/private\/var(\/|$)/,
]
const SKIP_NAME = /^\.|\.(pyc|lock|swp|tmp|log)$|~$/

// 指令裡看得出的路徑字串，以及 cd 去的資料夾；VAR=值 會代回 $VAR
export function pathTokens(command: string) {
  const vars = new Map<string, string>()
  for (const m of command.matchAll(/(?:^|[\s;&|])([A-Za-z_]\w*)=(?:"([^"]*)"|'([^']*)'|([^\s;&|"']+))/g)) {
    vars.set(m[1] ?? '', m[2] ?? m[3] ?? m[4] ?? '')
  }
  const expand = (text: string) =>
    text.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (all, name: string) => vars.get(name) ?? all)

  const cds: string[] = []
  for (const m of command.matchAll(/(?:^|[\s;&|(])cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g)) {
    cds.push(expand(m[1] ?? m[2] ?? m[3] ?? ''))
  }

  const raw: string[] = [...vars.values()]
  for (const m of command.matchAll(/"([^"\n]*\/[^"\n]*)"|'([^'\n]*\/[^'\n]*)'|((?:[^\s;&|<>()'"`=]*\/)[^\s;&|<>()'"`]*)/g)) {
    raw.push(m[1] ?? m[2] ?? m[3] ?? '')
  }
  const tokens = [...new Set(raw.map(expand).map(t => t.trim()))].filter(
    t => t.includes('/') && !t.includes('$') && !t.startsWith('~') && !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) && t.length < 400,
  )
  return { tokens: tokens.slice(0, MAX_TOKENS), cds: cds.filter(c => !c.includes('$') && !c.startsWith('~')) }
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'

export async function findBashWrites($: EngineInterface, command: string, startedAt: number) {
  const { tokens, cds } = pathTokens(command)
  const cwd = await $.session.cwd()
  const bases = [...new Set([cwd, ...cds.map(c => joinPath(cwd, c))])]
  const kindOf = async (path: string) => (await $.fs.stat(path).catch(() => undefined))?.kind

  const dirs = new Set<string>(bases)
  for (const token of tokens) {
    if (dirs.size >= MAX_DIRS) break
    const candidates = token.startsWith('/') ? [joinPath('/', token)] : bases.map(base => joinPath(base, token))
    for (const path of candidates) {
      const kind = await kindOf(path)
      if (kind === 'dir') dirs.add(path)
      else if (kind !== undefined || (await kindOf(parentOf(path))) === 'dir') dirs.add(parentOf(path))
    }
  }
  // 程式常把結果寫在隔壁或上一層（例如「工具/」裡的程式寫到上一層），所以上一層也看
  for (const dir of [...dirs]) {
    const up = parentOf(dir)
    if (up.split('/').length > 3) dirs.add(up)
  }

  const found: string[] = []
  for (const dir of [...dirs].slice(0, MAX_DIRS * 2)) {
    if (SKIP_DIR.some(rule => rule.test(dir))) continue
    const entries = await $.fs.list(dir).catch(() => [])
    for (const entry of entries) {
      if (entry.kind === 'file' && entry.mtimeMs >= startedAt - SLACK_MS && !SKIP_NAME.test(entry.name)) {
        found.push(`${dir.replace(/\/$/, '')}/${entry.name}`)
      }
    }
  }
  return [...new Set(found)]
}
