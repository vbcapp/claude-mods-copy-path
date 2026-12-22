import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// 模擬硬碟上的筆記本和對話紀錄：工作階段 sess-1，第一則訊息編號 conv-1
function withDisk(on: On, disk = new Map<string, unknown>()) {
  on('session.id', () => ({ value: 'sess-1' }))
  on('process.run', (_, e) =>
    e.argv[0] === '/bin/sh'
      ? { value: { exitCode: 0, stdout: '{"type":"user","uuid":"conv-1"}\n', stderr: '' } }
      : { value: { exitCode: 0, stdout: '', stderr: '' } },
  )
  on('store.get', (_, e) => ({ value: disk.get(e.key) }))
  on('store.set', (_, e) => {
    disk.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    disk.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...disk.keys()] }))
  return disk
}

const PANE = {
  plugin: 'copy-path',
  component: 'Pane',
  requestId: 'made-files',
  props: {
    title: '本對話產生之檔案總覽面板',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('同時產生兩個檔案：都列出來，點哪個複製哪個', async ($, on) => {
  const copied: string[] = []
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('clock.sleep', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/proj/a.md', content: 'a' })
  await $.tool.call({ tool: 'SendUserFile', files: ['b.html', '/proj/a.md'], status: 'normal' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /共 2 個/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: '/proj/a.md' })).toBeDefined()
    await ui.press({ key: '/proj/b.html' })
    await ui.unmount()
  }
  expect(copied).toEqual(['/proj/b.html', '/proj/b.html'])
})

test('刪掉的檔案從清單消失', async ($, on) => {
  const gone = new Set<string>()
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('clock.sleep', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', (_, e) => ({ value: !gone.has(e.path) }))
  on('turn.complete', () => ({}))

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/proj/a.txt', content: 'a' })
  await $.tool.call({ tool: 'Write', file_path: '/proj/b.txt', content: 'b' })
  gone.add('/proj/b.txt')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /共 1 個/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/a.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/b.txt' })).toBeUndefined()
  await ui.unmount()
})

test('Claude 改檔名或搬資料夾，清單跟著換成新路徑', async ($, on) => {
  const files = new Set(['/proj/a.txt', '/proj/docs/b.txt'])
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('clock.sleep', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('tool.call', (_, e) => {
    if (e.tool === 'Bash') {
      // 模擬指令真的搬了檔案
      files.clear()
      files.add('/proj/新名字 1.txt')
      files.add('/proj/archive/docs/b.txt')
    }
    return { result: {} }
  })

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/proj/a.txt', content: 'a' })
  await $.tool.call({ tool: 'Write', file_path: '/proj/docs/b.txt', content: 'b' })
  await $.tool.call({
    tool: 'Bash',
    command: `mv -v a.txt "新名字 1.txt" && mkdir -p archive && git mv docs archive/`,
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: '/proj/新名字 1.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/archive/docs/b.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/a.txt' })).toBeUndefined()
  await ui.unmount()
})

test('/files 打開總覽面板', async ($, on) => {
  const opened: string[] = []
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', (_, e) => {
    opened.push(`${e.id}:${e.title}`)
    return { value: { isPlaced: true } }
  })

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'files' })
  expect(opened).toEqual(['made-files:本對話產生之檔案總覽面板'])
})

test('面板卡片：圖示、時間、按下複製後顯示已複製', async ($, on) => {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('session.cwd', () => ({ value: '/proj' }))
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  let sleeping: (() => void) | undefined
  on('clock.sleep', () => new Promise(resolve => { sleeping = () => resolve({ value: undefined }) }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))
  on('ui.copy', () => ({ value: { isCopied: true } }))

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/proj/notes/計畫.md', content: 'x' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '📝 計畫.md' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /最新/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '📁 /proj/notes' })).toBeDefined()
  void ui.press({ key: '/proj/notes/計畫.md' })
  await new Promise(resolve => setTimeout(resolve, 20))
  expect((await ui.find({ type: 'Button', key: '/proj/notes/計畫.md' }))?.text).toContain('已複製')
  sleeping?.()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect((await ui.find({ type: 'Button', key: '/proj/notes/計畫.md' }))?.text).toContain('複製路徑')
  await ui.unmount()
})

test('對話重新啟動後，從硬碟讀回清單；超過 30 天的舊筆記本自動清掉', async ($, on) => {
  const now = Date.UTC(2026, 9, 24, 3, 5)
  const disk = new Map<string, unknown>([
    ['c:conv-1', { files: ['/proj/舊的.md'], seenAt: { '/proj/舊的.md': now - 1000 }, touchedAt: now - 1000 }],
    ['c:很久以前', { files: ['/x.md'], seenAt: {}, touchedAt: now - 40 * 24 * 60 * 60 * 1000 }],
  ])
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('clock.now', () => ({ value: now }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))
  withDisk(on, disk)

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  expect(disk.has('c:很久以前')).toBe(false)

  await $.tool.call({ tool: 'Write', file_path: '/proj/新的.md', content: 'x' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /共 2 個/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/舊的.md' })).toBeDefined()
  await ui.unmount()

  const saved = disk.get('c:conv-1') as { files: string[] }
  expect(saved.files).toEqual(['/proj/新的.md', '/proj/舊的.md'])
})

test('很深的資料夾只顯示最後兩層', async ($, on) => {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('session.cwd', () => ({ value: '/proj' }))
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/Volumes/Disk/work/projects/demo-folder/很長很長的檔名.md', content: 'x' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '📁 …/projects/demo-folder' })).toBeDefined()
  await ui.unmount()
})

test('Claude 用指令寫出的檔案也會列出來（略過暫存、隱藏檔與沒動到的舊檔）', async ($, on) => {
  const T = Date.UTC(2026, 10, 8, 8, 0)
  const tree: Record<string, { name: string; kind: 'file' | 'dir'; mtimeMs: number }[]> = {
    '/proj': [
      { name: '工具', kind: 'dir', mtimeMs: 0 },
      { name: 'out.html', kind: 'file', mtimeMs: T + 500 },
      { name: '舊.md', kind: 'file', mtimeMs: T - 100000 },
    ],
    '/proj/工具': [
      { name: 'gen.py', kind: 'file', mtimeMs: T - 100000 },
      { name: '新.command', kind: 'file', mtimeMs: T + 800 },
      { name: '.DS_Store', kind: 'file', mtimeMs: T + 800 },
    ],
    '/tmp': [{ name: 'x.txt', kind: 'file', mtimeMs: T + 900 }],
  }
  const kindOf = (path: string) => {
    if (tree[path]) return 'dir'
    const cut = path.lastIndexOf('/')
    return tree[path.slice(0, cut)]?.find(one => one.name === path.slice(cut + 1))?.kind
  }
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  withDisk(on)
  on('clock.now', () => ({ value: T }))
  on('clock.sleep', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', (_, e) => ({ value: kindOf(e.path) !== undefined }))
  on('fs.stat', (_, e) => {
    const kind = kindOf(e.path)
    if (kind === undefined) throw new Error('ENOENT')
    return { value: { kind, size: 1, mtimeMs: 0, isLink: false } }
  })
  on('fs.list', (_, e) => ({ value: (tree[e.path ?? '/proj'] ?? []).map(one => ({ ...one, size: 1, isLink: false })) }))

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({
    tool: 'Bash',
    command: `cd "/proj/工具"; python3 gen.py; cat > "新.command" <<'EOF2'\necho hi\nEOF2\necho hi > /tmp/x.txt`,
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: '/proj/out.html' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/工具/新.command' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/工具/.DS_Store' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: '/proj/舊.md' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: '/tmp/x.txt' })).toBeUndefined()
  await ui.unmount()
})

test('檔案類型篩選：程式檔預設收起，按一下打開，選擇存進 store', async ($, on) => {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const disk = withDisk(on)
  on('clock.now', () => ({ value: Date.UTC(2026, 9, 24, 3, 5) }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/proj/build.py', content: '' })
  await $.tool.call({ tool: 'Write', file_path: '/proj/啟動預覽.command', content: '' })
  await $.tool.call({ tool: 'Write', file_path: '/proj/說明.md', content: '' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /共 3 個/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/啟動預覽.command' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/說明.md' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '/proj/build.py' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /已收起 1 個/ })).toBeDefined()

  await ui.press({ key: 'kind:code' })
  expect(await ui.find({ type: 'Button', key: '/proj/build.py' })).toBeDefined()
  expect(disk.get('pref:hiddenKinds')).toEqual([])

  await ui.press({ key: 'kind:doc' })
  expect(await ui.find({ type: 'Button', key: '/proj/說明.md' })).toBeUndefined()
  expect(disk.get('pref:hiddenKinds')).toEqual(['doc'])
})
