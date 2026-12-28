#!/usr/bin/env node
// レイアウト(寸法・重なり・はみ出し・スクロール)の e2e。実描画の computed style・矩形で測る。
//
// 事前に `npm run build` で dist/ を作っておくこと。実行方法は docs/development.md 参照。
//
// - letters-scroll: 文字盤(14 項目)が 15 セル固定格子でスクロールせず、全項目・h1・緊急が画面内に収まる(#121)
// - no-overlap: 案内領域・「介助者用」ボタンがタイルと重ならない
// - heading-fit / xlarge-fit / font-size-monotonic: 見出し・ラベルが収まり、文字サイズが単調に効く
// - issue37-small-viewport / tight-labels-and-ring / preview-two-lines-overlap / morse-legend-fit: 狭い画面・緊急・プレビューの崩れ
// - repeat-pulse-reduced-motion: 「もう一度」の点滅が動きを減らす設定で止まり、続けて押すと枠の太さが変わる
// - message-panel-fixed: 伝達欄の高さと下のタイル位置が内容で変わらず、長文が収まり、内容の色が保たれ白枠が無い(#130・#131・#135)
// - breadcrumb-center: パンくずの家アイコン・項目名・区切りが上下中央に揃い、階層を移っても動かない(#128)
// - home-grid: ホームは 8 項目で空きマス無し(モールス使用でも同じ)。はい と いいえ は同じ段で隣り合う(#126/#127)

import { pathToFileURL } from 'node:url'
import {
  launchBrowser,
  mapLimit,
  panelsWith,
  pressLabel,
  pressLabels,
  runChecks,
  startServer,
} from './lib.mjs'

/**
 * 文字盤の行段階(14 項目)は、スクロールさせず 15 セルの固定格子(縦長 3x5 / 横長 5x3)に全項目を
 * 収める(Issue #121。旧仕様の「下段へ進むと document がスクロールする / 緊急タイルが sticky で残る」
 * 検査(PR#11 再レビュー must-C)は、スクロール自体が無くなったので同等の検査へ書き換えた)。
 * 横向き小画面・縦長の狭い画面でも次を確認する:
 * - document も grid-board もスクロールしない(window.scrollY===0、board の scrollHeight<=clientHeight)
 * - 全タイル(14 項目)とメッセージパネル(h1)がビューポート内にあり、タイル同士が重ならない
 * - 緊急タイルが画面内にあり、末尾の確定へカーソルが進んでもカーソルのタイルが画面内に見える
 * - ラベルは 13px 以上(Issue #34)
 */
async function checkLettersScrollLayout(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    ['844x390', 844, 390],
    ['667x375', 667, 375],
    ['320x568', 320, 568],
  ]

  try {
    for (const [name, width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.addInitScript(() =>
        window.localStorage.setItem(
          'libra',
          JSON.stringify({ intervalMs: 500, headHoldMultiplier: 1 }),
        ),
      )
      await page.goto(base)
      await page.waitForTimeout(300)

      const waitForCursor = (label) =>
        page.waitForFunction(
          (expected) =>
            document.querySelector('.tile.scanning .tile-label')?.textContent === expected,
          label,
          { timeout: 15000 },
        )
      try {
        // ホームは位置でなくカーソルのラベルで待つ(ホームの項目数が変わってもタイミングに依存しない)。
        // 文字盤は #203 段階 6 でホームの「その他」の下へ移った
        await waitForCursor('その他')
        await page.keyboard.press('Space')
        await page.waitForTimeout(200)
        await waitForCursor('文字盤')
        await page.keyboard.press('Space')
        await page.waitForTimeout(200)
        // letters 画面(2 段階文字盤の行段階): 戻る,緊急,1字消す,あ〜わ行,確定(14 項目)。末尾の確定までカーソルを進める
        await waitForCursor('確定')
      } catch (error) {
        failures.push(
          `[letters-scroll ${name}] 確定へカーソルが進まない: ${error.message.split('\n')[0]}`,
        )
        await context.close()
        continue
      }

      const info = await page.evaluate(() => {
        // app-shell の余白は 0 で、fr/minmax の分割計算にサブピクセルの端数(実測 0.3px 程度)が出る。
        // ビューポート境界判定に 1px の許容誤差を持たせる
        const EPSILON = 1
        const inViewport = (r) =>
          r.top >= -EPSILON &&
          r.bottom <= window.innerHeight + EPSILON &&
          r.left >= -EPSILON &&
          r.right <= window.innerWidth + EPSILON
        const scanning = document.querySelector('.tile.scanning')
        const h1 = document.querySelector('h1')
        const board = document.querySelector('.grid-board')
        const tiles = [...board.querySelectorAll('.tile')]
        const rects = tiles.map((t) => t.getBoundingClientRect())
        let overlaps = 0
        for (let i = 0; i < rects.length; i += 1) {
          for (let j = i + 1; j < rects.length; j += 1) {
            const a = rects[i]
            const b = rects[j]
            if (
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
            )
              overlaps += 1
          }
        }
        const emergencyTile = board.querySelector('.tile-emergency')
        return {
          scrollY: window.scrollY,
          docOverflow: document.documentElement.scrollHeight - window.innerHeight,
          boardOverflow: board.scrollHeight - board.clientHeight,
          scanningLabel: scanning?.querySelector('.tile-label')?.textContent,
          scanningInViewport: scanning ? inViewport(scanning.getBoundingClientRect()) : false,
          h1InViewport: h1 ? inViewport(h1.getBoundingClientRect()) : false,
          tileCount: tiles.length,
          outside: tiles
            .filter((t) => !inViewport(t.getBoundingClientRect()))
            .map((t) => t.querySelector('.tile-label')?.textContent),
          overlaps,
          emergencyLabel: emergencyTile?.querySelector('.tile-label')?.textContent,
          emergencyInViewport: emergencyTile
            ? inViewport(emergencyTile.getBoundingClientRect())
            : false,
          minLabelPx: Math.min(
            ...tiles.map((t) =>
              parseFloat(getComputedStyle(t.querySelector('.tile-label')).fontSize),
            ),
          ),
        }
      })

      if (info.scrollY !== 0 || info.docOverflow > 0) {
        failures.push(
          `[letters-scroll ${name}] document がスクロールする(scrollY=${info.scrollY} overflow=${info.docOverflow})`,
        )
      }
      if (info.boardOverflow > 1) {
        failures.push(
          `[letters-scroll ${name}] 文字盤がスクロールする(grid-board の scrollHeight-clientHeight=${info.boardOverflow}px。#121 で固定格子になった)`,
        )
      }
      if (!info.h1InViewport) {
        failures.push(`[letters-scroll ${name}] メッセージパネル(h1)がビューポート外`)
      }
      if (info.tileCount !== 14) {
        failures.push(`[letters-scroll ${name}] 項目が 14 でない(${info.tileCount})`)
      }
      if (info.outside.length > 0) {
        failures.push(`[letters-scroll ${name}] ビューポート外のタイル: ${info.outside.join(',')}`)
      }
      if (info.overlaps > 0) failures.push(`[letters-scroll ${name}] タイル同士が重なっている`)
      if (info.scanningLabel !== '確定' || !info.scanningInViewport) {
        failures.push(`[letters-scroll ${name}] スキャン対象(確定)が画面内に無い`)
      }
      if (info.emergencyLabel !== '緊急' || !info.emergencyInViewport) {
        failures.push(`[letters-scroll ${name}] 緊急タイルが画面内に無い(${info.emergencyLabel})`)
      }
      if (info.minLabelPx < 13) {
        failures.push(
          `[letters-scroll ${name}] ラベル最小 ${info.minLabelPx.toFixed(2)}px(13px 未満)`,
        )
      }

      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }

  return failures
}

/**
 * kako-jun 追加指示: 「介助者用」ボタンは position:fixed をやめ、
 * メッセージ欄右上(.message-panel-controls)へ移した。下部の帯(約130px)は廃止し、
 * タイル領域は画面下端まで使う。このチェックは新配置で以下を確認する:
 * - メッセージ文字(h1)と介助ボタンが重ならない
 * - タイル領域(grid-board)が介助ボタンと重ならない
 *   (overflow:auto でスクロールアウトしている、実際には描画されていないタイルは対象外)
 */
async function checkNoOverlapWithFixedControls(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    ['844x390', 844, 390],
    ['390x844', 390, 844],
    ['1024x768', 1024, 768],
  ]

  function rectsOverlap(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  }

  async function checkScreen(page, name, screenLabel) {
    const info = await page.evaluate(() => {
      const board = document.querySelector('.grid-board')
      const h1 = document.querySelector('h1')
      const button = document.querySelector('.caregiver-button')
      const rectOf = (el) => (el ? el.getBoundingClientRect().toJSON() : null)
      return {
        board: rectOf(board),
        h1: rectOf(h1),
        button: rectOf(button),
        tiles: [...document.querySelectorAll('.grid-board .tile')].map((t) => rectOf(t)),
      }
    })
    if (info.h1 && info.button && rectsOverlap(info.h1, info.button)) {
      failures.push(
        `[overlap ${name} ${screenLabel}] メッセージ文字(h1)が「介助者用」ボタンと重なっている`,
      )
    }
    for (const tile of info.tiles) {
      if (info.board && !rectsOverlap(tile, info.board)) continue // スクロールアウトしている
      if (info.button && rectsOverlap(tile, info.button)) {
        failures.push(`[overlap ${name} ${screenLabel}] タイルが「介助者用」ボタンと重なっている`)
      }
    }
  }

  try {
    for (const [name, width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.goto(`${base}?dev`)
      await page.waitForTimeout(700)
      await checkScreen(page, name, 'home')

      // 文字盤へはラベルの道順で入る(#203 段階 6。ホーム › その他 › 文字盤)
      await pressLabels(page, ['その他', '文字盤'])
      await page.waitForTimeout(300)
      await checkScreen(page, name, 'letters')

      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }

  return failures
}

/**
 * Issue #22 (PR#23 レビュー S1/M1): 上部メッセージ(h1)が 1 行に収まる最大サイズで表示されることを、
 * 実ブラウザの計算済みスタイル・描画行数・はみ出しで確認する。
 * - 通常の伝達結果・やや長い文言: 1 行にできるときは data-fit="single" + white-space:nowrap +
 *   描画行数 1、いずれの場合も .message-panel が横にはみ出さない(scrollWidth <= clientWidth)
 *   (Chromium は字送りを実サイズで整数 px に丸めるため、100px 測定の線形縮尺だけだと
 *   数 px はみ出す。候補サイズでの測り直し(M1 修正)が外れるとここで落ちる)
 * - 短い通常伝達は全 viewport で必ず data-fit="single"
 * - 長文(DOM で h1 を直接長くして resize で再計算させる): data-fit="wrap" で折り返し、固定の高さの
 *   伝達欄に全文が収まる(縦にもはみ出さない・スクロールしない。#131)
 * - Issue #44: 未解除の緊急主文は h1 へ混ぜず、専用 .emergency-status 内に表示する
 */
async function checkHeadingFit(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    ['1024x768', 1024, 768],
    ['844x390', 844, 390],
    ['1920x1080', 1920, 1080],
  ]
  const MEDIUM = '選んだ内容がここに大きく出ますよ、これは少し長めの文です'
  const LONG =
    'とても長いメッセージが入った場合は小さくしても一行に収まらないので折り返す。'.repeat(3)

  const probe = (page) =>
    page.evaluate(() => {
      const h1 = document.querySelector('h1')
      const panel = document.querySelector('.message-panel')
      const range = document.createRange()
      range.selectNodeContents(h1)
      const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
      return {
        text: h1.textContent,
        fit: h1.getAttribute('data-fit'),
        whiteSpace: getComputedStyle(h1).whiteSpace,
        lines: tops.size,
        fontSize: getComputedStyle(h1).fontSize,
        scrollWidth: panel.scrollWidth,
        clientWidth: panel.clientWidth,
        textHeight: h1.getBoundingClientRect().height,
        boxHeight: h1.parentElement.getBoundingClientRect().height,
      }
    })

  const settle = async (page) => {
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(250)
  }

  try {
    for (const [name, width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.goto(`${base}?dev`)
      await page.waitForTimeout(300)
      await pressLabel(page, 'はい') // 「はい」を伝達し、結果パネルを表示する
      await settle(page)

      const checkNoOverflow = (label, info) => {
        if (info.scrollWidth > info.clientWidth) {
          failures.push(
            `[heading-fit ${name} ${label}] .message-panel が横にはみ出している ` +
              `(scrollWidth=${info.scrollWidth} clientWidth=${info.clientWidth} font=${info.fontSize})`,
          )
        }
      }
      const checkSingle = (label, info, required) => {
        if (info.fit !== 'single') {
          if (required)
            failures.push(`[heading-fit ${name} ${label}] data-fit="single" が付いていない`)
          return
        }
        if (info.whiteSpace !== 'nowrap') {
          failures.push(
            `[heading-fit ${name} ${label}] white-space が nowrap ではない(${info.whiteSpace})`,
          )
        }
        if (info.lines !== 1) {
          failures.push(
            `[heading-fit ${name} ${label}] 1 行ではなく ${info.lines} 行で描画されている`,
          )
        }
      }

      // 短い通常伝達
      const initial = await probe(page)
      checkSingle('transmission', initial, true)
      checkNoOverflow('transmission', initial)

      // やや長い文言(DOM で直接差し替え、resize で再計算させる)
      await page.evaluate((text) => {
        document.querySelector('h1').textContent = text
        window.dispatchEvent(new Event('resize'))
      }, MEDIUM)
      await settle(page)
      const medium = await probe(page)
      checkSingle('medium', medium, false)
      checkNoOverflow('medium', medium)

      // 長文: 下限サイズでも 1 行に収まらないので、折り返して大きさを合わせる
      await page.evaluate((text) => {
        document.querySelector('h1').textContent = text
        window.dispatchEvent(new Event('resize'))
      }, LONG)
      await settle(page)
      const long = await probe(page)
      if (long.fit !== 'wrap') {
        failures.push(`[heading-fit ${name} long] 長文なのに data-fit="${long.fit}"(期待 wrap)`)
      }
      if (long.textHeight > long.boxHeight + 0.5) {
        failures.push(
          `[heading-fit ${name} long] 長文が伝達欄に収まらない(h1=${long.textHeight} box=${long.boxHeight})`,
        )
      }
      if (long.whiteSpace === 'nowrap') {
        failures.push(`[heading-fit ${name} long] 長文なのに white-space: nowrap になっている`)
      }
      checkNoOverflow('long', long)
      await context.close()

      // Issue #44: 緊急主文は通常伝達の h1 ではなく専用状態領域に出る
      const emergencyContext = await browser.newContext({ viewport: { width, height } })
      const emergencyPage = await emergencyContext.newPage()
      await emergencyPage.goto(base)
      await emergencyPage.waitForTimeout(300)
      await emergencyPage.keyboard.press('Space')
      await settle(emergencyPage)
      const emergency = await emergencyPage.evaluate(() => {
        const status = document.querySelector('.emergency-status')
        const message = status?.querySelector('.emergency-status-message')
        return {
          text: message?.textContent,
          scrollWidth: status?.scrollWidth ?? 0,
          clientWidth: status?.clientWidth ?? 0,
          ordinaryMessageShown: getComputedStyle(document.querySelector('.message-panel h1'))
            .display,
          ordinaryNone: document.querySelector('.message-panel-none')?.textContent,
        }
      })
      if (emergency.text !== '緊急です。来てください。') {
        failures.push(`[heading-fit ${name} emergency] 専用緊急状態に主文がない(${emergency.text})`)
      }
      if (emergency.scrollWidth > emergency.clientWidth) {
        failures.push(`[heading-fit ${name} emergency] 専用緊急状態が横にはみ出している`)
      }
      if (
        emergency.ordinaryMessageShown !== 'none' ||
        emergency.ordinaryNone !== 'まだ伝えたことはありません。'
      ) {
        failures.push(`[heading-fit ${name} emergency] 未伝達の通常結果パネルが表示されている`)
      }
      await emergencyContext.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }

  return failures
}

/**
 * PR#16 Opus レビュー must-3: 文字サイズ「特大」× 390x844 × 不快画面(8項目)で、
 * タイルのラベルがタイル自身の矩形からはみ出さない(隣セルへ食い込まない)ことを確認する。
 * 固定格子(gridLayout.ts)・container-type:size + cqb clamp・overflow:hiddenの
 * 3段構えの対策がすべて外れた場合にここで検知する。
 */
async function checkLabelsFitAtXlarge(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const page = await context.newPage()
      await page.addInitScript(
        (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
        { intervalMs: 5000, headHoldMultiplier: 1, fontSize: 'xlarge', theme },
      )
      await page.goto(base)
      await page.waitForTimeout(300)
      // カーソルが不快に来るのを待って押す(ホームの項目数は #123 で変わったので、待ち時間の計算でなく
      // カーソルのラベルで待つ。intervalMs を伸ばして、押す瞬間にカーソルが動かないようにしている。
      // 先頭待機は倍率の既定に依存させないため倍率1を明示する。Issue #92)
      await page.waitForFunction(
        () => document.querySelector('.tile.scanning .tile-label')?.textContent === '不快',
        null,
        { timeout: 60000 },
      )
      await page.keyboard.press('Space')
      await page.waitForTimeout(300)
      // 押した項目が実際に不快で、不快画面を検査していること(別の画面を見ていないこと)
      const crumbText = await page.evaluate(
        () => document.querySelector('.screen-breadcrumb')?.textContent ?? '',
      )
      if (!crumbText.includes('不快')) {
        failures.push(
          `[xlarge-fit 390x844 ${theme} discomfort] 不快画面を開けていない(パンくず="${crumbText}")`,
        )
      }

      const { tiles: info, board: boardInfo } = await page.evaluate(() => {
        const rectOf = (el) => (el ? el.getBoundingClientRect().toJSON() : null)
        const board = document.querySelector('.grid-board')
        const boardRect = rectOf(board)
        return {
          board: {
            isFill: board?.classList.contains('grid-fill') ?? false,
            scrollHeight: board?.scrollHeight ?? 0,
            clientHeight: board?.clientHeight ?? 0,
          },
          tiles: [...document.querySelectorAll('.grid-board .tile')].map((tile) => {
            const tileRect = rectOf(tile)
            const label = tile.querySelector('.tile-label')
            return {
              label: label?.textContent,
              tileRect,
              labelRect: rectOf(label),
              visible: tileRect.bottom > boardRect.top + 1 && tileRect.top < boardRect.bottom - 1,
            }
          }),
        }
      })
      // PR#16 再レビュー must-A/B: 8項目以下(この画面=不快、8項目)の画面は、文字サイズが
      // 特大でも常に全面充填(fill)されスクロールが発生しないことを確認する。
      // これが崩れると、巡回中に先頭(緊急)タイルが画面外へ出る恐れがある
      if (!boardInfo.isFill) {
        failures.push(
          `[xlarge-fit 390x844 ${theme} discomfort] 8項目以下の画面なのに grid-fill でない(スクロールモードに落ちている)`,
        )
      }
      if (boardInfo.scrollHeight > boardInfo.clientHeight + 1) {
        failures.push(
          `[xlarge-fit 390x844 ${theme} discomfort] 8項目以下の画面なのにスクロールが発生している ` +
            `(scrollHeight=${boardInfo.scrollHeight} clientHeight=${boardInfo.clientHeight})`,
        )
      }
      for (const t of info) {
        if (!t.visible || !t.labelRect) continue
        const fits =
          t.labelRect.left >= t.tileRect.left - 0.5 &&
          t.labelRect.right <= t.tileRect.right + 0.5 &&
          t.labelRect.top >= t.tileRect.top - 0.5 &&
          t.labelRect.bottom <= t.tileRect.bottom + 0.5
        if (!fits) {
          failures.push(
            `[xlarge-fit 390x844 ${theme} discomfort] ラベル"${t.label}"がタイルからはみ出している ` +
              `(label ${JSON.stringify(t.labelRect)} / tile ${JSON.stringify(t.tileRect)})`,
          )
        }
      }
      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }

  return failures
}

/**
 * PR#16 3巡目 must-3: 文字サイズ設定(標準/大/特大)を上げたときに、タイルのラベル文字が
 * 逆に縮むことがないか(単調性: 標準 ≤ 大 ≤ 特大)を、6画面サイズ × 6画面で確認する。
 * 「見出しの拡大→メッセージ欄が伸びる→格子が縮む→列数反転→タイルの文字が逆に縮む」
 * という連鎖(3巡目で発覚した新規must)の再発を防ぐための回帰チェック。
 * 画面へは、ラベルの道順(lib.mjs の pressLabels。画面に出ているラベルを探して ?dev の
 * 数字キーを押す)で移動する(#203 段階 6)。
 */
async function checkFontSizeMonotonicity(chromium, port) {
  const base = `http://localhost:${port}/?dev`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  // ホーム(緊急/もう一度/はい/いいえ/返事/不快/要望/その他)から、ラベルの道順で各画面へ移動する
  const VPS = [
    [320, 568],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1024, 768],
    [1280, 720],
  ]
  const FONTS = ['standard', 'large', 'xlarge']
  // PR#16 4巡目 should-b: 伝達直後のホーム(伝達欄が出て格子が低くなる)・モールス使用のホーム(段階 6 でも 8 項目)・
  // 痛い(不快→痛い、部位選択画面)・緊急中ホーム(緊急詳細を5件積んでホームへ戻った
  // 状態、emergencyActive のまま)を追加
  const SCREENS = [
    ['home', []],
    ['home+sent', ['はい']],
    // モールス使用でもホームは 8 項目のまま(#203 段階 6。モールスは「その他」の中)
    ['home+morse', [], { morseEnabled: true }],
    ['home+morse+sent', ['はい'], { morseEnabled: true }],
    // 緊急中のホーム(緊急 → 詳細を1つ選んで戻った状態)
    ['home+emergency', ['緊急', '胸が痛い']],
    ['discomfort', ['不快']],
    ['discomfortOther', ['不快', 'その他']],
    ['discomfortMore', ['不快', 'その他', 'その他']],
    ['reply', ['返事']],
    ['replyMore', ['返事', 'その他']],
    ['replyMore2', ['返事', 'その他', 'その他']],
    ['requests', ['要望']],
    ['requestsMore', ['要望', 'その他']],
    ['requestsMore2', ['要望', 'その他', 'その他']],
    ['pain', ['不快', '痛い']],
    ['painIntensity', ['不快', '痛い', '胸']],
    ['urgentDetail', ['緊急']],
    [
      'emerg5(緊急中ホーム)',
      [
        '緊急',
        '胸が痛い',
        '緊急',
        '苦しい',
        '緊急',
        '吐きそう',
        '緊急',
        '痛い',
        '緊急',
        '管が抜けた',
      ],
    ],
    // ホームの「その他」と、その下の画面(#203 段階 6)
    ['homeOther', ['その他']],
    ['feelings', ['その他', '気持ち']],
    ['feelingsMore', ['その他', '気持ち', 'その他']],
    ['greetings', ['その他', 'あいさつ']],
    ['surroundings', ['その他', 'まわり']],
    ['questions', ['その他', '聞きたい']],
    ['letters', ['その他', '文字盤']],
    ['letters-a', ['その他', '文字盤', 'あ行']],
    ['morse', ['その他', '文字盤', 'モールス'], { morseEnabled: true }],
  ]
  // PR#16 4巡目 must-F: --tile-label-font の絶対下限(clamp() の最小値、1.05rem)。
  // セルが小さすぎて label-ratio を上げても既にこの下限に張り付いている場合、
  // 「特大 ≥ 標準×1.15」の判定は意味を持たない(除外する)
  const LABEL_FLOOR_PX = 1.05 * 16

  // 描画されるタイルラベルが設計上存在しない画面。モールスだけが格子ボードを
  // is-hidden で隠してモールスパネルに替える(App.tsx で screen()==='morse' のときだけ付く)。
  // それ以外の画面でラベルが1つも測れないのは異常なので、下のガードで失敗にする
  const NO_VISIBLE_LABEL_SCREENS = ['morse']

  try {
    // 画面サイズごとの検査は互いに独立(context が別)なので、画面サイズ単位で並列に回す(Issue #186)。
    // 検査の内容・基準・失敗メッセージは直列のときと同じ。失敗は画面サイズの並び順にまとめて出す。
    const checkViewport = async ([vw, vh]) => {
      const vpFailures = []
      for (const [screenName, path, extraSettings = {}] of SCREENS) {
        let prevSize = null
        let prevFont = ''
        let standardSize = null
        for (const font of FONTS) {
          const context = await browser.newContext({ viewport: { width: vw, height: vh } })
          const page = await context.newPage()
          await page.addInitScript(
            (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
            { fontSize: font, intervalMs: 5000, ...extraSettings },
          )
          await page.goto(base)
          await page.waitForTimeout(200)
          await pressLabels(page, path)
          await page.waitForTimeout(150)
          // BIZ UDGothic(1ウェイト約2.2MB)の読み込み前はフォールバックフォントで
          // 描画され、行送り・折返しが変わってラベル/見出しの高さが一時的にずれることが
          // ある。document.fonts.ready を待たないと、この読み込みタイミングのブレだけで
          // 誤って「文字サイズを上げたら縮んだ」と判定してしまう(実際のUIロジックの
          // バグではない)
          await page.evaluate(() => document.fonts.ready)
          // PR#16 4巡目 should-b: 1つのラベルだけでなく、画面上の全 .tile-label の
          // 最小値で比較する(should-cのラベルサイズ統一が崩れた場合も検知できるように)。
          // モールス画面は格子ボードを隠し(is-hidden、0×0)モールスパネルに替えるため、DOM に
          // 残る不可視のラベルは「画面上の」ラベルではない。除く(段階 6 でモールス画面を
          // この検査の対象に加えたときに、隠れたボードの computed style を測ってしまっていた)
          const size = await page.evaluate(() => {
            const labels = [...document.querySelectorAll('.tile-label')]
              .filter((el) => {
                const r = el.getBoundingClientRect()
                return r.width > 0 && r.height > 0
              })
              .map((el) => parseFloat(getComputedStyle(el).fontSize))
            return labels.length > 0 ? Math.min(...labels) : null
          })
          // Issue #193: ホームの低いセル(中身の高さ 100px 未満。320x568・360x640 など)は、アイコンを
          // ラベルと同じ行に置く(上に積む高さが無い)。アイコンを隠さないので、ラベルは「アイコン + 4 文字」の
          // 幅の上限(--label-fit-chars の 5.3 文字ぶん。ホームの同じ行のラベルの大きさの上限)で頭打ちになり、
          // 特大でも標準の 1.15 倍に届かない(単調増加は求める)
          const inlineHomeIcon = await page.evaluate(() =>
            [...document.querySelectorAll('.grid-home .tile-icon')].some(
              (el) => getComputedStyle(el).display === 'inline-block',
            ),
          )
          if (font === 'standard') standardSize = size
          // ラベルが全て不可視(0×0)だと size が null になり、単調性・倍率の判定がどちらも
          // 素通りしてしまう。CSS の不具合で格子全体が潰れた場合に空転合格しないよう、
          // ラベルが見えるはずの画面では標準サイズで1つも測れなければ失敗にする
          if (
            font === 'standard' &&
            size == null &&
            !NO_VISIBLE_LABEL_SCREENS.includes(screenName)
          ) {
            vpFailures.push(
              `[monotonic ${vw}x${vh} ${screenName}] 標準サイズで描画されるタイルラベルが1つも無い(単調性・倍率を判定できない)`,
            )
          }
          if (size != null && prevSize != null && size < prevSize - 0.1) {
            vpFailures.push(
              `[monotonic ${vw}x${vh} ${screenName}] ${prevFont}=${prevSize.toFixed(1)}px > ${font}=${size.toFixed(1)}px(文字サイズを上げたのにラベルが縮んだ)`,
            )
          }
          // PR#16 4巡目 should-b: セルの上限(絶対下限floor)に張り付いていない限り、
          // 特大は標準の1.15倍以上になるべき(--label-ratio は標準0.8→特大1.0で
          // 1.25倍差になる設計。1.15はその下に余裕を持たせた下限値)
          if (font === 'xlarge' && size != null && standardSize != null) {
            // 320x568 のホーム(伝達後・モールス使用・緊急中を含む)は、下限に張り付いていても免除しない
            // (以前は下限に固定され、特大にしても文字が変わらなかった)。
            // homeOther(ホームの「その他」の下の画面)は名前が home で始まるが下位画面なので含めない。
            // 他の下位画面と同じく、セルが小さく下限に張り付く場合は免除する(段階 6 で追加した画面)
            const mustGrow =
              vw === 320 &&
              vh === 568 &&
              ['home', 'home+sent', 'home+morse', 'home+morse+sent', 'home+emergency'].includes(
                screenName,
              )
            const atFloor = !mustGrow && standardSize <= LABEL_FLOOR_PX + 0.5
            // ホーム(8 セル。モールス使用でも同じ #203 段階 6)・文字盤(15 セル格子 #121)も他の画面と同じ 1.15 倍を求める
            // (PR #124 レビュー S1。一時 1.05 倍に緩めていたのを、ラベルの式を直して戻した)
            const minRatio = 1.15
            if (!atFloor && !inlineHomeIcon && size < standardSize * minRatio - 0.1) {
              vpFailures.push(
                `[ratio ${vw}x${vh} ${screenName}] 標準=${standardSize.toFixed(1)}px 特大=${size.toFixed(1)}px(${minRatio}倍未満、セル上限張り付きでもない)`,
              )
            }
          }
          prevSize = size
          prevFont = font
          await context.close()
        }
      }
      return vpFailures
    }
    for (const vpFailures of await mapLimit(VPS, checkViewport)) failures.push(...vpFailures)

    // 見出し(h1)のサイズが、文字サイズ設定の影響を受けないことを確認する
    // (3巡目 must-1: h1 は --font-scale の対象外に戻した)。基準値は旧来の式(clamp の上限側)で、
    // Issue #22 の 1 行フィットは「収まらないときだけ」これより縮めるので、
    // 基準値の 0.9〜1.0 倍に収まり、かつ標準/大/特大で同じサイズであることを見る
    const oldH1Expected = [
      { vw: 1024, vh: 768, px: 53.76 },
      { vw: 768, vh: 1024, px: 71.68 },
      { vw: 390, vh: 844, px: 38.4 },
    ]
    for (const { vw, vh, px } of oldH1Expected) {
      const sizes = []
      for (const font of FONTS) {
        const context = await browser.newContext({ viewport: { width: vw, height: vh } })
        const page = await context.newPage()
        await page.addInitScript(
          (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
          { fontSize: font, intervalMs: 5000 },
        )
        await page.goto(base)
        await page.waitForTimeout(200)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(250)
        sizes.push(
          await page.evaluate(() =>
            parseFloat(getComputedStyle(document.querySelector('h1')).fontSize),
          ),
        )
        await context.close()
      }
      if (sizes[0] > px + 0.5 || sizes[0] < px * 0.9) {
        failures.push(
          `[h1-baseline ${vw}x${vh}] h1=${sizes[0].toFixed(2)}px(期待 ${px * 0.9}〜${px}px、旧来の式からずれている)`,
        )
      }
      if (sizes.some((size) => Math.abs(size - sizes[0]) > 0.1)) {
        failures.push(
          `[h1-baseline ${vw}x${vh}] h1 のサイズが文字サイズ設定で変わる(${sizes.map((x) => x.toFixed(2)).join(' / ')})`,
        )
      }
    }

    // PR#16 5巡目 must-G: cqi/cqb係数をブレークポイントごとに戻し、--label-ratioを
    // 標準0.85/大0.93/特大1.0にした後、標準時のラベルサイズが後退していないかを
    // 具体的な下限値で確認する。実測値(このコミット時点)を基準に、4巡目で発生した
    // 22〜28%縮小(390x844で22.0px等)へ戻ったら検知できるよう、実測よりわずかに
    // 低い値を下限にする(rendering jitter の許容と、回帰検知の両立)
    // この表は標準コントラストだけの下限。高コントラストの同等性(標準と同じ大きさ)と、
    // 短い画面の下限(13px)・枠の帯への食い込み0は、別の checkTightScreenLabelsAndRing
    // で検査する(高コントラストの別下限は設けない。標準と等しいことを直接比較する)。
    const standardLabelMinimums = [
      // 実測21.80px。Issue #47 で縦長が 2列×4行の固定格子になり(従来は項目数に応じて3行)、
      // Issue #34 でスキャン枠の厚みぶん余白を取るためセルが低くなった結果。
      // 4巡目の回帰値(22.0px)より下だが、固定格子の仕様上の値なので新しい実測を基準にする
      // ホーム(390x844)。8 セル(2×4、#127)の下限 27 を保つ
      { vw: 390, vh: 844, screenName: 'home', path: [], minPx: 27 },
      // モールス使用でもホームは 8 項目・8 セル(#203 段階 6)。伝達欄が起動時から出ても(#131)、下限 27 を保つ
      { vw: 390, vh: 844, screenName: 'home', path: [], minPx: 27, extra: { morseEnabled: true } },
      { vw: 390, vh: 844, screenName: 'discomfort', path: ['不快'], minPx: 21 },
      // タブレット縦のホームは 2×4(#126 で 3×3 をやめた)。下限は、3×3 だったときの実測
      // (768x1024 37.47 / 820x1180 40.27 / 1024x1366 51.25px)を下回らないこと(旧下限: 768x1024 は 34)
      { vw: 768, vh: 1024, screenName: 'home', path: [], minPx: 37.4 },
      { vw: 820, vh: 1180, screenName: 'home', path: [], minPx: 40.2 },
      { vw: 1024, vh: 1366, screenName: 'home', path: [], minPx: 51.2 },
      // 実測28.79px
      { vw: 1024, vh: 768, screenName: 'discomfort', path: ['不快'], minPx: 27 },
    ]
    for (const { vw, vh, screenName, path, minPx, extra = {} } of standardLabelMinimums) {
      const context = await browser.newContext({ viewport: { width: vw, height: vh } })
      const page = await context.newPage()
      await page.addInitScript(
        (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
        { fontSize: 'standard', intervalMs: 5000, ...extra },
      )
      await page.goto(base)
      await page.waitForTimeout(200)
      await pressLabels(page, path)
      await page.waitForTimeout(150)
      await page.evaluate(() => document.fonts.ready)
      // 数字キーが意図した画面(不快)を開いたことを確かめる(返事と取り違えると別の画面を検査してしまう)
      const crumb = await page.locator('.screen-breadcrumb').textContent()
      const expectedCrumb = screenName === 'home' ? 'ホーム' : '不快'
      if (!(crumb ?? '').trim().endsWith(expectedCrumb)) {
        failures.push(
          `[standard-label-min ${vw}x${vh} ${screenName}] 想定外の画面を検査している(パンくず: ${crumb})`,
        )
      }
      const size = await page.evaluate(() => {
        const labels = [...document.querySelectorAll('.tile-label')].map((el) =>
          parseFloat(getComputedStyle(el).fontSize),
        )
        return labels.length > 0 ? Math.min(...labels) : null
      })
      if (size != null && size < minPx - 0.1) {
        failures.push(
          `[standard-label-min ${vw}x${vh} ${screenName}] 標準=${size.toFixed(2)}px(下限 ${minPx}px を下回った)`,
        )
      }
      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }

  return failures
}

/** Issue #37: 小画面で深いパンくずがグリッド領域を押しつぶさず、重ならない。 */
async function checkIssue37SmallViewport(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 } })
    await page.addInitScript(() => {
      localStorage.setItem(
        'libra',
        JSON.stringify({ intervalMs: 400, headHoldMultiplier: 1, fontSize: 'xlarge' }),
      )
    })
    await page.goto(`http://localhost:${port}/`)
    const select = async (label) => {
      await page.waitForFunction(
        (expected) =>
          document.querySelector('.tile.scanning .tile-label')?.textContent === expected,
        label,
        { timeout: 10000 },
      )
      await page.keyboard.press('Space')
      await page.waitForTimeout(600)
    }
    const checkLayout = async (caseName) => {
      const result = await page.evaluate(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector)
          if (!element || getComputedStyle(element).display === 'none') return null
          const { x, y, width, height, bottom, right } = element.getBoundingClientRect()
          return { x, y, width, height, bottom, right }
        }
        const guide = rect('.screen-guide')
        const accepted = document.querySelector('.selection-confirmation')
        const board = rect('.grid-board')
        const tiles = [...document.querySelectorAll('.grid-board .tile')].map((tile) => {
          const { x, y, width, height, bottom, right } = tile.getBoundingClientRect()
          return { x, y, width, height, bottom, right }
        })
        return {
          guide,
          accepted: Boolean(accepted),
          board,
          tiles,
          viewport: { width: innerWidth, height: innerHeight },
        }
      })
      if (!result.guide || !result.board) {
        failures.push(`[${caseName}] guide or grid is missing`)
        return
      }
      if (result.accepted) {
        failures.push(`[${caseName}] the removed selection strip (#75) is rendered`)
      }
      if (result.guide.bottom > result.board.y) {
        failures.push(`[${caseName}] breadcrumb overlaps the tile grid`)
      }
      if (result.board.height < 100 || result.board.bottom > result.viewport.height + 1) {
        failures.push(`[${caseName}] tile grid is compressed or extends below the viewport`)
      }
      if (
        result.tiles.some(
          (tile) => tile.width <= 0 || tile.height <= 0 || tile.bottom > result.viewport.height + 1,
        )
      ) {
        failures.push(`[${caseName}] one or more tiles are clipped or outside the viewport`)
      }
    }

    await select('不快')
    await select('痛い')
    await select('胸')
    const painPath = await page.locator('.screen-breadcrumb li').allTextContents()
    if (JSON.stringify(painPath) !== JSON.stringify(['ホーム', '不快', '胸', '痛みの強さ'])) {
      failures.push(`[painIntensity] incorrect breadcrumb: ${JSON.stringify(painPath)}`)
    }
    await checkLayout('painIntensity')

    await select('戻る')
    await select('戻る')
    await select('戻る')
    await select('その他')
    await select('文字盤')
    await select('あ行')
    const rowPath = await page.locator('.screen-breadcrumb li').allTextContents()
    if (
      JSON.stringify(rowPath) !==
      JSON.stringify(['ホーム', 'その他', '文字盤', 'あ行', '文字盤・文字'])
    ) {
      failures.push(`[lettersRow] incorrect breadcrumb: ${JSON.stringify(rowPath)}`)
    }
    await checkLayout('lettersRow')
  } catch (error) {
    failures.push(`[issue37-small-viewport] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #34: ラベルは縮めず(下限 13px)、2行ラベルも枠の帯(--scan-ring-inset)へ食い込ませない。
 * ① 568x320・高コントラスト+案内帯最大(最小押下0.5秒/聴覚スキャン/音声full/離して決定)・
 *    緊急+伝達メッセージ表示中の8項目画面(不快): 文字が枠の帯に入らない、ラベル最小px >= 13
 * ② 390x844 home: 高コントラストのON/OFFでラベルpxが等しい(高コントラストで標準より小さくならない)
 * 設定が実際に効いている(data-high-contrast 等)ことも検査し、効いていない測定を通さない。
 */
async function checkTightScreenLabelsAndRing(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const MIN_LABEL_PX = 13
  const maxNotes = {
    minHoldMs: 500,
    auditoryScan: true,
    voiceMode: 'full',
    activateOn: 'release',
  }

  const open = async (viewport, settings) => {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    await page.addInitScript(
      (value) => {
        window.localStorage.removeItem('libra:emergency')
        window.localStorage.setItem('libra', JSON.stringify(value))
      },
      { intervalMs: 5000, morseEnabled: true, ...settings },
    )
    await page.goto(base)
    await page.waitForTimeout(300)
    const applied = await page.evaluate(() => ({
      highContrast: document.documentElement.dataset.highContrast,
      fontSize: document.documentElement.dataset.fontSize,
    }))
    if (
      applied.highContrast !== String(settings.highContrast ?? false) ||
      applied.fontSize !== (settings.fontSize ?? 'standard')
    ) {
      failures.push(`[tight] 設定が反映されていない ${JSON.stringify(applied)}`)
    }
    return { context, page }
  }
  // 離して決定 + 最小押下時間のため、長めに押して離す
  const hold = async (page, label) => {
    const tile = page
      .locator('.grid-board .tile')
      .filter({ has: page.getByText(label, { exact: true }) })
      .first()
    const box = await tile.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(700)
    await page.mouse.up()
    await page.waitForTimeout(900)
  }
  const labelMinPx = (page) =>
    page.evaluate(() =>
      Math.min(
        ...[...document.querySelectorAll('.grid-board .tile .tile-label')].map((el) =>
          Number.parseFloat(getComputedStyle(el).fontSize),
        ),
      ),
    )

  try {
    // ①(緊急詳細を1つだけ選んだ場合と、5件すべて選んだ場合。後者は緊急帯の詳細が最も長い)
    const emergencyPaths = [
      ['緊急', '苦しい', '不快', '痰を取ってほしい', '不快'],
      [
        ...['苦しい', '痛い', '息ができない', '吐きそう', '胸が痛い', '管が抜けた'].flatMap((d) => [
          '緊急',
          d,
        ]),
        '不快',
        '痰を取ってほしい',
        '不快',
      ],
    ]
    for (const path of emergencyPaths) {
      const { context, page } = await open(
        { width: 568, height: 320 },
        { fontSize: 'standard', highContrast: true, ...maxNotes },
      )
      for (const label of path) await hold(page, label)
      const result = await page.evaluate(() => {
        const ringW = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--scan-ring-width'),
        )
        const inset = 4 + ringW + 2
        let worst = 0
        const tiles = [...document.querySelectorAll('.grid-board .tile')]
        for (const tile of tiles) {
          const tr = tile.getBoundingClientRect()
          for (const sel of ['.tile-label', '.tile-detail', '.tile-preview', '.tile-chevron']) {
            const el = tile.querySelector(sel)
            if (!el) continue
            const range = document.createRange()
            range.selectNodeContents(el)
            const r =
              sel === '.tile-chevron' ? el.getBoundingClientRect() : range.getBoundingClientRect()
            const left = sel === '.tile-preview' ? el.getBoundingClientRect().left : r.left
            const right = sel === '.tile-preview' ? el.getBoundingClientRect().right : r.right
            worst = Math.max(
              worst,
              tr.left + inset - left,
              right - (tr.right - inset),
              tr.top + inset - r.top,
              r.bottom - (tr.bottom - inset),
            )
          }
        }
        return {
          count: tiles.length,
          worst,
          emergency: !!document.querySelector('.emergency-status'),
          emergencyHeight:
            document.querySelector('.emergency-status')?.getBoundingClientRect().height ?? 0,
          sizes: new Set(tiles.map((t) => `${t.offsetWidth}x${t.offsetHeight}`)).size,
        }
      })
      const px = await labelMinPx(page)
      if (result.count !== 8 || !result.emergency) {
        failures.push(
          `[tight 568x320] 想定の状態(緊急+8項目)に到達していない(緊急帯 ${result.emergencyHeight}px) ${JSON.stringify(result)}`,
        )
      }
      if (result.sizes !== 1) failures.push(`[tight 568x320] 全タイルが同サイズでない`)
      // 短い画面の緊急帯は、詳細が長くても1行に保つ(2行に戻るとセルが低くなる)。解除ボタンの 48px が最小の高さ(#203)
      if (result.emergencyHeight > 50) {
        failures.push(
          `[tight 568x320] 緊急帯が1行でない(高さ ${result.emergencyHeight.toFixed(1)}px)`,
        )
      }
      if (result.worst > 0.5) {
        failures.push(`[tight 568x320] 文字が枠の帯へ ${result.worst.toFixed(1)}px 食い込んでいる`)
      }
      if (px < MIN_LABEL_PX) {
        failures.push(`[tight 568x320] ラベル最小 ${px.toFixed(2)}px(下限 ${MIN_LABEL_PX}px 未満)`)
      }
      await context.close()
    }
    // ③ 最小セル(PR #124 レビュー S2): 320x568・特大・高コントラスト・緊急詳細5件+伝達(はい)のホーム。
    // ホームは 8 セル(モールス使用でも同じ。#203 段階 6)でアイコン付き。ラベルは 13px 以上・1 行・枠の帯へ食い込まない
    {
      const { context, page } = await open(
        { width: 320, height: 568 },
        { fontSize: 'xlarge', highContrast: true, ...maxNotes },
      )
      for (const d of ['苦しい', '痛い', '息ができない', '吐きそう', '胸が痛い', '管が抜けた']) {
        await hold(page, '緊急')
        await hold(page, d)
      }
      await hold(page, 'はい')
      const result = await page.evaluate(() => {
        const ringW = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--scan-ring-width'),
        )
        const inset = 4 + ringW + 2
        let worst = 0
        let maxLines = 0
        const tiles = [...document.querySelectorAll('.grid-board .tile')]
        for (const tile of tiles) {
          const tr = tile.getBoundingClientRect()
          for (const sel of ['.tile-label', '.tile-preview', '.tile-chevron']) {
            const el = tile.querySelector(sel)
            if (!el) continue
            const range = document.createRange()
            range.selectNodeContents(el)
            const r =
              sel === '.tile-chevron' ? el.getBoundingClientRect() : range.getBoundingClientRect()
            const left = sel === '.tile-preview' ? el.getBoundingClientRect().left : r.left
            const right = sel === '.tile-preview' ? el.getBoundingClientRect().right : r.right
            worst = Math.max(
              worst,
              tr.left + inset - left,
              right - (tr.right - inset),
              tr.top + inset - r.top,
              r.bottom - (tr.bottom - inset),
            )
          }
          // ラベルの文字の行数(アイコンは数えない)
          const tops = new Set()
          const walker = document.createTreeWalker(
            tile.querySelector('.tile-label'),
            NodeFilter.SHOW_TEXT,
          )
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const range = document.createRange()
            range.selectNodeContents(n)
            for (const rect of range.getClientRects()) {
              if (rect.width > 0) tops.add(Math.round(rect.top))
            }
          }
          maxLines = Math.max(maxLines, tops.size)
        }
        const first = tiles[0]?.getBoundingClientRect()
        return {
          details: document.querySelectorAll('.emergency-details li').length,
          sent: document.querySelector('.message-panel h1')?.textContent ?? '',
          home: (document.querySelector('.screen-breadcrumb')?.textContent ?? '').trim(),
          cell: first ? `${first.width.toFixed(1)}x${first.height.toFixed(1)}` : '',
          worst,
          maxLines,
        }
      })
      const px = await labelMinPx(page)
      const name = '[tight 320x568 特大 高コントラスト 緊急6件+伝達 ホーム]'
      if (result.details !== 6 || result.sent !== 'はい。' || result.home !== 'ホーム') {
        failures.push(`${name} 想定の状態に到達していない ${JSON.stringify(result)}`)
      }
      if (px < MIN_LABEL_PX) {
        failures.push(`${name} ラベル最小 ${px.toFixed(2)}px(下限 ${MIN_LABEL_PX}px 未満)`)
      }
      if (result.maxLines > 1) failures.push(`${name} ラベルが ${result.maxLines} 行になった`)
      if (result.worst > 0.5) {
        failures.push(`${name} 文字が枠の帯へ ${result.worst.toFixed(1)}px 食い込んでいる`)
      }
      console.log(`${name} セル ${result.cell} ラベル最小 ${px.toFixed(2)}px`)
      await context.close()
    }
    // ④ 最小セルの下の画面(#203 段階 7): 320x568・特大・高コントラストで 不快 › その他 › その他。
    // ラベル幅の規則(アイコンと同じ行のパネルは 5.3 文字)と絵を縮める規則を下の画面にも広げたので、
    // ホームと同じく、ラベルは 13px 以上で枠の帯へ食い込まないことを確かめる
    {
      const { context, page } = await open(
        { width: 320, height: 568 },
        { fontSize: 'xlarge', highContrast: true, ...maxNotes },
      )
      for (const label of ['不快', 'その他', 'その他']) await hold(page, label)
      const result = await page.evaluate(() => {
        const ringW = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--scan-ring-width'),
        )
        const inset = 4 + ringW + 2
        let worst = 0
        const tiles = [...document.querySelectorAll('.grid-board .tile')]
        for (const tile of tiles) {
          const tr = tile.getBoundingClientRect()
          for (const sel of ['.tile-label', '.tile-preview', '.tile-chevron', '.tile-icon']) {
            const el = tile.querySelector(sel)
            if (!el) continue
            const range = document.createRange()
            range.selectNodeContents(el)
            const r =
              sel === '.tile-chevron' || sel === '.tile-icon'
                ? el.getBoundingClientRect()
                : range.getBoundingClientRect()
            worst = Math.max(
              worst,
              tr.left + inset - r.left,
              r.right - (tr.right - inset),
              tr.top + inset - r.top,
              r.bottom - (tr.bottom - inset),
            )
          }
        }
        return {
          count: tiles.length,
          crumb: (document.querySelector('.screen-breadcrumb')?.textContent ?? '').trim(),
          worst,
        }
      })
      const px = await labelMinPx(page)
      const name = '[tight 320x568 特大 高コントラスト 下の画面(不快 › その他 › その他)]'
      if (result.count !== 8 || !result.crumb.endsWith('その他')) {
        failures.push(
          `${name} 想定の状態(8項目の下の画面)に到達していない ${JSON.stringify(result)}`,
        )
      }
      if (px < MIN_LABEL_PX) {
        failures.push(`${name} ラベル最小 ${px.toFixed(2)}px(下限 ${MIN_LABEL_PX}px 未満)`)
      }
      if (result.worst > 0.5) {
        failures.push(`${name} 文字や絵が枠の帯へ ${result.worst.toFixed(1)}px 食い込んでいる`)
      }
      console.log(`${name} ラベル最小 ${px.toFixed(2)}px`)
      await context.close()
    }
    // ②(390x844 は枠9px・幅で頭打ち、768x1024 は枠9px・高さで頭打ち。補正が無いと 0.8〜1.2px 以上小さくなる。
    // 高コントラストは区切り線が太くセルが約1px低くなるため、許容は 0.5px)
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      const sizes = {}
      for (const highContrast of [false, true]) {
        const { context, page } = await open(viewport, { fontSize: 'standard', highContrast })
        sizes[highContrast] = await labelMinPx(page)
        await context.close()
      }
      if (sizes[true] < sizes[false] - 0.5) {
        failures.push(
          `[tight ${viewport.width}x${viewport.height} home] 高コントラストで標準より小さい(標準 ${sizes[false].toFixed(2)}px / 高コントラスト ${sizes[true].toFixed(2)}px)`,
        )
      }
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #71: 予告(.tile-preview)が2行モードのセルで、遷移タイルの「ラベルの行矩形」「予告の行矩形」
 * 「山形アイコン(.tile-chevron)の矩形」が互いに交差しないことを検査する(Range.getClientRects() の
 * 文字の行矩形で測る。要素矩形ではない)。予告は全幅を使い、2行モードでは山形アイコンの方を
 * 予告の上端より上へ寄せる(Issue #82)。その寄せを外すと、2行目が出た予告の1行目が右端の
 * アイコンの列へ届いて落ちる。
 * 検査した状態に2行モードの遷移タイルが1つも無いと、検査が空振りなので失敗にする。
 */
async function checkTilePreviewTwoLineOverlap(chromium, port) {
  const base = `http://localhost:${port}/`
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const maxNotes = { minHoldMs: 500, auditoryScan: true, voiceMode: 'full', activateOn: 'release' }
  const fivePath = [
    ...['苦しい', '痛い', '息ができない', '吐きそう', '胸が痛い', '管が抜けた'].flatMap((d) => [
      '緊急',
      d,
    ]),
    '不快',
    '痰を取ってほしい',
    '不快',
  ]
  // [名前, viewport, 設定, 押すタイルの列, 最後に「戻る」でホームへ戻るか, 2行モードが無くてもよいか]
  // 伝達欄が起動時から常に出る(#131)ことと、押し方の案内の行(#134)で格子が低くなり、いくつかの寸法は
  // 2 行モードの高さに届かず 1 行になる(「狭いときは1行」の仕様どおり)。その寸法も重なりの検査は続け
  // (1 行でも検査する)、2 行モードの検査は同じ幅で少し高い寸法で行う(空振りは失敗のまま)
  const emergencySettings = { fontSize: 'xlarge', highContrast: true, ...maxNotes }
  // ホームは 8 セル格子(縦 2×4)。特大で 2 行モードになりやすい 8 セルの不快画面でも検査する
  const discomfort = { fontSize: 'xlarge' }
  const standard = { fontSize: 'standard' }
  const size = (width, height) => ({ width, height })
  const emergencyHome = '特大 高コントラスト 緊急詳細5件+伝達 ホーム'
  const cases = [
    [
      '390x844 特大 高コントラスト 緊急詳細5件+伝達 ホーム',
      { width: 390, height: 844 },
      { fontSize: 'xlarge', highContrast: true, ...maxNotes },
      fivePath,
      true,
      true,
    ],
    // #131 で伝達欄が起動時から常に出るので、この寸法と下の 320x520・320x620 は 2 行モードの高さに届かない。
    // 1 行でも重なりの検査は続け、2 行モードは同じ幅の少し高い寸法で必ず検査する(空振りは失敗のまま)
    [
      '390x1040 特大 高コントラスト 緊急詳細6件+伝達 ホーム',
      { width: 390, height: 1040 },
      { fontSize: 'xlarge', highContrast: true, ...maxNotes },
      fivePath,
      true,
    ],
    // 狭い画面のホームは、320x480 の特大ではセルが低く 2 行モードにならない
    // (実測: 遷移タイル 4 つ・2 行モード 0)。同じ狭さ・特大で 2 行モードになる 8 セルの不快画面で検査する
    // #134 の押し方の案内は 320px 幅で 2 行になり、格子が約 37px 低くなる。320x480 の特大(不快)と 320x568 の
    // ホームは 2 行モードの高さに届かず 1 行になる(「狭いときは1行」の仕様どおり)。元の寸法は重なりの検査を
    // 続け(1 行でも検査する)、2 行モードの検査は、同じ幅で 2 行になる少し高い寸法で行う(空振りは失敗のまま)
    [
      '320x480 特大 不快',
      { width: 320, height: 480 },
      { fontSize: 'xlarge' },
      ['不快'],
      false,
      true,
    ],
    ['320x568 標準 ホーム', { width: 320, height: 568 }, { fontSize: 'standard' }, [], false, true],
    [
      '320x520 特大 不快',
      { width: 320, height: 520 },
      { fontSize: 'xlarge' },
      ['不快'],
      false,
      true,
    ],
    ['320x640 特大 不快', { width: 320, height: 640 }, { fontSize: 'xlarge' }, ['不快'], false],
    ['320x620 標準 ホーム', { width: 320, height: 620 }, { fontSize: 'standard' }, [], false, true],
    ['320x740 標準 ホーム', { width: 320, height: 740 }, { fontSize: 'standard' }, [], false],
    [
      '844x390 特大 高コントラスト 緊急詳細5件+伝達 不快',
      { width: 844, height: 390 },
      { fontSize: 'xlarge', highContrast: true, ...maxNotes },
      fivePath,
      false,
    ],
  ]
  const hold = async (page, label) => {
    const tile = page
      .locator('.grid-board .tile')
      .filter({ has: page.getByText(label, { exact: true }) })
      .first()
    const box = await tile.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(700)
    await page.mouse.up()
    await page.waitForTimeout(900)
  }
  try {
    for (const [name, viewport, settings, path, goHome, oneLineAllowed] of cases) {
      const context = await browser.newContext({ viewport })
      const page = await context.newPage()
      await page.addInitScript(
        (value) => {
          window.localStorage.removeItem('libra:emergency')
          window.localStorage.setItem('libra', JSON.stringify(value))
        },
        { intervalMs: 60000, morseEnabled: true, ...settings },
      )
      await page.goto(base)
      await page.waitForTimeout(300)
      for (const label of path) await hold(page, label)
      if (goHome) await hold(page, '戻る')
      // BIZ UDGothic の読み込み前は代替フォントで折り返しが変わるので、測定の直前に待つ
      await page.evaluate(() => document.fonts.ready)
      const result = await page.evaluate(() => {
        // 見えている行だけ: 要素の箱の外(-webkit-line-clamp で隠れた行)は除き、箱でクリップする
        const lines = (el) => {
          const r = document.createRange()
          r.selectNodeContents(el)
          const box = el.getBoundingClientRect()
          return [...r.getClientRects()]
            .filter(
              (x) =>
                x.width > 0 &&
                x.height > 0 &&
                x.top >= box.top - 0.5 &&
                x.bottom <= box.bottom + 0.5,
            )
            .map((x) => ({
              left: Math.max(x.left, box.left),
              right: Math.min(x.right, box.right),
              top: x.top,
              bottom: x.bottom,
            }))
        }
        const hit = (a, b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.01 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01
        const out = { twoLine: 0, nav: 0, bad: [] }
        for (const tile of document.querySelectorAll('.grid-board .tile-nav')) {
          const label = tile.querySelector('.tile-label')
          const preview = tile.querySelector('.tile-preview')
          const chevron = tile.querySelector('.tile-chevron')
          if (!label || !preview || !chevron) continue
          out.nav += 1
          // 2行モード = @container 内で white-space: normal になっている(display は flow-root と報告される)
          if (getComputedStyle(preview).whiteSpace !== 'normal') continue
          out.twoLine += 1
          const c = chevron.getBoundingClientRect()
          const ll = lines(label)
          const pl = lines(preview)
          const name = label.textContent
          if (pl.some((p) => hit(p, c))) out.bad.push(`${name}: 予告の行とアイコン`)
          if (ll.some((l) => hit(l, c))) out.bad.push(`${name}: ラベルの行とアイコン`)
          if (ll.some((l) => pl.some((p) => hit(l, p))))
            out.bad.push(`${name}: ラベルの行と予告の行`)
        }
        return out
      })
      console.log(
        `[preview-two-lines ${name}] 遷移タイル ${result.nav}・2行モード ${result.twoLine}`,
      )
      if (result.nav === 0 || (result.twoLine === 0 && !oneLineAllowed)) {
        failures.push(
          `[preview-two-lines ${name}] 2行モードの遷移タイルが無い(検査が空振り) ${JSON.stringify(result)}`,
        )
      }
      for (const b of result.bad) failures.push(`[preview-two-lines ${name}] 行矩形が交差 ${b}`)
      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// Issue #46/#57: モールス凡例(.morse-legend)が固定パネル(.morse-panel, overflow:hidden)の中に
// 収まり、文字が切れないことを実描画で確認する。本人はスクロールできないため全項目が見える必要がある。
// 句点・符号の注記で行が増えても、高コントラスト+緊急中+押下時間の下限あり(凡例が最も多い)でも
// 下端に余白(3px以上)が残り、パネルがはみ出し(scrollHeight>clientHeight)ていないことを測る。
// #174: 改行は文節(.morse-phrase)の間だけ(全部の文字が文節の中にあり、文節は 1 行で項目の幅に収まる)。
// 文字は 12px 以上。低くて幅 480px 以上の画面では 1 列で、2 行になる項目は緊急の説明の 1 つまで。
async function checkMorseLegendFit(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    [568, 320],
    [844, 390],
    [667, 375],
    [480, 320],
    [320, 480],
    [320, 568],
    [390, 844],
    [1024, 768],
  ]
  try {
    for (const [width, height] of viewports) {
      for (const highContrast of [false, true]) {
        for (const emergency of [false, true]) {
          const name = `${width}x${height} ${highContrast ? 'HC' : 'normal'} ${emergency ? 'emergency' : 'calm'}`
          const context = await browser.newContext({ viewport: { width, height } })
          const page = await context.newPage()
          await page.addInitScript(
            (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
            {
              intervalMs: 60000,
              debounceMs: 0,
              minHoldMs: 500,
              morseEnabled: true,
              voiceMode: 'off',
              fontSize: 'xlarge',
              highContrast,
            },
          )
          await page.goto(`http://localhost:${port}/`)
          await page.waitForTimeout(300)
          // 押下時間の下限があるので、タップも下限以上押し続ける
          const hold = async (label) => {
            const tile = page
              .locator('.grid-board .tile', {
                has: page.locator('.tile-label', { hasText: new RegExp(`^${label}$`) }),
              })
              .first()
            const box = await tile.boundingBox()
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
            await page.mouse.down()
            await page.waitForTimeout(650)
            await page.mouse.up()
            await page.waitForTimeout(150)
          }
          try {
            if (emergency) {
              await hold('緊急')
              await hold('苦しい')
            }
            // モールスは #239 段 3 で ホーム › その他 › 文字盤 の中へ移った
            await hold('その他')
            await hold('文字盤')
            await hold('モールス')
            await page.waitForSelector('.morse-legend', { timeout: 3000 })
            // 確定した文字が長く、符号を入力中の状態(確定文字の欄が一番高くなる)で測る
            await page.evaluate(() => {
              document.querySelector('.morse-text span').textContent =
                'あいうえおかきくけこ'.repeat(6)
              document.querySelector('.morse-code').textContent = '・ ・ ・ － － － ・ ・'
            })
            const m = await page.evaluate(() => {
              const panel = document.querySelector('.morse-panel')
              const legend = document.querySelector('.morse-legend')
              const items = [...legend.querySelectorAll('li')]
              const phrases = [...legend.querySelectorAll('.morse-phrase')]
              const walker = document.createTreeWalker(legend, NodeFilter.SHOW_TEXT)
              const loose = []
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.data.trim() && !node.parentElement.closest('.morse-phrase')) {
                  loose.push(node.data)
                }
              }
              return {
                loose,
                brokenPhrases: phrases
                  .filter(
                    (p) =>
                      // 行の数は矩形の上端の種類で数える(<b> を含むと同じ行でも矩形が複数返る)
                      new Set([...p.getClientRects()].map((r) => Math.round(r.top))).size !== 1 ||
                      p.getBoundingClientRect().right >
                        p.closest('li').getBoundingClientRect().right + 0.5,
                  )
                  .map((p) => p.textContent),
                fontSize: parseFloat(getComputedStyle(legend).fontSize),
                itemLines: items.map((li) =>
                  Math.round(
                    li.getBoundingClientRect().height / parseFloat(getComputedStyle(li).lineHeight),
                  ),
                ),
                panelBottom: panel.getBoundingClientRect().bottom,
                legendBottom: Math.max(...items.map((li) => li.getBoundingClientRect().bottom)),
                slack: panel.scrollHeight - panel.clientHeight,
                clippedItems: items.filter((li) => li.scrollHeight > li.clientHeight + 1).length,
                viewportHeight: window.innerHeight,
                items: items.length,
              }
            })
            if (m.items < 9) failures.push(`[morse-legend ${name}] 凡例が${m.items}行しかない`)
            if (m.loose.length > 0) {
              failures.push(`[morse-legend ${name}] 文節の外に文字がある(${m.loose.join(' / ')})`)
            }
            if (m.brokenPhrases.length > 0) {
              failures.push(
                `[morse-legend ${name}] 文節が途中で改行するか項目からはみ出す(${m.brokenPhrases.join(' / ')})`,
              )
            }
            if (m.fontSize < 12) failures.push(`[morse-legend ${name}] 文字が ${m.fontSize}px`)
            if (height <= 500 && width >= 480) {
              const extra = m.itemLines.reduce((sum, lines) => sum + lines - 1, 0)
              if (extra > 1) {
                failures.push(`[morse-legend ${name}] 改行が多い(各項目の行数 ${m.itemLines})`)
              }
            }
            if (m.slack > 0) {
              failures.push(
                `[morse-legend ${name}] 固定パネルがはみ出している(scrollHeight-clientHeight=${m.slack}px)`,
              )
            }
            if (m.legendBottom > m.panelBottom - 3) {
              failures.push(
                `[morse-legend ${name}] 凡例の下端(${m.legendBottom.toFixed(1)}px)がパネル下端(${m.panelBottom.toFixed(1)}px)に余白なく接している`,
              )
            }
            if (m.panelBottom > m.viewportHeight + 1) {
              failures.push(`[morse-legend ${name}] パネルが画面外へはみ出している`)
            }
            if (m.clippedItems > 0) {
              failures.push(`[morse-legend ${name}] 文字が切れている行が${m.clippedItems}行ある`)
            }
          } catch (error) {
            failures.push(`[morse-legend ${name}] ${error.message.split('\n')[0]}`)
          }
          await context.close()
        }
      }
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * 実機フィードバック(#108〜#123)のうち、実描画でしか確かめられない見た目を、計算済みスタイルと矩形で測る。
 * - #114: 「直前に伝えたこと」の枠が、パンくず・案内欄より上にある
 * - #109: 「介助者用」ボタンの上・右・下の余白が同じ(--guide-pad: 標準 10px / 狭い・低い画面 4px)で、
 *         見た目(面の色・文字色・角丸 8px・太字・1.125rem)がメニュー内の「閉じる」と同じ
 * - #113: パンくず先頭の家アイコンが文字と同じ色・高さ。パンくずと指示文の間隔が 10px(高さ 500px 以下は 4px)
 * - #115: ホームの全タイルのアイコンが見えていて、色は文字と同じ
 * - #120/#129: 履歴が 2 件になると左向きの矢印だけが見え(display:none でない)、押すと
 *         「過去に伝えたこと　1件前」になって右向きだけになる。矢印の出入りで中央の文字の位置・大きさは
 *         変わらない。矢印は見出しの文字(h1)と重ならず、44px 以上の押せる大きさがある
 * - #122: 好きな画像が「介助者用」ボタンの左に見え、ボタン・タイルと重ならず、ホームの全セルが画面内に収まる
 */
async function checkRealDeviceFeedbackLayout(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  // 1x1 の PNG(縦横比 1:1。表示の高さは CSS の clamp で決まる)
  const PHOTO =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const viewports = [
    // [名前, 幅, 高さ, 期待する --guide-pad, 期待するパンくず→指示文の間隔]
    ['1024x768', 1024, 768, 10, 10],
    ['1280x800', 1280, 800, 10, 10],
    ['390x844', 390, 844, 4, 10],
    ['844x390', 844, 390, 4, 4],
    ['320x568', 320, 568, 4, 10],
    ['568x320', 568, 320, 4, 4],
  ]
  const EPS = 1
  const guideBorder = 1
  // WCAG の相対輝度とコントラスト比(theme.e2e.mjs の scan-ring-surface と同じ物差し)
  const parseRgb = (s) => (String(s).match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  const luminance = ([r, g, b]) => {
    const f = (v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const contrastRatio = (a, b) => {
    const [l1, l2] = [luminance(a), luminance(b)]
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }
  // 段階 7 で絵が採用済みのホーム項目(レジストリの 9 種のうちホームに出る 6 つ)。
  // 返事(reply)・その他(more)はキーはあるが絵が未採用なので、まだ出ない(§6.1)
  const HOME_ICON_LABELS = ['緊急', 'もう一度', 'はい', 'いいえ', '不快', '要望']
  const HOME_NO_ICON_LABELS = ['返事', 'その他']
  // #192: 画像は背景(レイアウトに参加しない)。画像なしの案内欄の高さ・案内文の位置と大きさを覚え、画像ありと比べる
  const noPhotoBaseline = new Map()
  try {
    for (const [name, width, height, guidePad, crumbGap] of viewports) {
      for (const withPhoto of [false, true]) {
        const label = `${name}${withPhoto ? ' 画像あり' : ''}`
        const context = await browser.newContext({ viewport: { width, height } })
        const page = await context.newPage()
        await page.addInitScript(
          ({ photo }) => {
            window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 60000 }))
            if (photo) window.localStorage.setItem('libra:photo', photo)
          },
          { photo: withPhoto ? PHOTO : null },
        )
        try {
          await page.goto(`http://localhost:${port}/?dev`)
          await page.evaluate(() => document.fonts.ready)
          await page.waitForTimeout(700)

          // ---- 伝達 2 件(はい → いいえ)で、直前の伝達の枠と履歴の矢印を出す ----
          await pressLabel(page, 'はい')
          await page.waitForTimeout(700)
          await pressLabel(page, 'いいえ')
          await page.waitForTimeout(700)

          const m = await page.evaluate(async () => {
            const rect = (el) => (el ? el.getBoundingClientRect().toJSON() : null)
            const cs = (el) => (el ? getComputedStyle(el) : null)
            // #203 段階 7(§6.4): アイコンは黒単色のラスター画像 + CSS filter になったので、
            // SVG の stroke では色を読めない。テーマ×高コントラスト×スキャンの各組合せで、
            // 実際に掛かる filter を canvas にも掛けて描き、不透明な画素の色を取り、
            // その状態でのタイルの面色と一緒に返す(コントラスト判定は Node 側)。
            // 絵が出ていないタイル(未採用キー・キー無し)は null
            // 描く元は、表示中の画像そのもの(picture が選んだ img.currentSrc。Chromium では
            // WebP)を読み直した probe(下の return 直前で用意する)。img 要素の src は PNG
            // フォールバックなので、そちらを描くと表示と違う画素を測ることになる
            const iconProbes = new Map()
            const sampleTileIcon = (tile) => {
              const picture = tile.querySelector('.tile-icon')
              const img = picture?.querySelector('img')
              if (!picture || !img || !img.complete || img.naturalWidth === 0) return null
              const root = document.documentElement
              const savedTheme = root.dataset.theme
              const savedHc = root.dataset.highContrast
              const wasScanning = tile.classList.contains('scanning')
              const samples = []
              try {
                for (const theme of ['light', 'dark']) {
                  for (const hc of ['false', 'true']) {
                    for (const scan of [false, true]) {
                      root.dataset.theme = theme
                      root.dataset.highContrast = hc
                      tile.classList.toggle('scanning', scan)
                      const source = iconProbes.get(tile) ?? img
                      const canvas = document.createElement('canvas')
                      canvas.width = source.naturalWidth
                      canvas.height = source.naturalHeight
                      const ctx = canvas.getContext('2d', { willReadFrequently: true })
                      ctx.filter = getComputedStyle(picture).filter || 'none'
                      ctx.drawImage(source, 0, 0)
                      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
                      let color = null
                      for (let i = 0; i < data.length; i += 4) {
                        if (data[i + 3] >= 200) {
                          color = [data[i], data[i + 1], data[i + 2]]
                          break
                        }
                      }
                      samples.push({
                        theme,
                        hc,
                        scan,
                        color,
                        surface: getComputedStyle(tile).backgroundColor,
                      })
                    }
                  }
                }
              } finally {
                if (savedTheme === undefined) delete root.dataset.theme
                else root.dataset.theme = savedTheme
                if (savedHc === undefined) delete root.dataset.highContrast
                else root.dataset.highContrast = savedHc
                tile.classList.toggle('scanning', wasScanning)
              }
              return samples
            }
            const guide = document.querySelector('.screen-guide')
            const button = document.querySelector('.caregiver-button')
            const panel = document.querySelector('.message-panel')
            const crumbList = document.querySelector('.screen-breadcrumb')
            const crumbFirst = document.querySelector('.screen-breadcrumb li')
            const homeIcon = document.querySelector('.screen-breadcrumb .breadcrumb-home')
            const h2 = document.querySelector('.screen-guide h2')
            const h1 = document.querySelector('.message-panel h1')
            const photo = document.querySelector('.guide-photo')
            const arrows = [...document.querySelectorAll('.message-panel .history-nav')]
            const tiles = [...document.querySelectorAll('.grid-board .tile')]
            const buttonStyle = cs(button)
            // 表示中の画像(currentSrc)を読み直してサンプリング元を用意する
            for (const t of tiles) {
              const img = t.querySelector('.tile-icon img')
              if (!img || !img.currentSrc) continue
              const probe = new Image()
              probe.src = img.currentSrc
              try {
                await probe.decode()
              } catch {
                // 読み直せなければ probe を登録せず、sampleTileIcon 側で img に戻す
              }
              if (probe.naturalWidth > 0) iconProbes.set(t, probe)
            }
            return {
              guide: rect(guide),
              guidePadVar: parseFloat(cs(guide).getPropertyValue('--guide-pad')),
              button: rect(button),
              buttonStyle: {
                bg: buttonStyle.backgroundColor,
                color: buttonStyle.color,
                radius: buttonStyle.borderTopLeftRadius,
                weight: buttonStyle.fontWeight,
                size: buttonStyle.fontSize,
              },
              panel: rect(panel),
              panelBeforeGuide: Boolean(
                panel.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING,
              ),
              crumbList: rect(crumbList),
              h2: rect(h2),
              crumbColor: cs(crumbFirst).color,
              crumbFont: parseFloat(cs(crumbFirst).fontSize),
              homeIcon: rect(homeIcon),
              homeIconDisplay: cs(homeIcon)?.display,
              homeIconStroke: cs(homeIcon)?.stroke,
              h1: rect(h1),
              h1Font: cs(h1).fontSize,
              panelLabel: document.querySelector('.message-panel-label')?.textContent,
              arrows: arrows.map((a) => ({
                rect: rect(a),
                display: cs(a).display,
                visibility: cs(a).visibility,
                disabled: a.disabled,
                label: a.getAttribute('aria-label'),
              })),
              photo: rect(photo),
              photoDisplay: cs(photo)?.display,
              photoStyle: photo
                ? {
                    mask: cs(photo).maskImage || cs(photo).webkitMaskImage,
                    pointerEvents: cs(photo).pointerEvents,
                    objectFit: cs(photo).objectFit,
                    radius: cs(photo).borderTopLeftRadius,
                  }
                : null,
              tiles: tiles.map((t) => ({
                label: t.querySelector('.tile-label')?.textContent,
                rect: rect(t),
                labelColor: cs(t.querySelector('.tile-label')).color,
                icon: rect(t.querySelector('.tile-icon')),
                iconDisplay: cs(t.querySelector('.tile-icon'))?.display,
                iconSamples: sampleTileIcon(t),
              })),
              vw: window.innerWidth,
              vh: window.innerHeight,
              scrollY: window.scrollY,
            }
          })
          const overlap = (a, b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > EPS &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > EPS
          const inViewport = (r) =>
            r.top >= -EPS && r.left >= -EPS && r.bottom <= m.vh + EPS && r.right <= m.vw + EPS

          // #114
          if (!m.panelBeforeGuide || m.panel.bottom > m.guide.top + EPS) {
            failures.push(
              `[realdevice ${label}] #114 直前に伝えたことが案内欄より上にない(panel.bottom=${m.panel.bottom} guide.top=${m.guide.top})`,
            )
          }

          // #109 余白
          const gaps = {
            top: m.button.top - m.guide.top,
            right: m.guide.right - m.button.right,
            bottom: m.guide.bottom - m.button.bottom,
          }
          // 案内欄の下の境界線(--grid-line-width)のぶん bottom は border を含むので、border を除いて比べる
          const borderBottom = await page.evaluate(
            () =>
              parseFloat(
                getComputedStyle(document.querySelector('.screen-guide')).borderBottomWidth,
              ) || 0,
          )
          gaps.bottom -= borderBottom
          if (!(Math.abs(m.guidePadVar - guidePad) <= 0.01)) {
            failures.push(
              `[realdevice ${label}] #109 --guide-pad=${m.guidePadVar}px(期待 ${guidePad}px)`,
            )
          }
          for (const [side, gap] of Object.entries(gaps)) {
            if (!(Math.abs(gap - guidePad) <= EPS)) {
              failures.push(
                `[realdevice ${label}] #109 「介助者用」ボタンの${side}の余白 ${gap.toFixed(1)}px(期待 ${guidePad}px)`,
              )
            }
          }

          // #113
          const gapCrumb = m.h2.top - m.crumbList.bottom
          if (!(Math.abs(gapCrumb - crumbGap) <= EPS)) {
            failures.push(
              `[realdevice ${label}] #113 パンくずと指示文の間隔 ${gapCrumb.toFixed(1)}px(期待 ${crumbGap}px)`,
            )
          }
          if (!m.homeIcon || m.homeIconDisplay === 'none' || m.homeIcon.width < 1) {
            failures.push(`[realdevice ${label}] #113 パンくずの家アイコンが見えない`)
          } else {
            if (!(Math.abs(m.homeIcon.height - m.crumbFont) <= 1)) {
              failures.push(
                `[realdevice ${label}] #113 家アイコンの高さ ${m.homeIcon.height}px が文字(${m.crumbFont}px)と違う`,
              )
            }
            if (m.homeIconStroke !== m.crumbColor) {
              failures.push(
                `[realdevice ${label}] #113 家アイコンの色 ${m.homeIconStroke} が文字の色 ${m.crumbColor} と違う`,
              )
            }
          }

          // #115(段階 7 で §6.4 のラスター方式へ: 絵の不透明画素の色と面色のコントラスト 3:1 以上を、
          // テーマ×高コントラスト×スキャンの全組合せで確かめる。旧 SVG stroke の色一致は廃止)
          for (const t of m.tiles) {
            if (HOME_NO_ICON_LABELS.includes(t.label)) {
              if (t.icon) {
                failures.push(
                  `[realdevice ${label}] #115 「${t.label}」は絵が未採用のはずが出ている`,
                )
              }
              continue
            }
            if (!HOME_ICON_LABELS.includes(t.label)) continue
            if (!t.icon || t.iconDisplay === 'none' || t.icon.width < 4 || t.icon.height < 4) {
              failures.push(`[realdevice ${label}] #115 「${t.label}」のアイコンが見えない`)
              continue
            }
            if (!t.iconSamples) {
              failures.push(`[realdevice ${label}] #115 「${t.label}」のアイコンの絵を読めない`)
              continue
            }
            for (const s of t.iconSamples) {
              const combo = `${s.theme}${s.hc === 'true' ? '-hc' : ''}${s.scan ? '-scan' : ''}`
              if (!s.color) {
                failures.push(
                  `[realdevice ${label}] #115 「${t.label}」のアイコンに不透明な画素が無い(${combo})`,
                )
                continue
              }
              const ratio = contrastRatio(s.color, parseRgb(s.surface))
              if (ratio < 3) {
                failures.push(
                  `[realdevice ${label}] #115 「${t.label}」のアイコンと面のコントラスト ${ratio.toFixed(2)} が 3:1 未満(${combo} / 絵 rgb(${s.color}) / 面 ${s.surface})`,
                )
              }
            }
            if (!(t.icon.left >= t.rect.left - EPS && t.icon.right <= t.rect.right + EPS)) {
              failures.push(
                `[realdevice ${label}] #115 「${t.label}」のアイコンがタイルからはみ出す`,
              )
            }
          }

          // #120 矢印
          if (m.arrows.length !== 1 || m.arrows[0].label !== '前の伝達を表示') {
            failures.push(
              `[realdevice ${label}] #129 最古でない最新表示の矢印が「前」だけでない(${m.arrows.map((a) => a.label)})`,
            )
          } else {
            for (const a of m.arrows) {
              if (a.display === 'none' || a.visibility === 'hidden' || a.rect.width < 1) {
                failures.push(`[realdevice ${label}] #120 「${a.label}」が見えない`)
              }
              if (Math.min(a.rect.width, a.rect.height) < 44 - EPS) {
                failures.push(
                  `[realdevice ${label}] #120 「${a.label}」が小さい(${a.rect.width.toFixed(1)}x${a.rect.height.toFixed(1)})`,
                )
              }
              if (m.h1 && overlap(a.rect, m.h1)) {
                failures.push(`[realdevice ${label}] #120 「${a.label}」が見出しの文字と重なる`)
              }
              if (!inViewport(a.rect)) {
                failures.push(`[realdevice ${label}] #120 「${a.label}」が画面外`)
              }
            }
            // 実際にタップして、過去の表示に切り替わる(スキャン対象を実行しない)
            await page.locator('.history-nav[aria-label="前の伝達を表示"]').click()
            await page.waitForTimeout(200)
            const after = await page.evaluate(() => ({
              label: document.querySelector('.message-panel-label')?.textContent,
              h1: document.querySelector('.message-panel h1')?.textContent,
              crumb: [...document.querySelectorAll('.screen-breadcrumb li')].map(
                (li) => li.textContent,
              ),
              arrows: [...document.querySelectorAll('.message-panel .history-nav')].map((a) =>
                a.getAttribute('aria-label'),
              ),
              body: document.querySelector('.message-panel-body').getBoundingClientRect().toJSON(),
              h1Rect: document.querySelector('.message-panel h1').getBoundingClientRect().toJSON(),
              h1Font: getComputedStyle(document.querySelector('.message-panel h1')).fontSize,
            }))
            if (after.arrows.join() !== '次の伝達を表示') {
              failures.push(
                `[realdevice ${label}] #129 最古の表示の矢印が「次」だけでない(${after.arrows})`,
              )
            }
            for (const key of ['left', 'top', 'width']) {
              if (Math.abs(after.h1Rect[key] - m.h1[key]) > 0.5) {
                failures.push(
                  `[realdevice ${label}] #129 矢印の出入りで中央の文字の ${key} が変わる(${m.h1[key]} → ${after.h1Rect[key]})`,
                )
              }
            }
            if (after.h1Font !== m.h1Font) {
              failures.push(
                `[realdevice ${label}] #129 矢印の出入りで中央の文字の大きさが変わる(${m.h1Font} → ${after.h1Font})`,
              )
            }
            if (after.label !== '過去に伝えたこと　1件前' || after.h1 !== 'はい。') {
              failures.push(
                `[realdevice ${label}] #120 前の伝達を押しても過去の表示にならない(${after.label} / ${after.h1})`,
              )
            }
            if (after.crumb.join('>') !== 'ホーム') {
              failures.push(
                `[realdevice ${label}] #120 矢印のタップで画面が変わった(${after.crumb.join('>')})`,
              )
            }
          }

          // #122 画像
          if (withPhoto) {
            if (!m.photo || m.photoDisplay === 'none' || m.photo.width < 1) {
              failures.push(`[realdevice ${label}] #122 好きな画像が見えない`)
            } else {
              if (m.photo.right > m.button.left + EPS) {
                failures.push(`[realdevice ${label}] #122 画像が「介助者用」ボタンの左にない`)
              }
              if (overlap(m.photo, m.button)) {
                failures.push(`[realdevice ${label}] #122 画像が「介助者用」ボタンと重なる`)
              }
              // #192: 壁紙。帯の上下端にくっつき、右端は「介助者用」ボタンの左端にくっつく
              if (Math.abs(m.photo.top - m.guide.top) > guideBorder + EPS) {
                failures.push(
                  `[realdevice ${label}] #192 画像の上端が案内欄の上端にくっつかない(${m.photo.top} / ${m.guide.top})`,
                )
              }
              if (Math.abs(m.photo.bottom - m.guide.bottom) > guideBorder + EPS) {
                failures.push(
                  `[realdevice ${label}] #192 画像の下端が案内欄の下端にくっつかない(${m.photo.bottom} / ${m.guide.bottom})`,
                )
              }
              if (Math.abs(m.photo.right - m.button.left) > EPS) {
                failures.push(
                  `[realdevice ${label}] #192 画像の右端が「介助者用」ボタンの左端にくっつかない(${m.photo.right} / ${m.button.left})`,
                )
              }
              if (
                !/linear-gradient/.test(m.photoStyle.mask) ||
                !/transparent|rgba\(0, 0, 0, 0\)/.test(m.photoStyle.mask)
              ) {
                failures.push(
                  `[realdevice ${label}] #192 画像の左がグラデーションで透明にならない(${m.photoStyle.mask})`,
                )
              }
              if (m.photoStyle.pointerEvents !== 'none') {
                failures.push(`[realdevice ${label}] #134 画像が pointer-events:none でない`)
              }
              if (m.photoStyle.objectFit !== 'cover' || m.photoStyle.radius !== '0px') {
                failures.push(`[realdevice ${label}] #192 画像が切り抜き(cover)・角丸なしでない`)
              }
              if (!(m.photo.top >= m.guide.top - EPS && m.photo.bottom <= m.guide.bottom + EPS)) {
                failures.push(`[realdevice ${label}] #122 画像が案内欄からはみ出す`)
              }
              // #192: 画像ありでも、帯の高さ・案内文の幅・折り返し(h2 の高さ)は画像なしと同じ
              const base = noPhotoBaseline.get(name)
              if (base) {
                if (Math.abs(m.guide.height - base.guideHeight) > 0.5) {
                  failures.push(
                    `[realdevice ${label}] #192 画像ありで帯の高さが変わった(${m.guide.height} / 画像なし ${base.guideHeight})`,
                  )
                }
                if (
                  Math.abs(m.h2.height - base.h2.height) > 0.5 ||
                  Math.abs(m.h2.width - base.h2.width) > 0.5
                ) {
                  failures.push(
                    `[realdevice ${label}] #192 画像ありで案内文の幅・折り返しが変わった(${m.h2.width}x${m.h2.height} / 画像なし ${base.h2.width}x${base.h2.height})`,
                  )
                }
              }
              for (const t of m.tiles) {
                if (overlap(m.photo, t.rect)) {
                  failures.push(`[realdevice ${label}] #122 画像がタイル「${t.label}」と重なる`)
                }
              }
            }
          } else if (m.photo) {
            failures.push(`[realdevice ${label}] #122 未設定なのに画像がある`)
          } else {
            noPhotoBaseline.set(name, { guideHeight: m.guide.height, h2: m.h2 })
          }

          // どの条件でも、ホームの全タイルが画面内でスクロールなし
          if (m.scrollY !== 0) failures.push(`[realdevice ${label}] document がスクロールした`)
          const outside = m.tiles.filter((t) => !inViewport(t.rect)).map((t) => t.label)
          if (outside.length > 0) {
            failures.push(`[realdevice ${label}] 画面外のタイル: ${outside.join(',')}`)
          }

          // #109 見た目を「閉じる」と比べる(メニューを開く)
          await page.locator('.caregiver-button').click()
          await page.waitForSelector('.caregiver-close', { timeout: 3000 })
          const close = await page.evaluate(() => {
            const s = getComputedStyle(document.querySelector('.caregiver-close'))
            return {
              bg: s.backgroundColor,
              color: s.color,
              radius: s.borderTopLeftRadius,
              weight: s.fontWeight,
              size: s.fontSize,
            }
          })
          // 面・文字色・角丸は同じ。文字の大きさと太さは Issue #163 で分けた(本人画面は 18px の太字のまま、
          // メニュー内の「閉じる」は通常の 16px)。それぞれの値は下で固定する
          for (const key of ['bg', 'color', 'radius']) {
            if (m.buttonStyle[key] !== close[key]) {
              failures.push(
                `[realdevice ${label}] #109 「介助者用」と「閉じる」の ${key} が違う(${m.buttonStyle[key]} / ${close[key]})`,
              )
            }
          }
          if (m.buttonStyle.radius !== '8px') {
            failures.push(`[realdevice ${label}] #109 角丸が 8px でない(${m.buttonStyle.radius})`)
          }
          if (Number(m.buttonStyle.weight) < 700) {
            failures.push(`[realdevice ${label}] #109 太字でない(${m.buttonStyle.weight})`)
          }
          if (close.size !== '16px' || close.weight !== '400') {
            failures.push(
              `[realdevice ${label}] #163 「閉じる」が 16px の通常の太さでない(${close.size} ${close.weight})`,
            )
          }
          if (m.buttonStyle.size !== '18px') {
            failures.push(
              `[realdevice ${label}] #109 文字が 1.125rem でない(${m.buttonStyle.size})`,
            )
          }
        } catch (error) {
          failures.push(`[realdevice ${label}] ${error.message.split('\n')[0]}`)
        }
        await context.close()
      }
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * PR #124: 「もう一度」の点滅は、動きを減らす設定(prefers-reduced-motion: reduce)では止め、黄色の枠を
 * 止めたまま出す。続けて押したときも見た目が変わるよう、回数の偶奇で枠の太さ(6px / 10px)が変わる。
 * 通常の設定では従来どおりアニメーションする。computed style で確かめる
 */
async function checkRepeatPulseReducedMotion(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  try {
    for (const reducedMotion of ['reduce', 'no-preference']) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion,
      })
      const page = await context.newPage()
      await page.addInitScript(() =>
        window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 5000 })),
      )
      await page.goto(`http://localhost:${port}/`)
      await page.waitForTimeout(300)
      const tap = async (label) => {
        await page
          .locator('.grid-board .tile')
          .filter({ has: page.getByText(label, { exact: true }) })
          .first()
          .click()
        // 画面が変わった直後のクリックは無視されるので、間を空ける
        await page.waitForTimeout(800)
      }
      const panelStyle = () =>
        page.evaluate(() => {
          const panel = document.querySelector('.message-panel')
          const style = getComputedStyle(panel)
          return {
            pulse: ['repeat-pulse-a', 'repeat-pulse-b'].find((c) => panel.classList.contains(c)),
            animation: style.animationName,
            shadow: style.boxShadow,
          }
        })
      await tap('はい')
      await tap('もう一度')
      const first = await panelStyle()
      await tap('もう一度')
      const second = await panelStyle()
      const name = `[repeat-pulse ${reducedMotion}]`
      if (!first.pulse || !second.pulse || first.pulse === second.pulse) {
        failures.push(
          `${name} 偶奇のクラスが切り替わっていない ${JSON.stringify({ first, second })}`,
        )
      }
      if (reducedMotion === 'reduce') {
        if (first.animation !== 'none' || second.animation !== 'none') {
          failures.push(`${name} 動きを減らす設定なのにアニメーションしている`)
        }
        if (!/inset/.test(first.shadow) || !/inset/.test(second.shadow)) {
          failures.push(`${name} 止めた枠が出ていない ${JSON.stringify({ first, second })}`)
        }
        if (first.shadow === second.shadow) {
          failures.push(`${name} 続けて押しても枠の見た目が変わらない(${first.shadow})`)
        }
      } else if (first.animation === 'none' || second.animation === 'none') {
        failures.push(`${name} 通常の設定でアニメーションしていない`)
      }
      await context.close()
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/** 介助者メニューを開いて、タブを選ぶ */
async function openCaregiverTab(page, label) {
  if ((await page.locator('.caregiver-panel').count()) === 0) {
    await page.locator('.caregiver-button').click()
    await page.waitForSelector('.caregiver-panel', { timeout: 3000 })
    await page.waitForTimeout(500) // 開いたタップの直後は、続けての操作を受け付けない
  }
  await page.getByRole('tab', { name: label, exact: true }).click()
  await page.waitForTimeout(100)
}

/**
 * Issue #147・#148・#145: 介助者メニューの値の選択肢が、実描画で 1 段(同じ上端)・44px 以上で、
 * 名前が 1 行のまま枠に収まり、横にはみ出さないこと。列は等幅。ただし名前の長さがそろわない明るさの欄は
 * 名前の長さに合わせた列で、名前(と丸)の間が 8px 以上(#174 の決定)。丸が上の配置では間の空きがそろい、
 * 丸が左の配置ではいちばん長い名前以外の列が等幅で、1280px では全部の列が等幅(ほかの欄と丸がそろう)。
 * 文字は入る幅では 16px(4 択の音声モードは入らない幅で 2 列 2 段。Issue #239)。幅 240px と 280px は明るさの欄だけを確かめ、
 * 12px 以上。選択中は太字で丸が塗られる。パネルの編集画面の画面の一覧は 44px 以上の字下げした一覧(#239 段 5)。
 * Issue #220: 選択肢は項目名より 16px 字下げされていることも全欄で確かめる。幅 280px 以下で
 * 字下げが外れるのは、実測で下限を割る明るさ(.is-content-width)と積み欄(.is-stacked)だけ。
 * ほかの欄は幅 240px・280px でも字下げしたまま、はみ出し・折り返し・44px 未満が無いことを確かめる
 */
async function checkCaregiverChoices(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  // 表示タブは 言語(Issue #208 で先頭に追加)・パネルの文字サイズ・明るさ の 3 欄
  const groupsByTab = { 選び方: 2, 音と振動: 3, 表示: 3 }
  try {
    for (const viewport of [
      { width: 240, height: 653 },
      { width: 280, height: 653 },
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 1280, height: 720 },
    ]) {
      for (const fontSize of ['standard', 'xlarge']) {
        for (const theme of ['light', 'dark']) {
          const name = `[caregiver-choices ${viewport.width}x${viewport.height} ${fontSize} ${theme}]`
          const context = await browser.newContext({ viewport })
          const page = await context.newPage()
          await page.addInitScript(
            (stored) => window.localStorage.setItem('libra', stored),
            JSON.stringify({ intervalMs: 5000, fontSize, theme, hapticsEnabled: true }),
          )
          await page.goto(`http://localhost:${port}/`)
          await page.evaluate(() => document.fonts.ready)
          for (const [tab, expected] of Object.entries(groupsByTab)) {
            await openCaregiverTab(page, tab)
            const groups = await page.evaluate(() =>
              Array.from(document.querySelectorAll('.caregiver-radios'), (group) => ({
                contentWidth: group.classList.contains('is-content-width'),
                pairs: group.classList.contains('is-pairs'),
                stacked: group.classList.contains('is-stacked'),
                overflow: group.scrollWidth - group.clientWidth,
                // Issue #220: 項目名(欄の直下の見出し span)の左端。選択肢はここより下がっていること
                labelLeft:
                  group
                    .closest('.caregiver-field')
                    ?.querySelector(':scope > span')
                    ?.getBoundingClientRect().left ?? null,
                options: Array.from(group.querySelectorAll('.caregiver-radio'), (label) => {
                  const box = label.getBoundingClientRect()
                  const input = label.querySelector('input')
                  const span = label.querySelector('span')
                  const text = span.getBoundingClientRect()
                  return {
                    name: span.textContent,
                    top: box.top,
                    bottom: box.bottom,
                    left: box.left,
                    right: box.right,
                    width: box.width,
                    height: box.height,
                    textLeft: text.left,
                    textRight: text.right,
                    lines: span.getClientRects().length,
                    textHeight: text.height,
                    fontSize: parseFloat(getComputedStyle(label).fontSize),
                    weight: getComputedStyle(span).fontWeight,
                    checked: input.checked,
                    circle: getComputedStyle(input).backgroundColor,
                    circleWidth: input.getBoundingClientRect().width,
                    // 丸と名前を合わせた見た目の左右端
                    inkLeft: Math.min(text.left, input.getBoundingClientRect().left),
                    inkRight: Math.max(text.right, input.getBoundingClientRect().right),
                    circleBeside: input.getBoundingClientRect().right <= text.left,
                    surface: getComputedStyle(label).backgroundColor,
                    border: getComputedStyle(label).borderTopWidth,
                  }
                }),
              })),
            )
            if (groups.length !== expected) {
              failures.push(`${name} ${tab}: 欄の数が ${groups.length}(期待 ${expected})`)
            }
            for (const group of groups) {
              const id = `${name} ${tab} ${group.options.map((o) => o.name).join('/')}`
              if (group.overflow > 0) failures.push(`${id}: 横にはみ出す(${group.overflow}px)`)
              const [first] = group.options
              // Issue #220: 選択肢は項目名より 1rem(16px)字下げする(全タブ・積み欄も共通)。
              // 幅 280px 以下で字下げが外れるのは、実測で下限を割る明るさ(.is-content-width。
              // 240px で文字 12px・280px で名前の間 8px)と積み欄(.is-stacked。240px で文字が
              // 枠から 4px はみ出す)だけ。それ以外の欄は狭い幅でも字下げしたままにする
              const expectedIndent =
                viewport.width <= 280 && (group.contentWidth || group.stacked) ? 0 : 16
              if (
                group.labelLeft === null ||
                Math.abs(first.left - group.labelLeft - expectedIndent) > 0.5
              ) {
                failures.push(
                  `${id}: 選択肢の字下げが ${expectedIndent}px でない(項目名 ${group.labelLeft} / 選択肢 ${first.left})`,
                )
              }
              // 積み欄は「画面を押したとき」と「枠が移るときの知らせ方」だけ。layout="stack" が外れたら、240・280px でも落ちる
              if (
                group.stacked !== ['押した場所のパネルを選ぶ', '音で知らせる'].includes(first.name)
              ) {
                failures.push(`${id}: 積み欄の指定が違う(stacked=${group.stacked})`)
              }
              if (group.stacked) {
                // Issue #181: 縦に積む欄(画面を押したとき・枠が移るときの知らせ方)。名前が長いので 1 つずつ縦に並べ、全幅で 1 行・44px 以上。
                // 文字は幅 320px 以上では 16px、それより狭い幅では 12px 以上 16px 以下(縮めるのは入らない幅だけ)
                group.options.forEach((o, i) => {
                  const prev = group.options[i - 1]
                  if (prev && prev.bottom > o.top + 0.5)
                    failures.push(`${id}: ${o.name} が縦に並んでいない`)
                  if (prev && Math.abs(o.left - prev.left) > 0.5)
                    failures.push(`${id}: 左端がそろわない`)
                  if (o.height < 44) failures.push(`${id}: ${o.name} の高さ ${o.height}px`)
                  if (o.right > viewport.width) failures.push(`${id}: ${o.name} が画面外`)
                  if (o.textLeft < o.left - 0.5 || o.textRight > o.right + 0.5) {
                    failures.push(`${id}: ${o.name} の文字が枠からはみ出す`)
                  }
                  if (o.lines !== 1 || o.textHeight > o.fontSize * 1.9) {
                    failures.push(`${id}: ${o.name} が折り返す`)
                  }
                  const fontOk =
                    viewport.width >= 320 ? o.fontSize === 16 : o.fontSize >= 12 && o.fontSize <= 16
                  if (!fontOk) failures.push(`${id}: 文字が ${o.fontSize}px`)
                  if (o.fontSize !== first.fontSize) failures.push(`${id}: 文字の大きさが不ぞろい`)
                  if (o.weight !== (o.checked ? '700' : '400')) {
                    failures.push(`${id}: ${o.name} の太さ ${o.weight}(選択中=${o.checked})`)
                  }
                  if (o.circleWidth !== 20) failures.push(`${id}: 丸の幅 ${o.circleWidth}px`)
                  if ((o.circle !== 'rgba(0, 0, 0, 0)') !== o.checked) {
                    failures.push(`${id}: ${o.name} の丸の塗りが違う`)
                  }
                  if (o.surface !== 'rgba(0, 0, 0, 0)' || o.border !== '0px') {
                    failures.push(`${id}: ${o.name} がボタンのような面・枠を持つ`)
                  }
                })
                if (group.options.filter((o) => o.checked).length !== 1) {
                  failures.push(`${id}: 選択中が 1 つでない`)
                }
                continue
              }
              // Issue #239: 4 択の音声モードは、入る幅では 1 段、入らない幅では 2 列 2 段。列は等幅で、文字は 16px、44px 以上
              if (group.pairs !== (first.name === '読まない')) {
                failures.push(`${id}: 2 列の欄の指定が違う(pairs=${group.pairs})`)
              }
              if (group.pairs) {
                const columns = group.options.filter((o) => Math.abs(o.top - first.top) <= 0.5).length
                const expectedColumns = viewport.width === 1280 ? 4 : viewport.width <= 320 ? 2 : null
                if (expectedColumns ? columns !== expectedColumns : columns !== 2 && columns !== 4) {
                  failures.push(`${id}: ${columns} 列(期待 ${expectedColumns ?? '2 か 4'})`)
                }
                group.options.forEach((o, i) => {
                  const rowStart = group.options[i - (i % columns)]
                  if (Math.abs(o.top - rowStart.top) > 0.5) failures.push(`${id}: ${o.name} が別の段`)
                  if (i >= columns && o.top < group.options[i - columns].bottom - 0.5) {
                    failures.push(`${id}: ${o.name} が上の段に重なる`)
                  }
                  if (Math.abs(o.width - first.width) > 1) failures.push(`${id}: 幅が等しくない`)
                  if (o.height < 44) failures.push(`${id}: ${o.name} の高さ ${o.height}px`)
                  if (o.fontSize !== 16) failures.push(`${id}: 文字が ${o.fontSize}px`)
                  if (o.textLeft < o.left - 0.5 || o.textRight > o.right + 0.5) {
                    failures.push(`${id}: ${o.name} の文字が枠からはみ出す`)
                  }
                  if (o.lines !== 1 || o.textHeight > o.fontSize * 1.9) {
                    failures.push(`${id}: ${o.name} が折り返す`)
                  }
                })
                if (group.options.filter((o) => o.checked).length !== 1) {
                  failures.push(`${id}: 選択中が 1 つでない`)
                }
                continue
              }
              const isTheme = first.name === '明るい'
              // 幅 280px 以下は、名前の長さに合わせる欄(明るさ)以外は文字の大きさの対象外
              // (等幅の欄の 12px 並みの大きさが約束されるのは幅 320px 以上。音声モードは
              // 幅 240px で字下げ無しでも 10px)。ただし Issue #220 の字下げを残したまま、
              // はみ出し・折り返し・段の崩れ・44px 未満が無いことは全欄で確かめる
              if (viewport.width <= 280 && !isTheme) {
                for (const o of group.options) {
                  if (Math.abs(o.top - first.top) > 0.5) failures.push(`${id}: ${o.name} が別の段`)
                  if (Math.abs(o.width - first.width) > 1) failures.push(`${id}: 幅が等しくない`)
                  if (o.fontSize !== first.fontSize) failures.push(`${id}: 文字の大きさが不ぞろい`)
                  if (o.height < 44) failures.push(`${id}: ${o.name} の高さ ${o.height}px`)
                  if (o.right > viewport.width) failures.push(`${id}: ${o.name} が画面外`)
                  if (o.textLeft < o.left - 0.5 || o.textRight > o.right + 0.5) {
                    failures.push(`${id}: ${o.name} の文字が枠からはみ出す`)
                  }
                  if (o.lines !== 1 || o.textHeight > o.fontSize * 1.9) {
                    failures.push(`${id}: ${o.name} が折り返す`)
                  }
                }
                if (group.options.filter((o) => o.checked).length !== 1) {
                  failures.push(`${id}: 選択中が 1 つでない`)
                }
                continue
              }
              if (group.contentWidth !== isTheme) {
                failures.push(`${id}: 列の幅の決め方が違う(名前に合わせる=${group.contentWidth})`)
              }
              if (group.contentWidth) {
                const gaps = group.options
                  .slice(1)
                  .map((o, i) => o.inkLeft - group.options[i].inkRight)
                if (Math.min(...gaps) < 8 - 0.5) {
                  failures.push(`${id}: 名前の間の空きが 8px 未満(${gaps.join(' / ')})`)
                }
                if (first.circleBeside) {
                  const widths = group.options.slice(0, viewport.width === 1280 ? undefined : -1)
                  if (widths.some((o) => Math.abs(o.width - first.width) > 1)) {
                    failures.push(`${id}: 列がそろわない(${group.options.map((o) => o.width)})`)
                  }
                } else if (Math.max(...gaps) - Math.min(...gaps) > 1) {
                  failures.push(`${id}: 名前の間の空きが不ぞろい(${gaps.join(' / ')})`)
                }
              }
              const small = viewport.width <= 280
              for (const o of group.options) {
                if (Math.abs(o.top - first.top) > 0.5) failures.push(`${id}: ${o.name} が別の段`)
                if (!group.contentWidth && Math.abs(o.width - first.width) > 1) {
                  failures.push(`${id}: 幅が等しくない`)
                }
                if (o.fontSize !== first.fontSize) failures.push(`${id}: 文字の大きさが不ぞろい`)
                if (o.height < 44) failures.push(`${id}: ${o.name} の高さ ${o.height}px`)
                if (o.right > viewport.width) failures.push(`${id}: ${o.name} が画面外`)
                if (o.textLeft < o.left - 0.5 || o.textRight > o.right + 0.5) {
                  failures.push(`${id}: ${o.name} の文字が枠からはみ出す`)
                }
                if (o.lines !== 1 || o.textHeight > o.fontSize * 1.9) {
                  failures.push(`${id}: ${o.name} が折り返す`)
                }
                if (small ? o.fontSize < 12 || o.fontSize >= 16 : o.fontSize !== 16) {
                  failures.push(`${id}: 文字が ${o.fontSize}px`)
                }
                if (o.weight !== (o.checked ? '700' : '400')) {
                  failures.push(`${id}: ${o.name} の太さ ${o.weight}(選択中=${o.checked})`)
                }
                if (o.circleWidth !== 20) failures.push(`${id}: 丸の幅 ${o.circleWidth}px`)
                const filled = o.circle !== 'rgba(0, 0, 0, 0)'
                if (filled !== o.checked) failures.push(`${id}: ${o.name} の丸の塗りが違う`)
                if (o.surface !== 'rgba(0, 0, 0, 0)' || o.border !== '0px') {
                  failures.push(`${id}: ${o.name} がボタンのような面・枠を持つ`)
                }
              }
              if (group.options.filter((o) => o.checked).length !== 1) {
                failures.push(`${id}: 選択中が 1 つでない`)
              }
            }
          }

          if (viewport.width <= 280) {
            await context.close()
            continue
          }

          // Issue #239: パネルの編集画面は、本人の画面と同じマス目(押せるマスは 44px 以上)
          await openCaregiverTab(page, 'パネル')
          const tabOverflow = () =>
            page.evaluate(() => {
              const panel = document.querySelector('.caregiver-tabpanel')
              return panel.scrollWidth - panel.clientWidth
            })
          const heights = await page.evaluate(() =>
            Array.from(
              document.querySelectorAll('.mm-panel-button, .mm-open-screen, .mm-up'),
              (el) => el.getBoundingClientRect().height,
            ),
          )
          if (heights.length === 0 || heights.some((h) => h < 44))
            failures.push(`${name} マス目のボタンの高さ ${heights}`)
          if ((await tabOverflow()) > 0) failures.push(`${name} マス目が横にはみ出す`)
          await page
            .locator('.mm-cell')
            .filter({ has: page.locator('.mm-name', { hasText: /^要望$/ }) })
            .locator('.mm-open-screen')
            .click()
          await page
            .locator('.mm-panel-button')
            .filter({ has: page.locator('.mm-name', { hasText: /^トイレ$/ }) })
            .click()
          if ((await tabOverflow()) > 0) failures.push(`${name} パネル 1 つの編集が横にはみ出す`)

          for (const tab of [
            '使用準備',
            '選び方',
            '音と振動',
            '表示',
            'パネル',
            'モールス',
            '入力テスト',
            '設定の保存',
            'クレジット',
            'このアプリ',
          ]) {
            await openCaregiverTab(page, tab)
            const overflow = await page.evaluate(() => {
              const panel = document.querySelector('.caregiver-tabpanel')
              return panel.scrollWidth - panel.clientWidth
            })
            if (overflow > 0)
              failures.push(`${name} ${tab}: タブの中身が横に ${overflow}px はみ出す`)
          }
          await context.close()
        }
      }
    }
  } catch (error) {
    failures.push(`[caregiver-choices] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #151: 選んだタブは、矢印が出入りした後も全体が見える。押す操作は element.click() で行う
 * (Playwright の click は押す前に要素を見える位置へ動かすので、アプリの動きを確かめられない)。
 * 矢印で表示範囲を動かしたときは、選択中のタブへ引き戻さない
 */
async function checkCaregiverTabReveal(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  try {
    for (const width of [280, 320, 390]) {
      const name = `[caregiver-tab-reveal ${width}]`
      const context = await browser.newContext({ viewport: { width, height: 700 } })
      const page = await context.newPage()
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await openCaregiverTab(page, '使用準備')
      const clipped = () =>
        page.evaluate(() => {
          const list = document.querySelector('.caregiver-tablist').getBoundingClientRect()
          const tab = document.querySelector('.caregiver-tab[aria-selected="true"]')
          const box = tab.getBoundingClientRect()
          const cut = Math.max(list.left - box.left, box.right - list.right)
          return { tab: tab.textContent, cut }
        })
      const expectShown = async (how) => {
        await page.waitForTimeout(150)
        const { tab, cut } = await clipped()
        if (cut > 0.5) failures.push(`${name} ${how}: ${tab} が ${cut.toFixed(1)}px 欠ける`)
      }
      const count = await page.locator('.caregiver-tab').count()
      const order = [...Array(count).keys()]
      // 画面端に一部だけ見える状態にしてから押す(右へ順に、左へ順に)
      for (const [indexes, edge] of [
        [order.slice(1), 'right'],
        [order.slice(0, -1).reverse(), 'left'],
      ]) {
        for (const index of indexes) {
          await page.evaluate(
            ({ index, edge }) => {
              const list = document.querySelector('.caregiver-tablist')
              const tab = document.querySelectorAll('.caregiver-tab')[index]
              const range = list.getBoundingClientRect()
              const box = tab.getBoundingClientRect()
              list.scrollLeft +=
                edge === 'right' ? box.left + 20 - range.right : box.right - 20 - range.left
              tab.click()
            },
            { index, edge },
          )
          await expectShown(`端の一部だけ見えるタブを押す(${edge})`)
        }
      }
      await page.locator('.caregiver-tab[aria-selected="true"]').focus()
      for (const key of ['End', 'ArrowLeft', 'ArrowLeft', 'Home', 'ArrowRight', 'ArrowRight']) {
        await page.keyboard.press(key)
        await expectShown(`キー ${key}`)
      }
      // 矢印で表示範囲を動かすと、そのまま(引き戻さない)
      await page.keyboard.press('Home')
      await page.waitForTimeout(150)
      const scrollLeft = () =>
        page.evaluate(() => document.querySelector('.caregiver-tablist').scrollLeft)
      await page.getByRole('button', { name: '次のタブを表示' }).click()
      await page.waitForTimeout(800)
      const moved = await scrollLeft()
      await page.waitForTimeout(400)
      if (moved < 50 || (await scrollLeft()) !== moved) {
        failures.push(`${name} 矢印で表示範囲が動かない、または引き戻される(${moved})`)
      }
      // 幅が変わっても、選択中のタブは全体が見える
      await page.getByRole('tab', { name: 'このアプリ', exact: true }).click()
      await page.setViewportSize({ width: width + 200, height: 700 })
      await expectShown('幅を広げる')
      await page.setViewportSize({ width, height: 700 })
      await expectShown('幅を戻す')
      await context.close()
    }
  } catch (error) {
    failures.push(`[caregiver-tab-reveal] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #239: 横向きの低い画面の介助者メニュー。ブラウザの文字が 16px と 32px の ja/en で、「パネル」を除く
 * 全タブ(モールスは使う設定も)の文字が 12px 以上で、横にはみ出さないこと。大きい文字(16/24/32px)でも、
 * タブ列と閉じるが 1 行に並び、タブ列の幅が残って選択中のタブ全体が見え、中身の見える高さが画面の
 * 半分以上あること(1 行にする条件が文字の大きさで外れると、見える高さが半分を割る)
 */
async function checkCaregiverLandscape(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const open = async (width, height, stored, rootPx = 16) => {
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    // ブラウザの設定の文字サイズ(media query の em もこの大きさが基準になる)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Page.enable')
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: rootPx } })
    await page.addInitScript(
      (value) => window.localStorage.setItem('libra', value),
      JSON.stringify({ intervalMs: 5000, ...stored }),
    )
    await page.goto(`http://localhost:${port}/`)
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.caregiver-button').click()
    await page.waitForSelector('.caregiver-panel', { timeout: 3000 })
    await page.waitForTimeout(500)
    return { context, page }
  }
  try {
    for (const [width, height, rootPx] of [
      [568, 320, 16],
      [844, 390, 16],
      [560, 390, 32],
      [844, 390, 32],
    ]) {
      for (const locale of ['ja', 'en']) {
        const { context, page } = await open(width, height, { locale, morseEnabled: true }, rootPx)
        const tabs = page.locator('.caregiver-tab')
        for (let i = 0; i < (await tabs.count()); i += 1) {
          const tab = tabs.nth(i)
          const id = await tab.getAttribute('id')
          if (id === 'caregiver-tab-panels') continue
          await tab.evaluate((el) => el.click())
          await page.waitForTimeout(100)
          const problems = await page.evaluate(() => {
            const panel = document.querySelector('.caregiver-tabpanel')
            const found = []
            for (const el of panel.querySelectorAll('*')) {
              if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
              if (!el.getBoundingClientRect().width) continue
              const size = parseFloat(getComputedStyle(el).fontSize)
              if (size < 12) found.push(`「${el.textContent}」の文字が ${size}px`)
            }
            for (const el of [panel, ...panel.querySelectorAll('.caregiver-radios')]) {
              const over = el.scrollWidth - el.clientWidth
              if (over > 0) found.push(`${el.className} が横に ${over}px はみ出す`)
            }
            return found
          })
          failures.push(
            ...problems.map(
              (p) => `[caregiver-landscape ${width}x${height} ${rootPx}px ${locale} ${id}] ${p}`,
            ),
          )
        }
        await context.close()
      }
    }
    for (const [width, height] of [
      [560, 390],
      [667, 375],
      [844, 390],
    ]) {
      for (const rootPx of [16, 24, 32]) {
        for (const locale of ['ja', 'en']) {
          const name = `[caregiver-landscape ${width}x${height} ${rootPx}px ${locale}]`
          const { context, page } = await open(width, height, { locale }, rootPx)
          const info = await page.evaluate(() => {
            const list = document.querySelector('.caregiver-tablist').getBoundingClientRect()
            const tab = document
              .querySelector('.caregiver-tab[aria-selected="true"]')
              .getBoundingClientRect()
            const close = document.querySelector('.caregiver-close').getBoundingClientRect()
            return {
              root: getComputedStyle(document.documentElement).fontSize,
              list: list.width,
              oneRow: close.top < list.bottom && close.bottom > list.top,
              panel: document.querySelector('.caregiver-tabpanel').clientHeight,
              cut: Math.max(list.left - tab.left, tab.right - list.right),
              closeRight: document.querySelector('.caregiver-close').getBoundingClientRect().right,
            }
          })
          if (info.root !== `${rootPx}px`) failures.push(`${name} 文字の大きさが ${info.root}`)
          if (info.list < width / 2) failures.push(`${name} タブ列の幅が ${info.list}px`)
          if (info.cut > 0.5) failures.push(`${name} 選択中のタブが ${info.cut}px 欠ける`)
          if (info.closeRight > width) failures.push(`${name} 閉じるが画面外`)
          if (!info.oneRow) failures.push(`${name} タブ列と閉じるが 1 行でない`)
          if (info.panel < height / 2) failures.push(`${name} 中身の見える高さが ${info.panel}px`)
          await context.close()
        }
      }
    }
  } catch (error) {
    failures.push(`[caregiver-landscape] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #131/#130/#135: 伝達欄の高さは画面の大きさだけで決まり、内容(起動直後・短文・赤・過去の表示・
 * 緊急解除後・長文)で 1px も変わらず、下の案内欄とタイルも動かない。長文は欄に全文が収まり(切れない・
 * スクロールしない)、見出しの行は 1 行。過去の表示に白枠(box-shadow・outline・border)が付かず、
 * 背景色は表示中の内容の色(通常は最新と同じ、赤の内容は赤)。両テーマで確かめる
 */
async function checkMessagePanelFixed(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    [390, 844],
    [844, 390],
    [768, 1024],
    [320, 568],
    [568, 320],
    [1024, 768],
    [280, 653],
  ]
  // 文字盤で打てる文は長さの上限が無いので、定型の上限(100 字)より長い 200 字まで確かめる
  const LONG = 'とても長いメッセージでも全部の文が欄の中に見えること。'.repeat(8).slice(0, 200)
  try {
    // 画面サイズごとの検査は互いに独立(context が別)なので、画面サイズ単位で並列に回す(Issue #186)。
    // 検査の内容・基準・失敗メッセージは直列のときと同じ。失敗は画面サイズの並び順にまとめて出す。
    const checkViewport = async ([width, height]) => {
      const failures = []
      // 高コントラストは低い画面で欄の高さが違うので、低い画面だけ別の組として確かめる
      const looks = [['light', false], ['dark', false], ...(height <= 500 ? [['light', true]] : [])]
      for (const [theme, highContrast] of looks) {
        const heights = new Set()
        for (const fontSize of ['standard', 'xlarge']) {
          const tag = `[message-panel ${width}x${height} ${theme}${highContrast ? ' 高コントラスト' : ''} ${fontSize}]`
          const context = await browser.newContext({ viewport: { width, height } })
          const page = await context.newPage()
          await page.addInitScript(
            (settings) => window.localStorage.setItem('libra', JSON.stringify(settings)),
            { intervalMs: 60000, theme, fontSize, highContrast },
          )
          try {
            await page.goto(`http://localhost:${port}/`)
            await page.evaluate(() => document.fonts.ready)
            await page.waitForTimeout(500)
            const tap = async (label) => {
              await page
                .locator('.grid-board .tile')
                .filter({ has: page.getByText(label, { exact: true }) })
                .first()
                .click()
              await page.waitForTimeout(700)
            }
            const measure = () =>
              page.evaluate(() => {
                const rect = (el) => el.getBoundingClientRect()
                const panel = document.querySelector('.message-panel')
                const h1 = panel.querySelector('h1')
                const box = panel.querySelector('.message-panel-text')
                const text = h1.hidden ? panel.querySelector('.message-panel-none') : h1
                const label = panel.querySelector('.message-panel-label')
                const style = getComputedStyle(panel)
                const probe = document.createElement('div')
                document.body.appendChild(probe)
                const color = (token) => {
                  probe.style.background = `var(${token})`
                  return getComputedStyle(probe).backgroundColor
                }
                const colors = { normal: color('--message-bg'), urgent: color('--urgent-bg') }
                probe.remove()
                const overlaps = (a, b) =>
                  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
                  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
                // 見出しの文字そのものの範囲(要素の箱でなく)
                const glyphs = document.createRange()
                glyphs.selectNodeContents(label)
                const textRects = [...glyphs.getClientRects()]
                return {
                  labelClipped: textRects.some(
                    (r) => r.left < rect(panel).left - 0.5 || r.right > rect(panel).right + 0.5,
                  ),
                  arrowOverLabel: [...panel.querySelectorAll('.history-nav, .history-gap')].some(
                    (a) => textRects.some((r) => overlaps(rect(a), r)),
                  ),
                  display: style.display,
                  height: rect(panel).height,
                  guideTop: rect(document.querySelector('.screen-guide')).top,
                  tiles: [...document.querySelectorAll('.grid-board .tile')].map((t) => {
                    const r = rect(t)
                    return [r.left, r.top, r.width, r.height].join(',')
                  }),
                  textBottom: rect(text).bottom,
                  boxBottom: rect(box).bottom,
                  panelBottom: rect(panel).bottom,
                  textOverflowX: text.scrollWidth - text.clientWidth,
                  scrollOverflow: panel.scrollHeight - panel.clientHeight,
                  labelLines: Math.round(
                    rect(label).height / parseFloat(getComputedStyle(label).lineHeight),
                  ),
                  fontSize: getComputedStyle(text).fontSize,
                  background: style.backgroundColor,
                  frame: [style.boxShadow, style.outlineStyle, style.borderTopStyle].join(' / '),
                  colors,
                }
              })
            let base
            // 緊急の帯が立つと案内欄は帯の高さだけ下がる(#203)。緊急の間は、帯が立った直後を基準に比べる
            let ref
            const check = async (state, expected) => {
              const m = await measure()
              base ??= m
              ref ??= base
              if (state.startsWith('緊急解除後')) ref = base
              heights.add(m.height)
              if (m.display === 'none') failures.push(`${tag} ${state}: 伝達欄が出ていない`)
              const raising = state.startsWith('赤い言葉で緊急')
              if (m.height !== base.height || (!raising && m.guideTop !== ref.guideTop)) {
                failures.push(
                  `${tag} ${state}: 高さ・案内欄の位置が変わる(${base.height}/${ref.guideTop} → ${m.height}/${m.guideTop})`,
                )
              }
              if (raising) ref = m
              if (
                m.textBottom > m.boxBottom + 0.5 ||
                m.boxBottom > m.panelBottom + 0.5 ||
                m.textOverflowX > 0 ||
                m.scrollOverflow > 0
              ) {
                failures.push(
                  `${tag} ${state}: 文が欄に収まらない(text=${m.textBottom} box=${m.boxBottom} panel=${m.panelBottom} x=${m.textOverflowX} y=${m.scrollOverflow} font=${m.fontSize})`,
                )
              }
              if (m.labelLines !== 1) failures.push(`${tag} ${state}: 見出しが ${m.labelLines} 行`)
              if (m.labelClipped) failures.push(`${tag} ${state}: 見出しが欄からはみ出す`)
              if (m.arrowOverLabel) failures.push(`${tag} ${state}: 矢印が見出しに重なる`)
              if (m.background !== m.colors[expected]) {
                failures.push(
                  `${tag} ${state}: 背景色が ${m.background}(期待 ${expected}=${m.colors[expected]})`,
                )
              }
              // 「もう一度」の直後は、伝え直しを知らせる黄色の点滅(#123。box-shadow)があるので枠の検査をしない
              if (state !== 'もう一度' && m.frame !== 'none / none / none') {
                failures.push(`${tag} ${state}: 枠が付いている(${m.frame})`)
              }
              return m
            }
            const arrow = async (label) => {
              await page.locator(`.history-nav[aria-label="${label}"]`).click()
              await page.waitForTimeout(250)
            }

            const start = await check('起動直後', 'normal')
            // ホーム画面どうしで、タイルが 1px も動かないことを比べる
            const sameTiles = (state, a, b) => {
              if (a.tiles.join('|') !== b.tiles.join('|')) {
                failures.push(`${tag} ${state}: 下のタイルが動く`)
              }
            }
            await tap('はい')
            const yes = await check('はい', 'normal')
            // ホームの項目は伝達の前後で変わらない(#125)
            sameTiles('起動直後 → はい', start, yes)
            // #203: 赤い言葉は緊急に合流する(帯が立つ。新しく緊急になるので伝達欄は空に戻り、赤くならない)。
            // 赤い記録は履歴の過去の表示でだけ赤く出る
            await tap('不快')
            await tap('痛い')
            await tap('胸')
            await tap('とても')
            const red = await check('赤い言葉で緊急(最新が空)', 'normal')
            await arrow('前の伝達を表示')
            await check('過去(赤い記録)', 'urgent')
            await arrow('次の伝達を表示')
            await check('最新(空)へ戻る', 'normal')
            await tap('いいえ')
            const no = await check('緊急中のいいえ', 'normal')
            sameTiles('赤い言葉の後 → いいえ(緊急中のホーム)', red, no)
            await arrow('前の伝達を表示')
            await check('過去(赤い記録)', 'urgent')
            await arrow('次の伝達を表示')
            await check('最新(通常)へ戻る', 'normal')

            // 長文(h1 を直接長くして resize で再計算させる)
            await page.evaluate((text) => {
              document.querySelector('.message-panel h1').textContent = text
              window.dispatchEvent(new Event('resize'))
            }, LONG)
            await page.waitForTimeout(300)
            const long = await check('長文200字', 'normal')
            sameTiles('長文', red, long)

            await tap('もう一度')
            await check('もう一度', 'normal')
            // 帯の解除ボタンを 2 回押して解除する(#203) → 最新が空で履歴あり
            await tap('緊急')
            await tap('戻る')
            await page.locator('.emergency-clear').click()
            await page.waitForTimeout(700)
            await page.locator('.emergency-clear').click()
            await page.waitForTimeout(700)
            const cleared = await check('緊急解除後(最新が空)', 'normal')
            sameTiles('起動直後 と 緊急解除後', start, cleared)
          } catch (error) {
            failures.push(`${tag} ${error.message.split('\n')[0]}`)
          }
          await context.close()
        }
        if (heights.size > 1) {
          failures.push(
            `[message-panel ${width}x${height} ${theme}] 文字サイズ設定・内容で高さが違う(${[...heights]})`,
          )
        }
      }
      return failures
    }
    for (const vpFailures of await mapLimit(viewports, checkViewport)) failures.push(...vpFailures)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// #203: 帯の解除ボタンは、1 回目の後の文(「もう一度押すと解除します」)も 48px の高さの中に収まり、
// 帯の主文と重ならない(前後とも 48×48px 以上)。320x568・390x844・低い横長・文字特大で測る
async function checkClearButtonArmedFit(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  try {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [568, 320],
      [844, 390],
    ]) {
      for (const fontSize of ['standard', 'xlarge']) {
        const tag = `[clear-armed ${width}x${height} ${fontSize}]`
        const context = await browser.newContext({ viewport: { width, height } })
        const page = await context.newPage()
        await page.addInitScript(
          (value) => {
            window.localStorage.setItem('libra', JSON.stringify(value))
            window.localStorage.setItem(
              'libra:emergency',
              JSON.stringify({ active: true, details: ['苦しい'], sub: null }),
            )
          },
          { intervalMs: 600000, fontSize },
        )
        await page.goto(`http://localhost:${port}/`)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(400)
        const measure = () =>
          page.evaluate(() => {
            const button = document.querySelector('.emergency-clear')
            const message = document.querySelector('.emergency-status-message')
            const range = document.createRange()
            range.selectNodeContents(message)
            const textRight = Math.max(...[...range.getClientRects()].map((r) => r.right))
            const b = button.getBoundingClientRect()
            return {
              text: button.textContent,
              w: b.width,
              h: b.height,
              over: button.scrollHeight - button.clientHeight,
              overX: button.scrollWidth - button.clientWidth,
              gap: b.left - textRight,
              fontPx: Number.parseFloat(getComputedStyle(button).fontSize),
            }
          })
        const before = await measure()
        await page.locator('.emergency-clear').click()
        await page.waitForTimeout(200)
        const armed = await measure()
        for (const [name, m] of [
          ['通常', before],
          ['1回目の後', armed],
        ]) {
          if (m.w < 48 || m.h < 48) failures.push(`${tag} ${name}: 48px 未満(${m.w}x${m.h})`)
          if (m.over > 0 || m.overX > 0)
            failures.push(`${tag} ${name}: 文がボタンからはみ出す(縦 ${m.over}px 横 ${m.overX}px)`)
          if (m.gap < 0) failures.push(`${tag} ${name}: 主文と重なる(${m.gap.toFixed(1)}px)`)
          if (m.fontPx < 16) failures.push(`${tag} ${name}: 文字が 16px 未満(${m.fontPx}px)`)
        }
        if (armed.text !== 'もう一度押すと解除します')
          failures.push(`${tag} 1回目の後の文が違う(${armed.text})`)
        if (armed.w !== before.w || armed.h !== before.h)
          failures.push(`${tag} 1回目の前後でボタンの大きさが変わる`)
        await context.close()
      }
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// Issue #195: 下位へ進むパネルの右端の帯(.tile-nav::before)が、ラベルの文字・アイコンにかからない
// (ラベルの右端 <= タイルの右端 - 帯の幅 + 1px)。帯の位置(上・下・右端に接する)と pointer-events:none も見る。
// ホームの下位へ進むタイルを、390 と 320 の幅 x 標準・特大で測る。
async function checkNavEdgeBand(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  try {
    for (const [width, height] of [
      [390, 844],
      [320, 568],
    ]) {
      for (const fontSize of ['standard', 'xlarge']) {
        const context = await browser.newContext({ viewport: { width, height } })
        const page = await context.newPage()
        await page.addInitScript(
          (value) => window.localStorage.setItem('libra', JSON.stringify(value)),
          { intervalMs: 600000, fontSize },
        )
        await page.goto(`http://localhost:${port}/`)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(400)
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll('.grid-board .tile-nav')].map((tile) => {
            const tr = tile.getBoundingClientRect()
            const before = getComputedStyle(tile, '::before')
            const band = parseFloat(before.width)
            const label = tile.querySelector('.tile-label')
            const range = document.createRange()
            range.selectNodeContents(label)
            const textRight = Math.max(...[...range.getClientRects()].map((r) => r.right))
            return {
              name: label.textContent,
              bandWidth: band,
              tileRight: tr.right,
              labelRight: label.getBoundingClientRect().right,
              textRight,
              pe: before.pointerEvents,
              top: before.top,
              right: before.right,
              bottom: before.bottom,
              position: before.position,
            }
          }),
        )
        if (rows.length === 0)
          failures.push(`[nav-edge-band] ${width}x${height} ${fontSize} 下位へ進むタイルが無い`)
        for (const r of rows) {
          const where = `[nav-edge-band] ${width}x${height} ${fontSize} ${r.name}`
          const bandLeft = r.tileRight - r.bandWidth
          if (!(r.bandWidth > 0)) failures.push(`${where} 帯の幅が不正 ${r.bandWidth}`)
          if (r.labelRight > bandLeft + 1)
            failures.push(
              `${where} ラベルの矩形が帯にかかる (右端 ${r.labelRight.toFixed(1)} > 帯の左端 ${bandLeft.toFixed(1)})`,
            )
          if (r.textRight > bandLeft + 1)
            failures.push(
              `${where} ラベルの文字が帯にかかる (${r.textRight.toFixed(1)} > ${bandLeft.toFixed(1)})`,
            )
          if (r.pe !== 'none') failures.push(`${where} pointer-events が none でない ${r.pe}`)
          if (
            r.position !== 'absolute' ||
            r.top !== '0px' ||
            r.right !== '0px' ||
            r.bottom !== '0px'
          )
            failures.push(
              `${where} 帯が上・下・右端に接していない ${r.position} ${r.top} ${r.right} ${r.bottom}`,
            )
        }
        await context.close()
      }
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #128: パンくずの家アイコン・項目名・区切りの中心の高さが行の中で揃い(1px 以内)、
 * 階層を移っても家アイコンが上下に動かない。2 行に折り返す階層でも行ごとに揃う
 */
async function checkBreadcrumbCentered(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    [390, 844],
    [844, 390],
    [768, 1024],
    [320, 568],
    [280, 653],
  ]
  try {
    for (const [width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.addInitScript(() =>
        window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 60000 })),
      )
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(500)
      let homeCenter
      for (const label of [null, '不快', '痛い', '胸']) {
        if (label) {
          await page
            .locator('.grid-board .tile')
            .filter({ has: page.getByText(label, { exact: true }) })
            .first()
            .click()
          await page.waitForTimeout(700)
        }
        const items = await page.evaluate(() =>
          [...document.querySelectorAll('.screen-breadcrumb li')].map((li) => {
            const center = (r) => r.top + r.height / 2
            const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT)
            const texts = []
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent.trim()) continue
              const range = document.createRange()
              range.selectNodeContents(node)
              const rects = [...range.getClientRects()]
              const top = Math.min(...rects.map((r) => r.top))
              const bottom = Math.max(...rects.map((r) => r.bottom))
              texts.push((top + bottom) / 2)
            }
            const icon = li.querySelector('.breadcrumb-home')
            const separator = li.querySelector('.breadcrumb-separator')
            return {
              text: li.textContent,
              li: center(li.getBoundingClientRect()),
              textCenter: texts[0],
              icon: icon ? center(icon.getBoundingClientRect()) : null,
              separator: separator ? center(separator.getBoundingClientRect()) : null,
            }
          }),
        )
        const tag = `[breadcrumb-center ${width}x${height} ${label ?? 'ホーム'}]`
        for (const item of items) {
          for (const key of ['textCenter', 'icon', 'separator']) {
            if (item[key] !== null && Math.abs(item[key] - item.li) > 1) {
              failures.push(
                `${tag} 「${item.text}」の ${key} の中心 ${item[key]} が行の中心 ${item.li} とずれる`,
              )
            }
          }
        }
        homeCenter ??= items[0].icon
        if (Math.abs(items[0].icon - homeCenter) > 0.5) {
          failures.push(`${tag} 家アイコンが上下に動く(${homeCenter} → ${items[0].icon})`)
        }
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[breadcrumb-center] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #126/#127: ホームの格子を実描画で測る。
 * - 8 項目は縦長 2列×4行 / 横長 4列×2行で空きマス無し。モールス使用でもホームは 8 項目のまま
 *   (#203 段階 6 でモールスは「その他」の中へ移った)
 * - 丸ごと空く行が無い
 * - はい と いいえ は同じ段(上端・下端が一致)で、いいえ が はい のすぐ右に接する
 * - 全タイルが画面内で、ラベルはタイルからはみ出さない
 * - ラベルは下の予告に重ならない。アイコンはどの文字サイズ・端末でも出ていて(Issue #193)、ラベルの文字に
 *   重ならず、文字の 0.6 倍以上(高さが足りないセルではアイコンを縮める。高コントラストは標準より小さく
 *   ならないよう文字だけが数 px 大きくなる(#34)ぶん、アイコンは文字の約 0.87 倍まで下がる)
 * 起動直後・伝達後・緊急中(詳細を伝えてホームへ戻った状態)× 文字サイズ 標準/大/特大 × 高コントラスト OFF/ON で確かめる
 */
async function checkHomeGrid(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const viewports = [
    [320, 568],
    [390, 844],
    [600, 600],
    [600, 960],
    [768, 1024],
    [800, 1280],
    [820, 1180],
    [834, 1194],
    [1024, 1366],
    [568, 320],
    [667, 375],
    [844, 390],
    [1024, 768],
    [1280, 720],
  ]
  const looks = ['standard', 'large', 'xlarge'].flatMap((size) => [
    [size, false],
    [size, true],
  ])
  const states = [
    ['起動直後', []],
    ['伝達後', ['はい']],
    ['緊急中', ['緊急', '苦しい', 'はい']], // 緊急 → 苦しい(詳細)でホームへ戻り、はい を伝える
  ]
  try {
    // 画面サイズごとの検査は互いに独立(context が別)なので、画面サイズ単位で並列に回す(Issue #186)。
    // 検査の内容・基準・失敗メッセージは直列のときと同じ。失敗は画面サイズの並び順にまとめて出す。
    const checkViewport = async ([width, height]) => {
      const failures = []
      for (const morseEnabled of [false, true]) {
        for (const [fontSize, highContrast] of looks) {
          for (const [stateName, path] of states) {
            const name = `[home-grid ${width}x${height} ${morseEnabled ? 'モールス' : '通常'} ${fontSize}${highContrast ? ' 高コントラスト' : ''} ${stateName}]`
            const context = await browser.newContext({ viewport: { width, height } })
            const page = await context.newPage()
            await page.addInitScript(
              (value) => window.localStorage.setItem('libra', JSON.stringify(value)),
              { intervalMs: 60000, debounceMs: 0, morseEnabled, fontSize, highContrast },
            )
            await page.goto(`http://localhost:${port}/?dev`)
            await page.waitForTimeout(150)
            await pressLabels(page, path, 100)
            await page.evaluate(() => document.fonts.ready)
            await page.waitForTimeout(100)
            const m = await page.evaluate(() => {
              const board = document.querySelector('.grid-board')
              const style = getComputedStyle(board)
              const read = (el) => {
                const r = el.getBoundingClientRect()
                const label = el.querySelector('.tile-label')
                const range = document.createRange()
                if (label) range.selectNodeContents(label)
                const l = label ? range.getBoundingClientRect() : null
                const preview = el.querySelector('.tile-preview')
                const pr = preview ? preview.getBoundingClientRect() : null
                // アイコンと、ラベルの文字(テキストノードの行矩形)の交差。縦横どちらも食い込んだ量を見る
                const icon = el.querySelector('.tile-icon')
                const shown = icon && getComputedStyle(icon).display !== 'none'
                const ir = shown ? icon.getBoundingClientRect() : null
                let iconOverlap = 0
                if (ir && label) {
                  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
                  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                    if (!n.textContent.trim()) continue
                    const text = document.createRange()
                    text.selectNodeContents(n)
                    for (const x of text.getClientRects()) {
                      iconOverlap = Math.max(
                        iconOverlap,
                        Math.min(
                          Math.min(ir.right, x.right) - Math.max(ir.left, x.left),
                          Math.min(ir.bottom, x.bottom) - Math.max(ir.top, x.top),
                        ),
                      )
                    }
                  }
                }
                return {
                  hasIcon: !!icon,
                  iconOverlap,
                  // 出ているアイコンの大きさ ÷ ラベルの文字の大きさ
                  iconRatio: ir ? ir.height / parseFloat(getComputedStyle(label).fontSize) : null,
                  contentH:
                    r.height -
                    parseFloat(getComputedStyle(el).paddingTop) -
                    parseFloat(getComputedStyle(el).paddingBottom),
                  previewOverlap: l && pr && pr.height > 0 ? l.bottom - pr.top : 0,
                  text: label?.textContent ?? '',
                  display: getComputedStyle(el).display,
                  top: r.top,
                  bottom: r.bottom,
                  left: r.left,
                  right: r.right,
                  labelOut: l
                    ? Math.max(
                        r.left - l.left,
                        l.right - r.right,
                        r.top - l.top,
                        l.bottom - r.bottom,
                      )
                    : 0,
                }
              }
              return {
                crumb: document.querySelector('.screen-breadcrumb')?.textContent?.trim(),
                emergency: Boolean(document.querySelector('.emergency-status')),
                cols: style.gridTemplateColumns.split(' ').length,
                rows: style.gridTemplateRows.split(' ').length,
                scroll: board.scrollHeight - board.clientHeight,
                tiles: [...board.querySelectorAll('.tile')].map(read),
                empties: [...board.querySelectorAll('.tile-empty')].map(read),
                vw: window.innerWidth,
                vh: window.innerHeight,
              }
            })
            await context.close()
            const landscape = width > height
            // ホームはモールスの有無にかかわらず常に 8 項目(#203 段階 6)
            const count = 8
            const expected = landscape ? { cols: 4, rows: 2 } : { cols: 2, rows: 4 }
            if (m.crumb !== 'ホーム' || m.emergency !== (stateName === '緊急中')) {
              failures.push(`${name} 想定の状態でない(${m.crumb} emergency=${m.emergency})`)
              continue
            }
            if (m.tiles.length !== count) failures.push(`${name} 項目数 ${m.tiles.length}`)
            if (m.cols !== expected.cols || m.rows !== expected.rows) {
              failures.push(
                `${name} 格子 ${m.cols}列×${m.rows}行(期待 ${expected.cols}列×${expected.rows}行)`,
              )
            }
            // ホームはモールス使用でも空きマス無し(段階 6 でモールスは「その他」の中へ移り、
            // 旧仕様の「9 項目・空き 1 マス」は無くなった)
            if (m.empties.length !== 0) {
              failures.push(`${name} 空きマス ${m.empties.length}(期待 0)`)
            }
            const rowTops = new Set(m.tiles.map((t) => Math.round(t.top)))
            if (rowTops.size !== expected.rows) {
              failures.push(`${name} タイルのある段が ${rowTops.size}(期待 ${expected.rows})`)
            }
            const yes = m.tiles.find((t) => t.text === 'はい')
            const no = m.tiles.find((t) => t.text === 'いいえ')
            if (
              !yes ||
              !no ||
              Math.abs(yes.top - no.top) > 0.5 ||
              Math.abs(yes.bottom - no.bottom) > 0.5 ||
              Math.abs(no.left - yes.right) > 1
            ) {
              failures.push(
                `${name} はい と いいえ が同じ段で隣り合っていない ${JSON.stringify({ yes, no })}`,
              )
            }
            if (m.scroll > 1) failures.push(`${name} 格子がスクロールする(${m.scroll}px)`)
            for (const t of m.tiles) {
              if (t.display === 'none') failures.push(`${name} 「${t.text}」が非表示`)
              if (t.left < -1 || t.top < -1 || t.right > m.vw + 1 || t.bottom > m.vh + 1) {
                failures.push(`${name} 「${t.text}」が画面外`)
              }
              if (t.previewOverlap > 1) {
                failures.push(
                  `${name} 「${t.text}」のラベルと予告が ${t.previewOverlap.toFixed(1)}px 重なる`,
                )
              }
              if (t.iconOverlap > 1) {
                failures.push(
                  `${name} 「${t.text}」のアイコンがラベルの文字に ${t.iconOverlap.toFixed(1)}px 重なる`,
                )
              }
              // Issue #193: アイコンは、どの端末・文字サイズでも隠さない
              if (t.hasIcon && t.iconRatio === null) {
                failures.push(`${name} 「${t.text}」のアイコンが出ていない(非表示)`)
              }
              // Issue #193: ホームの低いセル(中身 100〜150px)もアイコンを上に積むので、文字の 0.6 倍まで縮めることを許す
              // 150px 以上のセルは従来の下限(通常 0.98、高コントラスト 0.85)。100〜150px の積みセルだけ 0.6
              const minIconRatio = t.contentH >= 150 ? (highContrast ? 0.85 : 0.98) : 0.6
              if (t.iconRatio !== null && t.iconRatio < minIconRatio) {
                failures.push(
                  `${name} 「${t.text}」のアイコンが小さすぎる(文字の ${t.iconRatio.toFixed(2)} 倍。下限 ${minIconRatio})`,
                )
              }
              if (t.labelOut > 1) {
                failures.push(
                  `${name} 「${t.text}」のラベルがタイルから ${t.labelOut.toFixed(1)}px はみ出す`,
                )
              }
            }
          }
        }
      }
      return failures
    }
    for (const vpFailures of await mapLimit(viewports, checkViewport)) failures.push(...vpFailures)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * 押しっぱなしのスイッチのリピート(同じキーの keyboard.down の2回目以降は repeat: true)で、介助者メニューの
 * 値が変わらず、ボタンが実行されないこと。本人がキーを押した後にメニューが開き、ラジオや確認中の
 * 「初期値に戻す」にフォーカスがある状態を作る。jsdom は既定の動作を起こさないので実ブラウザで確かめる
 */
async function checkCaregiverKeyRepeat(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const cases = [
    {
      title: 'ラジオ',
      keys: ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'Space'],
      tab: '音と振動',
      prepare: (page) => page.locator('label.caregiver-radio', { hasText: '全部読む' }).click(),
    },
    {
      title: 'チェックボックス',
      keys: ['Enter', 'Space'],
      tab: '音と振動',
      prepare: (page) => page.locator('.caregiver-tabpanel input[type="checkbox"]').first().focus(),
    },
    {
      title: '確認中の初期値に戻す',
      keys: ['Enter', 'Space'],
      tab: '選び方',
      prepare: (page) => page.locator('.caregiver-reset-button').click(),
    },
  ]
  try {
    for (const { title, keys, tab, prepare } of cases) {
      for (const key of keys) {
        const name = `[caregiver-key-repeat ${title} ${key}]`
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
        const page = await context.newPage()
        await page.addInitScript(() =>
          window.localStorage.setItem(
            'libra',
            JSON.stringify({ intervalMs: 5000, hapticsEnabled: true }),
          ),
        )
        await page.goto(`http://localhost:${port}/`)
        await page.waitForTimeout(300)
        await page.keyboard.down(key) // 本人がメニューの開く前から押している
        await openCaregiverTab(page, tab)
        await prepare(page)
        const saved = () => page.evaluate(() => window.localStorage.getItem('libra'))
        const before = await saved()
        for (let i = 0; i < 3; i += 1) await page.keyboard.down(key)
        await page.keyboard.up(key)
        await page.waitForTimeout(200)
        const after = await saved()
        if (after !== before) failures.push(`${name} 設定が変わった: ${before} -> ${after}`)
        if ((await page.locator('.caregiver-panel').count()) !== 0) {
          failures.push(`${name} メニューが閉じない`)
        }
        await context.close()
      }
    }
  } catch (error) {
    failures.push(`[caregiver-key-repeat] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * #174: 語の途中で改行しない。2 行の予告は「・」の後だけで改行し、3 行目が無く(下に字の端が残らない)、
 * 字が箱の左右からはみ出さない(「…」が欠けない)。画面下の案内は 1 件ごとに 1 行にまとまる。
 * 5 つの画面サイズ × 文字サイズ 3 段階で、ホーム・返事・不快と、再起動で復元した緊急中のホームを確かめる
 */
async function checkWrapping(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  let twoLinePreviews = 0
  let oneLinePreviews = 0
  let restoredNotes = 0
  const viewports = [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [1280, 720],
  ]
  try {
    for (const [width, height] of viewports) {
      for (const fontSize of ['standard', 'large', 'xlarge']) {
        const context = await browser.newContext({ viewport: { width, height } })
        const page = await context.newPage()
        await page.addInitScript(
          (size) =>
            window.localStorage.setItem(
              'libra',
              JSON.stringify({
                intervalMs: 60000,
                debounceMs: 0,
                fontSize: size,
                voiceMode: 'off',
              }),
            ),
          fontSize,
        )
        const open = async () => {
          await page.goto(`http://localhost:${port}/`)
          await page.evaluate(() => document.fonts.ready)
          await page.waitForTimeout(400)
        }
        const tap = async (label) => {
          await page
            .locator('.grid-board .tile')
            .filter({ has: page.getByText(label, { exact: true }) })
            .first()
            .click()
          await page.waitForTimeout(500)
        }
        const check = async (screen) => {
          const tag = `[wrapping ${width}x${height} ${fontSize} ${screen}]`
          const result = await page.evaluate(() => {
            // 要素の文字を、描画された行ごとに分ける
            const lines = (element) => {
              const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
              const out = []
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                for (let i = 0; i < node.length; i += 1) {
                  const range = document.createRange()
                  range.setStart(node, i)
                  range.setEnd(node, i + 1)
                  const rect = [...range.getClientRects()].find((r) => r.width > 0)
                  if (!rect) continue
                  const last = out[out.length - 1]
                  if (!last || Math.abs(rect.top - last.top) > 4) {
                    out.push({ text: '', top: rect.top, left: rect.left, right: rect.right })
                  }
                  const line = out[out.length - 1]
                  line.text += node.data[i]
                  line.left = Math.min(line.left, rect.left)
                  line.right = Math.max(line.right, rect.right)
                }
              }
              return out
            }
            return {
              previews: [...document.querySelectorAll('.tile-preview')].map((p) => {
                const box = p.getBoundingClientRect()
                const rows = lines(p)
                const full = p.parentElement.querySelector('.tile-preview-full')
                return {
                  twoLines: getComputedStyle(p).webkitLineClamp === '2',
                  rows: rows.map((r) => r.text),
                  shown: rows.map((r) => r.text).join(''),
                  full: full?.textContent ?? '',
                  fullHidden: p.getAttribute('aria-hidden') === 'true',
                  outside: rows.some((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5),
                  overflow: p.scrollHeight - p.clientHeight,
                  overWidth: p.scrollWidth - p.clientWidth,
                }
              }),
              notes: [...document.querySelectorAll('.screen-notes li')].map((li) =>
                lines(li).map((r) => r.text),
              ),
            }
          })
          for (const p of result.previews) {
            if (p.twoLines) twoLinePreviews += 1
            else oneLinePreviews += 1
            const text = JSON.stringify(p.rows)
            if (p.rows.length > (p.twoLines ? 2 : 1) || p.overflow > 1 || p.overWidth > 1) {
              failures.push(
                `${tag} 予告が ${p.twoLines ? 2 : 1} 行に収まらない(${text} ${p.overflow}px ${p.overWidth}px)`,
              )
            }
            if (p.rows.slice(0, -1).some((row) => !row.endsWith('・'))) {
              failures.push(`${tag} 予告が「・」以外で改行する(${text})`)
            }
            if (p.outside) failures.push(`${tag} 予告の字が箱の左右からはみ出す(${text})`)
            // 省くときは、項目の区切り(「・」)で切って「…」を付ける(既定のフレーズでは文字の途中で切らない)
            if (p.shown !== p.full && p.full !== '') {
              const head = p.shown.replace(/…$/, '')
              const cutAtItem =
                p.shown.endsWith('…') &&
                p.full.startsWith(head) &&
                (p.full[head.length] === '・' || p.full[head.length - 1] === '・')
              // 入った項目が 1 つ以下のときだけ、次の項目を文字の途中まで見せてよい(長いフレーズの編集など)
              const wholeItems = head.split('・').length - 1
              if (!cutAtItem && !(p.shown.endsWith('…') && wholeItems <= 1)) {
                failures.push(`${tag} 予告を項目の途中で切っている(${p.shown})`)
              }
            }
            if (!p.fullHidden || p.full === '') {
              failures.push(`${tag} 予告の全文が読み上げ用に 1 回だけ置かれていない`)
            }
          }
          // 支援技術には、タイルの名前の続きとして全文が 1 回だけ出る(省いた分も読める)
          const snapshot = await page.locator('.grid-board').ariaSnapshot()
          for (const p of result.previews) {
            if (p.full && snapshot.split(p.full).length !== 2) {
              failures.push(`${tag} 予告の全文が読み上げに 1 回だけ出ていない(${p.full})`)
            }
          }
          for (const rows of result.notes) {
            if (rows.length !== 1) {
              failures.push(`${tag} 下の案内が途中で改行する(${JSON.stringify(rows)})`)
            }
          }
          return result
        }
        try {
          await open()
          await check('ホーム')
          for (const label of ['返事', '不快']) {
            await open()
            await tap(label)
            await check(label)
          }
          await open()
          await tap('緊急')
          await tap('戻る')
          await tap('はい')
          await open()
          restoredNotes += (await check('緊急を復元したホーム')).notes.length === 2 ? 1 : 0
        } catch (error) {
          failures.push(`[wrapping ${width}x${height} ${fontSize}] ${error.message.split('\n')[0]}`)
        }
        await context.close()
      }
    }
    if (twoLinePreviews === 0) failures.push('[wrapping] 2 行の予告が 1 つも無い(検査の空振り)')
    if (oneLinePreviews === 0) failures.push('[wrapping] 1 行の予告が 1 つも無い(検査の空振り)')
    // 長いフレーズに編集したときも、予告が最初の 1 項目だけにならない(次の項目を文字の途中まで見せる)
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const page = await context.newPage()
      const label = 'あいうえおかきくけこさしすせそ'
      // 不快の定型文を長いもの 1 つに差し替えたパネル定義(保存キー libra:panels。Issue #239 段 2)
      const panels = await panelsWith({
        discomfort: [{ id: 'suffering', label, text: '苦しいです。' }],
      })
      await page.addInitScript((value) => {
        window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 60000 }))
        window.localStorage.setItem('libra:panels', value)
      }, panels)
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(400)
      const custom = await page.evaluate(() => {
        const tile = [...document.querySelectorAll('.grid-board .tile')].find(
          (t) => t.querySelector('.tile-label')?.textContent === '不快',
        )
        const visible = tile.querySelector('.tile-preview')
        const box = visible.getBoundingClientRect()
        return {
          shown: visible.textContent,
          full: tile.querySelector('.tile-preview-full').textContent,
          overflow: visible.scrollHeight - visible.clientHeight,
          right: visible.scrollWidth - visible.clientWidth,
          box: box.height,
        }
      })
      if (!custom.shown.startsWith('痛い・あい') || !custom.shown.endsWith('…')) {
        failures.push(
          `[wrapping custom] 長いフレーズの予告が最初の項目だけになった(${custom.shown})`,
        )
      }
      if (!custom.full.includes(label)) {
        failures.push(`[wrapping custom] 予告の全文に長いフレーズが無い(${custom.full})`)
      }
      if (custom.overflow > 1 || custom.right > 1) {
        failures.push(
          `[wrapping custom] 予告が 2 行に収まらない(${custom.overflow}px ${custom.right}px)`,
        )
      }
      await context.close()
    }
    if (restoredNotes !== viewports.length * 3) {
      failures.push(`[wrapping] 下の案内が 2 件の状態に達していない(${restoredNotes})`)
    }
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// weight は CI(PR #190 の実行ログ)で実測した各検査の所要秒(font-size-monotonic / message-panel-fixed /
// home-grid は画面サイズ並列にした後の値)。CI で検査を分割するときの振り分けに使う(lib.mjs の assignShards)。
// 検査を足したら weight も付けること(単体テスト e2e-shards.test.ts が見ている)。
// 単体テストが import できるよう export する(直接実行したときだけ走らせる)。
export const layoutChecks = [
  { name: 'caregiver-key-repeat', fast: true, weight: 12, run: checkCaregiverKeyRepeat },
  { name: 'caregiver-choices', weight: 41, run: checkCaregiverChoices },
  { name: 'caregiver-tab-reveal', weight: 19, run: checkCaregiverTabReveal },
  { name: 'caregiver-landscape', weight: 30, run: checkCaregiverLandscape },
  { name: 'letters-scroll', weight: 31, run: checkLettersScrollLayout },
  { name: 'no-overlap', fast: true, weight: 6, run: checkNoOverlapWithFixedControls },
  { name: 'heading-fit', fast: true, weight: 7, run: checkHeadingFit },
  { name: 'xlarge-fit', weight: 51, run: checkLabelsFitAtXlarge },
  { name: 'font-size-monotonic', weight: 101, run: checkFontSizeMonotonicity },
  { name: 'issue37-small-viewport', weight: 33, run: checkIssue37SmallViewport },
  { name: 'preview-two-lines-overlap', weight: 76, run: checkTilePreviewTwoLineOverlap },
  { name: 'tight-labels-and-ring', weight: 52, run: checkTightScreenLabelsAndRing },
  { name: 'morse-legend-fit', weight: 69, run: checkMorseLegendFit },
  { name: 'realdevice-feedback', weight: 27, run: checkRealDeviceFeedbackLayout },
  {
    name: 'repeat-pulse-reduced-motion',
    fast: true,
    weight: 6,
    run: checkRepeatPulseReducedMotion,
  },
  { name: 'message-panel-fixed', weight: 114, run: checkMessagePanelFixed },
  { name: 'breadcrumb-center', fast: true, weight: 15, run: checkBreadcrumbCentered },
  { name: 'nav-edge-band', fast: true, weight: 20, run: checkNavEdgeBand },
  { name: 'clear-armed-fit', fast: true, weight: 15, run: checkClearButtonArmedFit },
  { name: 'home-grid', weight: 146, run: checkHomeGrid },
  { name: 'wrapping', weight: 85, run: checkWrapping },
]

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runChecks(layoutChecks, { basePort: 4740 })
}
