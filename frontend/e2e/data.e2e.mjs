#!/usr/bin/env node
// 「データ」タブの e2e(Issue #210)。実ファイルの保存(download)と選択(setInputFiles)を実ブラウザで行う。
//
// 事前に `npm run build` で dist/ を作っておくこと。実行方法は docs/development.md 参照。
//
// - data-file-roundtrip: 保存したファイルに libra の設定だけが入り(画像・緊急の状態・言語は入らない)、そのファイルを
//   選んで取り込むと、確認のあとで保存され、約 1.5 秒後に自動で読み込み直される。ファイルにない項目は今のまま残る
// - data-export-reimport: 有効な組み合わせ(モールス 1200/2000)と編集途中のフレーズを書き出したファイルを、そのまま取り込める
// - data-import-failures: 空・JSON でない・別アプリ・範囲外のファイルは、理由別の文を出し、何も変えない
// - data-layout: 320・390 幅と文字特大で、横にはみ出さず、ボタンが 48px 以上で、スクリーンショットを撮れる
//   (DATA_SHOT_DIR を指定すると画像を保存する)

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchBrowser, runChecks, startServer } from './lib.mjs'

// 書き出しに入ってよい項目。英語で編集したフレーズ phrasesEn も入る(Issue #208)。
// 言語(locale)は書き出さないので、ここに足さない(書き出しに紛れたら「余計な項目」で落ちる)
const SETTINGS_KEYS = [
  'intervalMs', 'headHoldMultiplier', 'debounceMs', 'minHoldMs', 'activateOn', 'pressMode',
  'hapticsEnabled', 'hapticsStrength', 'scanSignalMode',
  'morseEnabled', 'morseDashMs', 'morseLetterGapMs', 'morseWordGapMs', 'auditoryScan',
  'voiceMode', 'fontSize', 'highContrast', 'theme', 'phrases', 'phrasesEn', 'phrasesVersion',
]

async function openDataTab(page) {
  await page.locator('.caregiver-button').click()
  await page.getByRole('tab', { name: 'データ' }).click()
  await page.locator('.data-section').waitFor()
}

async function newPage(browser, viewport, seed) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, serviceWorkers: 'block' })
  const page = await context.newPage()
  const origin = `http://localhost:${seed.port}/`
  await page.goto(origin)
  await page.evaluate((items) => {
    localStorage.clear()
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v)
  }, seed.items)
  await page.reload()
  return { context, page }
}

async function checkRoundtrip(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'libra-data-'))
  try {
    const items = {
      // locale を保存しておき、書き出しに入らないこと(SETTINGS_KEYS に無いので「余計な項目」で落ちる)と、
      // 取り込みで変わらないことを確かめる(Issue #208)
      libra: JSON.stringify({ intervalMs: 3000, debounceMs: 1200, locale: 'ja' }),
      'libra:photo': 'data:image/png;base64,PHOTOPHOTO',
      'libra:emergency': '{"active":true}',
    }
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, { port, items })
    await openDataTab(page)
    // 保存
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'ファイルに保存' }).click(),
    ])
    const name = download.suggestedFilename()
    if (!/^libra-\d{4}-\d{2}-\d{2}\.json$/.test(name)) failures.push(`ファイル名 ${name}`)
    const saved = path.join(tmp, name)
    await download.saveAs(saved)
    const text = fs.readFileSync(saved, 'utf8')
    const data = JSON.parse(text)
    const extra = Object.keys(data).filter((k) => !['app', 'version', ...SETTINGS_KEYS].includes(k))
    if (extra.length > 0) failures.push(`書き出しに余計な項目 ${extra}`)
    if (text.includes('PHOTOPHOTO') || text.includes('active')) failures.push('画像か緊急の状態が入っている')
    if (data.intervalMs !== 3000) failures.push(`書き出しの値 ${data.intervalMs}`)
    if (data.scanSignalMode !== 'sound') failures.push(`書き出しの知らせ方 ${data.scanSignalMode}`)
    // 取り込み用: 速さだけを変えたファイル(ほかの設定項目は無い)。
    // 書き出しには無い locale: 'en' もわざと入れ、ファイル内の言語で今の言語(ja)が変わらないことを確かめる
    const partial = path.join(tmp, 'partial.json')
    fs.writeFileSync(
      partial,
      JSON.stringify({ app: 'libra', version: 1, headHoldMultiplier: 4, locale: 'en' }),
    )
    await page.locator('input[type="file"]').setInputFiles(partial)
    await page.locator('.data-confirm').waitFor()
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('libra')))
    if (before.headHoldMultiplier !== undefined) failures.push('確認の前に保存された')
    // いいえ
    await page.getByRole('button', { name: 'いいえ、やめる' }).click()
    if ((await page.locator('.data-confirm').count()) !== 0) failures.push('いいえで確認が残る')
    // もう一度選んで はい。読み込み直しを待つ
    await page.locator('input[type="file"]').setInputFiles(partial)
    await page.locator('.data-confirm').waitFor()
    const marker = await page.evaluate(() => {
      window.__beforeReload = true
      return true
    })
    void marker
    await page.getByRole('button', { name: 'はい、取り込む' }).click()
    // S1: 成功直後に別のタブへ移っても、読み直しは行われる(下の waitFor で確かめる)
    await page.getByRole('tab', { name: 'クレジット' }).click()
    await page.waitForFunction(() => window.__beforeReload === undefined, null, { timeout: 5000 })
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('libra')))
    if (after.headHoldMultiplier !== 4) failures.push(`取り込んだ値 ${after.headHoldMultiplier}`)
    if (after.intervalMs !== 3000 || after.debounceMs !== 1200) {
      failures.push(`ファイルにない項目が残らない ${after.intervalMs}/${after.debounceMs}`)
    }
    // ファイルの locale: 'en' は使わず、取り込む前の言語(ja)のまま
    if (after.locale !== 'ja') failures.push(`取り込みで言語が変わった ${after.locale}`)
    const keep = await page.evaluate(() => [
      localStorage.getItem('libra:photo'),
      localStorage.getItem('libra:emergency'),
    ])
    if (!keep[0] || !keep[1]) failures.push('取り込みで画像・緊急の状態が消えた')
    // 保存したファイルそのものも取り込める
    await openDataTab(page)
    await page.locator('input[type="file"]').setInputFiles(saved)
    await page.locator('.data-confirm').waitFor()
    await context.close()
  } catch (error) {
    failures.push(`[data-file-roundtrip] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return failures
}

// M1・M2: 自分が書き出したファイルを、そのまま取り込める(有効な組み合わせ・編集途中のフレーズ)
async function checkReimport(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'libra-data-'))
  try {
    const long = 'あ'.repeat(200)
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `p${i}`, label: `l${i}`, text: `t${i}` }))
    const items = {
      libra: JSON.stringify({
        morseLetterGapMs: 1200,
        morseWordGapMs: 2000,
        phrases: {
          painLocation: [
            { id: 'a', label: '', text: '水がほしい' },
            { id: 'b', label: '', text: '' },
            { id: 'c', label: long, text: 'x' },
            { id: 'd', label: '  ', text: ' ' },
            { id: 'e', label: '水', text: '水' },
            { id: 'e', label: '水', text: '水' },
          ],
          discomfort: many,
        },
      }),
    }
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, { port, items })
    await openDataTab(page)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'ファイルに保存' }).click(),
    ])
    const saved = path.join(tmp, download.suggestedFilename())
    await download.saveAs(saved)
    const data = JSON.parse(fs.readFileSync(saved, 'utf8'))
    if (data.morseLetterGapMs !== 1200 || data.morseWordGapMs !== 2000) {
      failures.push(`書き出しのモールス ${data.morseLetterGapMs}/${data.morseWordGapMs}`)
    }
    await page.locator('input[type="file"]').setInputFiles(saved)
    await page.locator('.data-confirm, .data-status.warn').first().waitFor()
    if ((await page.locator('.data-confirm').count()) === 0) {
      failures.push(`自分で書き出したファイルを取り込めない: ${await page.locator('#data-status').textContent()}`)
    } else {
      await page.getByRole('button', { name: 'はい、取り込む' }).click()
      await page.waitForLoadState('load')
      await page.waitForTimeout(2500)
      const after = await page.evaluate(() => JSON.parse(localStorage.getItem('libra')))
      if (after.morseLetterGapMs !== 1200 || after.morseWordGapMs !== 2000) {
        failures.push(`取り込み後のモールス ${after.morseLetterGapMs}/${after.morseWordGapMs}`)
      }
    }
    await context.close()
  } catch (error) {
    failures.push(`[data-export-reimport] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return failures
}

async function checkFailures(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  try {
    const items = { libra: JSON.stringify({ intervalMs: 3000 }) }
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, { port, items })
    await openDataTab(page)
    const cases = [
      ['empty', '', '空です'],
      ['not-json', '{oops', '読めませんでした'],
      ['esuna', JSON.stringify({ app: 'esuna', version: 1, data: {} }), 'このアプリで保存したファイルではありません'],
      ['range', JSON.stringify({ app: 'libra', version: 1, intervalMs: 99999 }), '正しくありません'],
      ['version', JSON.stringify({ app: 'libra', version: 7 }), '対応していません'],
    ]
    for (const [label, body, message] of cases) {
      await page.locator('input[type="file"]').setInputFiles({
        name: `${label}.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(body),
      })
      await page.waitForFunction(
        (m) => document.querySelector('#data-status')?.textContent?.includes(m),
        message,
        { timeout: 3000 },
      ).catch(() => failures.push(`${label}: 文言に「${message}」が出ない`))
      if ((await page.locator('.data-confirm').count()) !== 0) failures.push(`${label}: 確認が出た`)
    }
    const value = await page.evaluate(() => JSON.parse(localStorage.getItem('libra')).intervalMs)
    if (value !== 3000) failures.push(`失敗なのに保存が変わった ${value}`)
    await context.close()
  } catch (error) {
    failures.push(`[data-import-failures] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkLayout(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const shotDir = process.env.DATA_SHOT_DIR
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true })
  try {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
    ]) {
      for (const fontSize of ['standard', 'xlarge']) {
        const items = { libra: JSON.stringify({ fontSize }) }
        const { context, page } = await newPage(browser, { width, height }, { port, items })
        await openDataTab(page)
        const tag = `${width}x${height} ${fontSize}`
        const m = await page.evaluate(() => {
          const panel = document.querySelector('.caregiver-tabpanel')
          const section = document.querySelector('.data-section')
          const buttons = [...section.querySelectorAll('button')].map((b) => {
            const r = b.getBoundingClientRect()
            return { text: b.textContent, h: r.height, right: r.right }
          })
          return {
            overflowX: panel.scrollWidth - panel.clientWidth,
            sectionOverflow: section.scrollWidth - section.clientWidth,
            panelRight: panel.getBoundingClientRect().right,
            buttons,
            lineBreak: getComputedStyle(section).lineBreak,
            wordBreak: getComputedStyle(section).wordBreak,
          }
        })
        if (m.overflowX > 0 || m.sectionOverflow > 0) failures.push(`${tag}: 横にはみ出す ${m.overflowX}/${m.sectionOverflow}`)
        for (const b of m.buttons) {
          if (b.h < 48) failures.push(`${tag}: ボタン「${b.text}」の高さ ${b.h}`)
          if (b.right > m.panelRight + 1) failures.push(`${tag}: ボタン「${b.text}」が右へはみ出す`)
        }
        if (m.lineBreak !== 'strict') failures.push(`${tag}: line-break ${m.lineBreak}`)
        // S3: 失敗の文が、固定フッターの下に隠れず見えている(フォーカスで見える位置へ寄る)
        const visible = () =>
          page.evaluate(() => {
            const el = document.querySelector('#data-status')
            const r = el.getBoundingClientRect()
            const points = [
              [r.left + 4, r.top + 4],
              [r.left + r.width / 2, r.top + r.height / 2],
              [r.left + 4, r.bottom - 4],
            ]
            const hit = points.every(([x, y]) => {
              const top = document.elementFromPoint(x, y)
              return top && (el === top || el.contains(top))
            })
            return { hit, inView: r.top >= 0 && r.bottom <= window.innerHeight, focused: document.activeElement === el }
          })
        const failFiles = [
          ['esuna', '{"app":"esuna","version":1}', '保存したファイルではありません'],
          ['empty', '', '空です'],
          ['broken', '{not json', '読めませんでした'],
          ['invalid', JSON.stringify({ app: 'libra', version: 1, intervalMs: 99999 }), '正しくありません'],
        ]
        for (const [label, body, message] of failFiles) {
          await page.locator('input[type="file"]').setInputFiles({ name: `${label}.json`, mimeType: 'application/json', buffer: Buffer.from(body) })
          await page.waitForFunction((m) => document.querySelector('#data-status')?.textContent?.includes(m), message)
          await page.waitForTimeout(200)
          const v = await visible()
          if (!v.hit || !v.inView || !v.focused) failures.push(`${tag}: 失敗(${label})の文が見えない ${JSON.stringify(v)}`)
          if (shotDir) await page.screenshot({ path: path.join(shotDir, `data-${width}-${fontSize}-fail-${label}.png`) })
        }
        if (shotDir) {
          await page.locator('.data-section').scrollIntoViewIfNeeded()
          await page.screenshot({ path: path.join(shotDir, `data-${width}-${fontSize}-1.png`) })
          const good = Buffer.from(JSON.stringify({ app: 'libra', version: 1, headHoldMultiplier: 4 }))
          await page.locator('input[type="file"]').setInputFiles({ name: 'libra-2026-12-03.json', mimeType: 'application/json', buffer: good })
          await page.locator('.data-confirm').waitFor()
          await page.waitForTimeout(200)
          await page.screenshot({ path: path.join(shotDir, `data-${width}-${fontSize}-3-confirm.png`) })
        }
        await context.close()
      }
    }
  } catch (error) {
    failures.push(`[data-layout] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

await runChecks(
  [
    { name: 'data-file-roundtrip', run: checkRoundtrip },
    { name: 'data-export-reimport', run: checkReimport },
    { name: 'data-import-failures', run: checkFailures },
    { name: 'data-layout', run: checkLayout },
  ],
  { basePort: 4950 },
)
