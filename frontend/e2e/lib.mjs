// e2e 共通の土台: dist/ の静的配信サーバー・Chromium の起動・検査の実行ランナー。
// 各 *.e2e.mjs はここから startServer / launchBrowser / runChecks を使う。
// 事前に `npm run build` で dist/ を作っておくこと(Service Worker のマニフェスト生成を含む)。

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DIST_DIR = fileURLToPath(new URL('../dist', import.meta.url))
export const CONTENT_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
}

/**
 * dist/ を配信するサーバーを立てる。mode: 'plain' | 'cf' | '404dot'(オフライン検査の配信モード)。
 */
export function startServer(mode, port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    let pathname = decodeURIComponent(url.pathname)

    if (mode === 'cf' && pathname.endsWith('/index.html')) {
      // Cloudflare Pages 相当: /index.html への直接アクセスは / へ308リダイレクトする
      res.writeHead(308, { Location: pathname.slice(0, -'index.html'.length) || '/' })
      res.end()
      return
    }
    if (mode === '404dot' && path.basename(pathname).startsWith('.')) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    if (pathname.endsWith('/')) pathname += 'index.html'

    let filePath = path.join(DIST_DIR, pathname)
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA フォールバック: 深いパス(ディープリンク)は index.html を返す
      filePath = path.join(DIST_DIR, 'index.html')
    }
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    fs.createReadStream(filePath).pipe(res)
  })
  return new Promise((resolve) => server.listen(port, () => resolve(server)))
}

/**
 * Chromium を起動する。PLAYWRIGHT_CHROMIUM_PATH があればその実行ファイルを使う。
 * 検査は日本語 UI が前提。Playwright の既定の locale は en-US で、そのままだと初回起動の言語検出
 * (detectLocale。Issue #208)で英語 UI になるので、browser.newContext と browser.newPage の両方で
 * locale を既定 ja-JP にする(newPage が内部で newContext を通るかどうかに頼らない。両方を通っても
 * 同じ値になるだけ)。呼び出し側が locale を渡せばそちらが勝つ。`locale: undefined` は渡していない扱い
 * (ja-JP)にする。
 */
export async function launchBrowser(chromium) {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : undefined)
  const withLocale = (options) => ({ ...options, locale: options?.locale ?? 'ja-JP' })
  const newContext = browser.newContext.bind(browser)
  const newPage = browser.newPage.bind(browser)
  browser.newContext = (options) => newContext(withLocale(options))
  browser.newPage = (options) => newPage(withLocale(options))
  return browser
}

/**
 * 画面に出ているラベルを探して、その項目の番号キー(?dev の数字キー直接実行)を押す(#203 段階 6)。
 * 道順は項目の位置(数字)ではなくラベルで書く。ホームや画面の並びが変わっても、ラベルが同じなら
 * 道順はそのまま使える。ページは ?dev 付きで開いておくこと(showDevNumbers のときだけ数字キーが効く)。
 * 数字キーで直接実行できるのは先頭 9 項目まで(App.tsx)なので、それより後ろはパネルを直接押す。対象が無ければ例外にする。
 */
export async function pressLabel(page, label) {
  const index = await page.evaluate((expected) => {
    const tiles = [...document.querySelectorAll('.grid-board .tile')]
    return tiles.findIndex((tile) => tile.querySelector('.tile-label')?.textContent === expected)
  }, label)
  if (index < 0) throw new Error(`ラベル「${label}」のパネルが画面に無い`)
  if (index > 8) {
    // 数字キーで直接実行できるのは先頭 9 項目まで。それより後ろ(文字盤の行の画面の 15 番目のモールスなど。
    // #239 段 3)は、そのパネルを直接押す(パネルの直接タップも、押したパネルだけを実行する本人の入力の経路)。
    // 直接押す経路は連打を数えない時間(既定 0.5 秒)が効くので、それを過ぎてから押す
    await page.waitForTimeout(600)
    await page.locator('.grid-board .tile').nth(index).click()
    return
  }
  await page.keyboard.press(String(index + 1))
}

/** ラベルの道順(例: ['その他', '気持ち'])を順に押す。各押下のあとは画面遷移を少し待つ。 */
export async function pressLabels(page, labels, waitMs = 80) {
  for (const label of labels) {
    await pressLabel(page, label)
    if (waitMs > 0) await page.waitForTimeout(waitMs)
  }
}

/**
 * items の各要素に fn を適用する。同時に走らせるのは limit 件まで(既定は E2E_CONCURRENCY か 3)。
 * 結果は items の並びのまま返す(失敗メッセージの順序が実行の速さで変わらない)。
 * 1 つの検査の中の、互いに独立な画面サイズなどを並列に回すのに使う(Issue #186)。
 */
export async function mapLimit(items, fn, limit = Number(process.env.E2E_CONCURRENCY) || 3) {
  const results = new Array(items.length)
  let next = 0
  let firstError = null
  const worker = async () => {
    // 1 つでも失敗したら、残りの未着手の要素は始めない(副次エラー・無駄な実行を避ける)
    while (next < items.length && !firstError) {
      const index = next++
      try {
        results[index] = await fn(items[index], index)
      } catch (error) {
        firstError ??= { error }
      }
    }
  }
  // 走っている分は最後まで待ってから(ブラウザ等の後始末を済ませてから)、最初のエラーだけを投げ直す
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (firstError) throw firstError.error
  return results
}

/**
 * 検査を N 個の分割(shard)へ振り分ける。各検査の weight(実測の所要秒。無ければ 1)が大きい順に、
 * いまの合計が最小の分割へ入れる貪欲法。入力だけで決まるので、どのジョブでも同じ割り当てになる。
 * 各検査はちょうど 1 つの分割に入る(返り値は分割ごとの検査名の配列)。
 */
export function assignShards(checks, count) {
  const shards = Array.from({ length: count }, () => ({ names: [], total: 0 }))
  const order = checks
    .map((check, index) => ({ name: check.name, weight: check.weight ?? 1, index }))
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
  for (const { name, weight } of order) {
    const target = shards.reduce((min, shard) => (shard.total < min.total ? shard : min))
    target.names.push(name)
    target.total += weight
  }
  return shards.map((shard) => shard.names)
}

/** E2E_SHARD=i/N(1 始まり)を解釈する。不正なら例外。 */
export function parseShard(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value)
  const index = match ? Number(match[1]) : 0
  const count = match ? Number(match[2]) : 0
  if (!match || count < 1 || index < 1 || index > count) {
    throw new Error(`E2E_SHARD は i/N(1 <= i <= N)で指定する: ${value}`)
  }
  return { index, count }
}

/**
 * 検査を順に実行する。各検査は (chromium, port) => 失敗メッセージの配列 を返す。
 * 検査名を CI ログに出し、失敗があれば exit code 1 にする。
 * E2E_ONLY=name1,name2 を指定すると、その名前の検査だけを実行する(未知の名前は失敗。種類ごとの e2e:<suite> と併用する)。
 * E2E_SHARD=i/N を指定すると、検査を N 分割した i 番目だけを実行する(CI の並列ジョブ用。割り当ては assignShards)。
 * 分割に入る検査数と全体の検査数をログに出す。E2E_ONLY との併用は不可。
 * E2E_TIER=fast を指定すると、`fast: true` を付けた検査(緊急・PWA・主要導線の要点)だけを実行する(CI の速い層)。
 * 付けた検査が無いファイルは何もせず成功する。E2E_ONLY / E2E_SHARD とは併用できない。
 */
export async function runChecks(checks, { basePort }) {
  if (!fs.existsSync(DIST_DIR)) {
    console.error(`dist/ が無い。先に \`npm run build\` を実行すること: ${DIST_DIR}`)
    process.exitCode = 1
    return
  }
  const only = process.env.E2E_ONLY
    ? process.env.E2E_ONLY.split(',')
        .map((name) => name.trim())
        .filter(Boolean)
    : null
  if (only) {
    const known = checks.map((check) => check.name)
    const unknown = only.filter((name) => !known.includes(name))
    if (unknown.length > 0) {
      console.error(
        `E2E_ONLY に未知の検査名: ${unknown.join(', ')}(このファイルの検査: ${known.join(', ')})`,
      )
      process.exitCode = 1
      return
    }
  }
  const fast = process.env.E2E_TIER === 'fast'
  if (process.env.E2E_TIER && !fast) {
    console.error(`E2E_TIER は fast だけ指定できる: ${process.env.E2E_TIER}`)
    process.exitCode = 1
    return
  }
  if (fast && (only || process.env.E2E_SHARD)) {
    console.error('E2E_TIER=fast と E2E_ONLY / E2E_SHARD は同時に指定できない')
    process.exitCode = 1
    return
  }
  let shardNames = null
  if (process.env.E2E_SHARD) {
    if (only) {
      console.error('E2E_SHARD と E2E_ONLY は同時に指定できない')
      process.exitCode = 1
      return
    }
    let shard
    try {
      shard = parseShard(process.env.E2E_SHARD)
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
      return
    }
    const shards = assignShards(checks, shard.count)
    shardNames = shards[shard.index - 1]
    console.log(
      `shard ${shard.index}/${shard.count}: ${shardNames.length} / ${checks.length} 本を実行する(${shardNames.join(', ')})`,
    )
  }
  const { chromium } = await import('playwright')
  const allFailures = []
  const executed = []
  // E2E_PORT を指定すると、全検査をそのポート 1 つで順に実行する(並行して別の作業ツリーで e2e を
  // 回すときの衝突を避ける。各検査はサーバーを閉じてから次へ進む)
  const fixedPort = Number(process.env.E2E_PORT) || 0
  let port = fixedPort || basePort
  for (const { name, run, fast: isFast } of checks) {
    if (
      (fast && !isFast) ||
      (only && !only.includes(name)) ||
      (shardNames && !shardNames.includes(name))
    ) {
      if (!fixedPort) port += 1
      continue
    }
    executed.push(name)
    console.log(`--- checking: ${name} (port ${port}) ---`)
    const startedAt = Date.now()
    const failures = await run(chromium, port)
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
    if (failures.length === 0) {
      console.log(`[${name}] OK (${seconds}s)`)
    } else {
      console.error(`[${name}] FAILED`)
      failures.forEach((f) => console.error(f))
    }
    allFailures.push(...failures)
    if (!fixedPort) port += 1
  }
  // 実際に走った検査名の集合が、割り当てられた検査名(分割・E2E_ONLY の指定どおり。fast は fast: true の全部)と一致すること
  const expected =
    shardNames ?? only ?? checks.filter((check) => !fast || check.fast).map((check) => check.name)
  if (executed.slice().sort().join('\n') !== expected.slice().sort().join('\n')) {
    console.error(`実行した検査 [${executed}] が、選ばれるはずの検査 [${expected}] と一致しない`)
    allFailures.push('実行した検査の集合が想定と違う')
  }
  if (allFailures.length > 0) {
    console.error(`\n${allFailures.length} 件失敗した`)
    process.exitCode = 1
  } else {
    console.log('\nすべての検査を通過した')
  }
}

/**
 * 標準ツリー(docs/masumel/libra-standard.<言語>.yaml。形式 masumel/1)をデータで返す(Issue #239 段 2)。
 * 画面の言葉と並びの正本。e2e では、言葉を差し替えたパネル定義を端末に保存するために使う
 */
export async function standardPanels(loc = 'ja') {
  const { parse } = await import('yaml')
  const file = new URL(`../../docs/masumel/libra-standard.${loc}.yaml`, import.meta.url)
  return parse(fs.readFileSync(file, 'utf8'))
}

/**
 * 標準ツリーの、指定した画面の定型文(phrase)だけを差し替えたパネル定義を、保存キー `libra:panels` に
 * 入れる値(JSON 文字列)で返す。edits は { 画面の id: [{ id, label, text, urgent? }] }。
 * 定型文でないパネル(下の画面へ進むパネルなど)の位置は変えず、定型文のあった場所に順に入れる
 * (単体テストの準備の lib/__tests__/panelKit.ts の withEditablePhrases と同じ)。1 画面 8 マスを超えないこと
 */
export async function panelsWith(edits, loc = 'ja') {
  const doc = await standardPanels(loc)
  for (const [id, phrases] of Object.entries(edits)) {
    const screen = doc.screens.find((s) => s.id === id)
    const queue = phrases.map((p) => ({ type: 'phrase', ...p }))
    const panels = []
    let last = -1
    for (const panel of screen.panels) {
      if (panel.type !== 'phrase') {
        panels.push(panel)
        continue
      }
      const next = queue.shift()
      if (next) {
        panels.push(next)
        last = panels.length - 1
      }
    }
    panels.splice(last >= 0 ? last + 1 : panels.length, 0, ...queue)
    screen.panels = panels
  }
  return JSON.stringify({ [loc]: doc })
}
