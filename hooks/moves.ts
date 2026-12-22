// 從 Claude 下的指令裡找出改名／搬移：mv 與 git mv
export type Move = { sources: string[]; dest: string; cwd: string }

const SEPARATORS = new Set([';', '&&', '||', '|', '&'])

// 把指令拆成一段段的字詞，處理引號和反斜線；遇到 $、`、* 這類展開就整段不認
function tokenize(command: string) {
  const segments: { words: string[]; isPlain: boolean }[] = []
  let words: string[] = []
  let word = ''
  let hasWord = false
  let isPlain = true
  const endWord = () => {
    if (hasWord) words.push(word)
    word = ''
    hasWord = false
  }
  const endSegment = () => {
    endWord()
    if (words.length > 0) segments.push({ words, isPlain })
    words = []
    isPlain = true
  }

  for (let i = 0; i < command.length; i++) {
    const c = command[i] ?? ''
    if (c === "'") {
      const close = command.indexOf("'", i + 1)
      if (close < 0) return []
      word += command.slice(i + 1, close)
      hasWord = true
      i = close
    } else if (c === '"') {
      i++
      while (i < command.length && command[i] !== '"') {
        const d = command[i] ?? ''
        if (d === '\\' && i + 1 < command.length) {
          word += command[++i] ?? ''
        } else {
          if (d === '$' || d === '`') isPlain = false
          word += d
        }
        i++
      }
      if (i >= command.length) return []
      hasWord = true
    } else if (c === '\\') {
      if (command[i + 1] === '\n') {
        i++
      } else {
        word += command[++i] ?? ''
        hasWord = true
      }
    } else if (c === '\n') {
      endSegment()
    } else if (c === ' ' || c === '\t') {
      endWord()
    } else if (c === ';' || c === '|' || c === '&') {
      const two = command.slice(i, i + 2)
      if (two === '&&' || two === '||') i++
      endSegment()
    } else {
      if ('$`*?~[{<>'.includes(c)) isPlain = false
      word += c
      hasWord = true
    }
  }
  endSegment()

  return segments.filter(one => !SEPARATORS.has(one.words[0] ?? ''))
}

export function joinPath(base: string, path: string) {
  const parts = (path.startsWith('/') ? path : `${base}/${path}`).split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return `/${out.join('/')}`
}

export function findMoves(command: string, startCwd: string): Move[] {
  const moves: Move[] = []
  let cwd = startCwd
  for (const { words, isPlain } of tokenize(command)) {
    const [first, second] = words
    if (first === 'cd') {
      // 同一行裡先 cd 再 mv 的情況；cd 到認不出的地方就不再猜
      const target = words[1]
      if (!isPlain || target === undefined) return moves
      cwd = joinPath(cwd, target)
      continue
    }
    const start = first === 'mv' ? 1 : first === 'git' && second === 'mv' ? 2 : -1
    if (start < 0 || !isPlain) continue

    const args: string[] = []
    let isOptionsDone = false
    for (const arg of words.slice(start)) {
      if (!isOptionsDone && arg === '--') isOptionsDone = true
      else if (!isOptionsDone && arg.startsWith('-')) continue
      else args.push(arg)
    }
    const dest = args.pop()
    if (dest === undefined || args.length === 0) continue
    moves.push({ sources: args, dest, cwd })
  }
  return moves
}
