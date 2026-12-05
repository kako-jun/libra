#!/usr/bin/env node
// 本人画面の導線(戻る・パンくず・緊急の保持)の e2e。実ブラウザで画面遷移を実際に踏む。
//
// 事前に `npm run build` で dist/ を作っておくこと。実行方法は docs/development.md 参照。
//
// - back-navigation-and-emergency-retention: 緊急詳細の戻る・状態保持、通常下位画面の戻る→緊急順、痛い場所から不快への親戻り
// - breadcrumb-not-truncated: パンくずが省略されず、折り返した祖先ボタンで正しい画面へ戻れる(#69/#81)
// - press-anywhere: ボタン以外を押すと黄色を選ぶ(#134)。タッチとマウスで、背景の押下で画面が変わって指の下に
//   現れたボタンへ同じ押下の click が届いても動かないこと、パネル・ボタンは自分の操作だけをすることを実描画で踏む
// - idle-ring: 無操作で起きる動きの右下の円(#139)。ホームに無く、下位画面と介助者メニューでは画面内の右下に描かれ、
//   パネル・案内の文・タブの中身に重ならない。偽の時計で、円が満ちる時刻に画面が動くことも確かめる
// - no-periodic-audio: 意図しない周期音が無いことの回帰検査(#32「コンコン」)。AudioContext の oscillator・
//   AudioBufferSourceNode・<audio> の再生・読み上げ・振動を実ブラウザで記録し、通常時の無操作ではどれも
//   周期的に出ず、緊急中は音・読み上げが一切出ず振動だけが 3 秒周期で出て、解除後は振動も止まることを確かめる

import { launchBrowser, runChecks, startServer } from './lib.mjs'

async function checkBackNavigationAndEmergencyRetention(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } })
    await page.addInitScript(() => {
      localStorage.setItem(
        'libra',
        JSON.stringify({ intervalMs: 500, headHoldMultiplier: 1, morseEnabled: true }),
      )
    })
    await page.goto(`http://localhost:${port}/`)
    // 起動直後は先頭(緊急)にカーソルがあるが、読み込み・初回描画の最中に押すと入力が取りこぼされることが
    // ある(全スイートを続けて回すと稀に出た)。描画が落ち着いてから、カーソルが次に緊急へ来た時に押す
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(800)
    const labels = () => page.locator('.grid-board .tile-label').allTextContents()
    const press = async () => {
      await page.keyboard.press('Space')
      await page.waitForTimeout(550)
    }
    const waitForCursor = async (label) => {
      await page.waitForFunction(
        (expected) =>
          document.querySelector('.tile.scanning .tile-label')?.textContent === expected,
        label,
        { timeout: 8000 },
      )
    }
    const select = async (label) => {
      await waitForCursor(label)
      await press()
    }

    await select('緊急')
    const urgentLabels = await labels()
    if (urgentLabels[0] !== '戻る' || urgentLabels.includes('緊急') || urgentLabels.length < 2) {
      failures.push(
        '[navigation] urgentDetail must start with Back and contain details without a duplicate Emergency tile',
      )
    }
    await page.waitForFunction(
      () => document.querySelector('.emergency-status-message')?.textContent?.includes('緊急です'),
      null,
      { timeout: 5000 },
    )
    await select('戻る')
    if ((await labels())[0] !== '緊急')
      failures.push('[navigation] urgentDetail Back did not return to home')
    if (!(await page.locator('.emergency-status-message').count())) {
      failures.push('[navigation] emergency state was cleared when returning from urgentDetail')
    }
    await select('緊急')
    await select('苦しい')
    if (!((await page.locator('.emergency-details').textContent()) ?? '').includes('苦しい')) {
      failures.push('[navigation] selected emergency detail was not retained')
    }

    // 通常下位 ScreenId は、スキャン選択で実際に入り、戻るを選んで直前の親メニューへ戻る。
    // 親のタイル構成を遷移前に保存し、見出しが同じ画面(discomfort / discomfortOther等)も区別する。
    const routes = [
      ['discomfort', ['不快']],
      ['discomfortOther', ['不快', 'その他']],
      ['discomfortMore', ['不快', 'その他', 'その他']],
      ['painLocation', ['不快', '痛い']],
      ['painHead', ['不快', '痛い', '頭・首']],
      ['painBack', ['不快', '痛い', '肩・背中・腰']],
      ['painBelly', ['不快', '痛い', 'おなか・お尻']],
      ['painArm', ['不快', '痛い', '腕・手']],
      ['painLeg', ['不快', '痛い', '脚・足']],
      ['painIntensity', ['不快', '痛い', '頭・首', '頭']],
      ['reply', ['返事']],
      ['replyMore', ['返事', 'その他']],
      ['replyMore2', ['返事', 'その他', 'その他']],
      ['requests', ['要望']],
      ['requestsMore', ['要望', 'その他']],
      ['requestsMore2', ['要望', 'その他', 'その他']],
      // ホームの「その他」と、その下の画面(#203 段階 6)。文字盤・モールスも その他 の下へ移った
      ['homeOther', ['その他']],
      ['feelingsMain', ['その他', '気持ち']],
      ['feelingsMore', ['その他', '気持ち', 'その他']],
      ['greetingsMain', ['その他', 'あいさつ']],
      ['greetingsMore', ['その他', 'あいさつ', 'その他']],
      ['surroundingsMain', ['その他', 'まわり']],
      ['surroundingsMore', ['その他', 'まわり', 'その他']],
      ['questionsMain', ['その他', '聞きたい']],
      ['questionsMore', ['その他', '聞きたい', 'その他']],
      ['letters', ['その他', '文字盤']],
      ['lettersRow', ['その他', '文字盤', 'あ行']],
      ['morse', ['その他', 'モールス']],
    ]
    for (const [screen, path] of routes) {
      let parentLabels = []
      for (let index = 0; index < path.length; index += 1) {
        if (index === path.length - 1) parentLabels = await labels()
        await select(path[index])
      }
      if (screen === 'morse') {
        // モールスは入力画面に戻るタイルを表示しない専用入力モード。定義済みの
        // 「・を5回 → 待つ」復帰操作が親(home)へ戻ることを確認する。
        for (let dot = 0; dot < 5; dot += 1) {
          await page.keyboard.down('Space')
          await page.waitForTimeout(100)
          await page.keyboard.up('Space')
          await page.waitForTimeout(150)
        }
        await page.waitForTimeout(1600)
        if (await page.locator('.morse-panel').count()) {
          failures.push('[navigation] morse return operation did not leave morse screen')
        }
        if (!(await page.locator('.emergency-status-message').count())) {
          failures.push('[navigation] emergency state was cleared while returning from morse')
        }
        if (!((await page.locator('.emergency-details').textContent()) ?? '').includes('苦しい')) {
          failures.push('[navigation] emergency detail was cleared while returning from morse')
        }
        continue
      }

      const childLabels = await labels()
      if (childLabels[0] !== '戻る') {
        failures.push(`[navigation] ${screen} does not expose Back as its first item`)
        continue
      }
      if (screen !== 'urgentDetail' && childLabels[1] !== '緊急') {
        failures.push(`[navigation] ${screen} does not expose Emergency as its second item`)
      }
      await select('戻る')
      const actualParentLabels = await labels()
      if (JSON.stringify(actualParentLabels) !== JSON.stringify(parentLabels)) {
        failures.push(
          `[navigation] ${screen} Back did not return to its immediate parent: ${JSON.stringify(actualParentLabels)}`,
        )
      }
      if (!(await page.locator('.emergency-status-message').count())) {
        failures.push(`[navigation] emergency state was cleared after backing out of ${screen}`)
      }
      if (!((await page.locator('.emergency-details').textContent()) ?? '').includes('苦しい')) {
        failures.push(`[navigation] emergency detail was cleared after backing out of ${screen}`)
      }

      // 各ケースの開始位置をhomeへ戻す。親から戻る操作も同じ実入力で行う。
      while ((await labels())[0] !== '緊急') await select('戻る')
    }
  } catch (error) {
    failures.push(`[navigation] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// Issue #81 M1/S1: パンくずの祖先は押して戻るボタン(#69)。16px の文字が狭い画面の深い階層や、
// 介助者が付けた長い自作ラベル(最大 20 字)で「…」に省略されたり、介助者ボタンの下へはみ出して
// 読めなくなってはならない。収まらないときは折り返し、省略(text-overflow)しない。
// 実描画で次を測る: (i) 列(ul)が scrollWidth <= clientWidth、(ii) 各 li の右端が .screen-guide-copy の右端以内、
// (iii) li と介助者ボタン、(iv) li と h2 の矩形が重ならない、(v) 各 li の computed font-size が 16px 以上、
// (vi) 折り返した祖先ボタンを押すと正しい画面へ移動する(#69)、(vii) 縦スクロールが出ない。
// li 自身は overflow を持たないので li.scrollWidth だけでは「列からのはみ出し」を拾えない。
const LONG_PAIN_LABEL = '右の脇腹から背中にかけての奥のあたり'

async function checkBreadcrumbNotTruncated(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [390, 844],
    ]) {
      const page = await browser.newPage({ viewport: { width, height } })
      await page.addInitScript((label) => {
        localStorage.setItem(
          'libra',
          JSON.stringify({
            intervalMs: 600000,
            phrasesVersion: 1,
            phrases: {
              // 長い自作ラベルは、細かい部位のグループ(脚・足)に入れる(#203 段階 5。
              // painLocation から画面に出るのは胸だけになったため)
              painLeg: [{ id: 'long', label, text: '脇腹が痛いです。' }],
            },
          }),
        )
      }, LONG_PAIN_LABEL)
      const home = async () => {
        await page.goto(`http://localhost:${port}/`)
        await page.evaluate(() => document.fonts.ready)
      }
      const open = async (label) => {
        await page
          .locator('.tile', {
            has: page.locator('.tile-label', { hasText: new RegExp(`^${label}$`) }),
          })
          .first()
          .click()
        await page.waitForTimeout(500)
      }
      const measure = async (caseName, expected) => {
        await page.evaluate(() => document.fonts.ready)
        const r = await page.evaluate(() => {
          const ul = document.querySelector('.screen-breadcrumb')
          const copy = document.querySelector('.screen-guide-copy')
          const control = document.querySelector('.screen-guide .message-panel-controls button')
          const h2 = document.querySelector('.screen-guide h2')
          const copyRight = copy.getBoundingClientRect().right
          const hit = (a, b) =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
          const controlRect = control.getBoundingClientRect()
          const h2Rect = h2.getBoundingClientRect()
          return {
            ulOverflow: ul.scrollWidth - ul.clientWidth,
            vScroll: document.documentElement.scrollHeight - innerHeight,
            lis: [...ul.querySelectorAll('li')].map((li) => {
              const rect = li.getBoundingClientRect()
              const button = li.querySelector('button')
              // 区切りは最後の行の中央(#128。折り返した項目で 2 行の間に浮かない)
              const separator = li.querySelector('.breadcrumb-separator')
              let separatorOff = 0
              let lineCount = 1
              const content = li.querySelector('.breadcrumb-link, .breadcrumb-current')
              if (separator && content) {
                const range = document.createRange()
                const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT)
                const lines = []
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                  range.selectNodeContents(node)
                  lines.push(...range.getClientRects())
                }
                lineCount = new Set(lines.map((x) => Math.round(x.top))).size
                const last = lines.reduce((a, b) => (b.top > a.top ? b : a))
                const box = separator.getBoundingClientRect()
                separatorOff = box.top + box.height / 2 - (last.top + last.height / 2)
              }
              return {
                separatorOff,
                lineCount,
                text: li.textContent,
                liCut: li.scrollWidth > li.clientWidth,
                buttonCut: button ? button.scrollWidth > button.clientWidth : false,
                outside: rect.right > copyRight + 0.5,
                overControl: hit(rect, controlRect),
                overH2: hit(rect, h2Rect),
                fontSize: parseFloat(getComputedStyle(li).fontSize),
              }
            }),
          }
        })
        const tag = `[breadcrumb ${width}x${height} ${caseName}]`
        const texts = r.lis.map((x) => x.text)
        if (JSON.stringify(texts) !== JSON.stringify(expected)) {
          failures.push(`${tag} unexpected path ${JSON.stringify(texts)}`)
        }
        if (r.ulOverflow > 0) failures.push(`${tag} list overflows its column by ${r.ulOverflow}px`)
        if (r.vScroll > 0) failures.push(`${tag} page scrolls vertically by ${r.vScroll}px`)
        if (caseName === 'longLabel' && !r.lis.some((x) => x.lineCount > 1)) {
          failures.push(`${tag} 折り返す項目が無い(区切りの検査が空振り)`)
        }
        for (const x of r.lis) {
          if (Math.abs(x.separatorOff) > 1) {
            failures.push(
              `${tag} "${x.text}" の区切りが最後の行の中央から ${x.separatorOff.toFixed(1)}px ずれる`,
            )
          }
          if (x.liCut || x.buttonCut) failures.push(`${tag} "${x.text}" is truncated`)
          if (x.outside) failures.push(`${tag} "${x.text}" sticks out of the guide column`)
          if (x.overControl) failures.push(`${tag} "${x.text}" overlaps the caregiver button`)
          if (x.overH2) failures.push(`${tag} "${x.text}" overlaps the heading`)
          if (x.fontSize < 16) failures.push(`${tag} "${x.text}" font-size ${x.fontSize}px < 16px`)
        }
      }
      await home()
      await open('不快')
      await open('痛い')
      await open('胸')
      await measure('painIntensity', ['ホーム', '不快', '胸', '痛みの強さ'])
      await home()
      await open('その他')
      await open('文字盤')
      await open('あ行')
      await measure('lettersRow', ['ホーム', 'その他', '文字盤', 'あ行', '文字盤・文字'])
      if (width !== 360) {
        // 介助者が付けた 18 字の自作ラベル。1 項目だけで列に入りきらないので、その項目の中で折り返す
        await home()
        await open('不快')
        await open('痛い')
        await open('脚・足')
        await open(LONG_PAIN_LABEL)
        await measure('longLabel', ['ホーム', '不快', LONG_PAIN_LABEL, '痛みの強さ'])
        // 折り返した祖先もボタンのまま押せて、その部位を選んだまとまりの画面へ戻る(#69。
        // #203 段階 5 で、強さのパンくずの場所ラベルの移動先は痛い場所ではなく選んだ画面になった)
        await page.locator('.screen-breadcrumb .breadcrumb-link', { hasText: '右の脇腹' }).click()
        await page.waitForTimeout(500)
        const crumbs = await page.evaluate(() =>
          [...document.querySelectorAll('.screen-breadcrumb li')].map((li) => li.textContent),
        )
        if (
          JSON.stringify(crumbs) !== JSON.stringify(['ホーム', '不快', '痛い場所', '脚・足'])
        ) {
          failures.push(
            `[breadcrumb ${width}x${height} longLabel click] unexpected path ${JSON.stringify(crumbs)}`,
          )
        }
      }
      await page.close()
    }
  } catch (error) {
    failures.push(`[breadcrumb-not-truncated] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkPressAnywhere(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    for (const mode of ['touch', 'mouse']) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: mode === 'touch',
        isMobile: mode === 'touch',
      })
      const page = await context.newPage()
      const state = () =>
        page.evaluate(() => {
          const h1 = document.querySelector('.message-panel h1')
          return {
            path: [...document.querySelectorAll('.screen-breadcrumb li')]
              .map((li) => li.textContent.trim())
              .join('>'),
            message: h1 && h1.getClientRects().length > 0 ? h1.textContent : null,
            panelLabel: document.querySelector('.message-panel-label')?.textContent,
            emergency: !!document.querySelector('.emergency-status'),
            menu: !!document.querySelector('.caregiver-overlay'),
          }
        })
      const expectState = async (name, expected) => {
        await page.waitForTimeout(300)
        const actual = await state()
        for (const [key, value] of Object.entries(expected)) {
          if (actual[key] !== value) {
            failures.push(
              `[press-anywhere ${mode}] ${name}: ${key}=${JSON.stringify(actual[key])} (期待 ${JSON.stringify(value)})`,
            )
          }
        }
      }
      const load = async (settings = {}) => {
        await page.goto(`http://localhost:${port}/`)
        await page.evaluate((extra) => {
          localStorage.clear()
          localStorage.setItem('libra', JSON.stringify({ intervalMs: 2000, ...extra }))
        }, settings)
        await page.reload()
        await page.waitForSelector('.tile.scanning')
        await page.evaluate(() => document.fonts.ready)
      }
      const waitYellow = (label) =>
        page.waitForFunction(
          (l) => document.querySelector('.tile.scanning .tile-label')?.textContent === l,
          label,
          { timeout: 40000, polling: 20 },
        )
      const at = async (selector, ratioX = 0.5) => {
        const box = await page.locator(selector).first().boundingBox()
        return { x: box.x + box.width * ratioX, y: box.y + box.height / 2 }
      }
      const pressAt = async ({ x, y }) => {
        if (mode === 'touch') await page.touchscreen.tap(x, y)
        else await page.mouse.click(x, y)
      }
      const tapTile = async (label) => {
        await page.waitForTimeout(600)
        await pressAt(await at(`.grid-board .tile[aria-label="${label}"]`))
      }

      // 現在地の「ホーム」はリンクでない(背景)。押して下位画面になると、同じ場所に「ホーム」のリンクが現れる
      await load()
      const homeText = await at('.screen-breadcrumb li', 0.8)
      await waitYellow('不快')
      await pressAt(homeText)
      await expectState('背景で黄色の不快。現れたリンクは動かない', { path: 'ホーム>不快' })
      await page.waitForTimeout(600)
      await pressAt(await at('.breadcrumb-link'))
      await expectState('次の押下ではリンクが効き、黄色は選ばない', {
        path: 'ホーム',
        emergency: false,
        message: null,
      })

      // 伝達欄の端を押して 2 件目を伝えると、同じ場所に矢印が現れる
      await load()
      await tapTile('いいえ')
      await waitYellow('はい')
      await pressAt(await at('.message-panel', 0.03))
      await expectState('背景で黄色のはい。現れた矢印は動かない', {
        message: 'はい。',
        panelLabel: '直前に伝えたこと',
      })

      // パネルは押したパネルだけ。「介助者用」は開くだけで、閉じても背後へ届かない
      await load()
      await waitYellow('はい')
      await pressAt(await at('.grid-board .tile[aria-label="いいえ"]'))
      await expectState('パネルは押したパネルだけ', { message: 'いいえ。', emergency: false })
      await load()
      await pressAt(await at('.caregiver-button'))
      await expectState('介助者用はメニューを開くだけ', { menu: true, emergency: false })
      await pressAt(await at('.caregiver-close'))
      await expectState('閉じる押下は背後へ届かない', {
        menu: false,
        emergency: false,
        path: 'ホーム',
        message: null,
      })

      // 矢印を押しても黄色は選ばない。端に着いて矢印が消えた同じ場所を続けて押しても選ばない(#129)。
      // 黄色が先頭の緊急にある間に押す(選ばれてしまうと緊急になるので、すぐ分かる)
      await load({ intervalMs: 60000 })
      await tapTile('はい')
      await tapTile('いいえ')
      await page.waitForTimeout(700)
      for (const [arrow, label] of [
        ['前の伝達を表示', '過去に伝えたこと　1件前'],
        ['次の伝達を表示', '直前に伝えたこと'],
      ]) {
        const spot = await at(`.history-nav[aria-label="${arrow}"]`)
        for (const nth of ['1 回目(矢印)', '2 回目(矢印が消えた同じ場所)']) {
          await pressAt(spot)
          await expectState(`${arrow} ${nth}: 黄色(緊急)を選ばない`, {
            emergency: false,
            path: 'ホーム',
            panelLabel: label,
          })
          await page.waitForTimeout(400)
        }
        const left = await page.locator(`.history-nav[aria-label="${arrow}"]`).count()
        if (left !== 0) failures.push(`[press-anywhere ${mode}] ${arrow}: 端でも矢印が残る`)
      }

      // 2 本の指。2 本目は連打無視の下限(0.1 秒)より後に着く(同時刻だと連打無視が防ぎ、接触の対策を検査できない)
      if (mode === 'touch') {
        const cdp = await context.newCDPSession(page)
        const touch = (type, touchPoints) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
        const twoFingers = async (firstPoint, secondPoint) => {
          const first = { ...firstPoint, id: 1 }
          await touch('touchStart', [first])
          await page.waitForTimeout(250)
          await touch('touchStart', [first, { ...secondPoint, id: 2 }])
          await page.waitForTimeout(150)
          await touch('touchEnd', [])
        }
        const cases = [
          ['背景と背景', 'background', 'background', {}, 'はい。'],
          [
            '背景と背景(離して決定)',
            'background',
            'background',
            { activateOn: 'release' },
            'はい。',
          ],
          ['背景を先にパネル', 'background', 'tile', {}, 'はい。'],
          ['パネルを先に背景', 'tile', 'background', {}, 'いいえ。'],
        ]
        for (const [name, firstKind, secondKind, extra, message] of cases) {
          await load({ debounceMs: 100, ...extra })
          await page.evaluate(() => {
            window.__vibrations = 0
            navigator.vibrate = () => {
              window.__vibrations += 1
              return true
            }
          })
          const points = {
            background: await at('.screen-guide h2', 0.2),
            tile: await at('.grid-board .tile[aria-label="いいえ"]'),
          }
          const other =
            firstKind === secondKind ? await at('.screen-guide-hint', 0.7) : points[secondKind]
          await waitYellow('はい')
          await twoFingers(points[firstKind], other)
          await expectState(`2 本の指(${name})は操作 1 つ`, {
            message,
            emergency: false,
            path: 'ホーム',
          })
          // 受理と伝達の振動の 2 回だけ
          const count = await page.evaluate(() => window.__vibrations)
          if (count !== 2) {
            failures.push(`[press-anywhere touch] 2 本の指(${name}): 振動 ${count} 回(期待 2)`)
          }
        }
        // 全部離れた後の 1 本は効く
        await page.waitForTimeout(600)
        await waitYellow('はい')
        await pressAt(await at('.screen-guide h2', 0.2))
        await expectState('2 本の指の後の 1 本は効く', { message: 'はい。' })
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[press-anywhere] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkIdleRing(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []

  try {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [844, 390],
      [1280, 720],
    ]) {
      const page = await browser.newPage({ viewport: { width, height } })
      await page.clock.install({ time: 0 })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.clock.pauseAt(1000)
      const fail = (message) => failures.push(`[idle-ring] ${width}x${height} ${message}`)
      const ringState = (root) =>
        page.evaluate((selector) => {
          const slot = document.querySelector(selector)
          if (!slot) return null
          const svg = slot.querySelector('svg')
          const ring = svg.getBoundingClientRect()
          const others = document.querySelectorAll(
            selector.startsWith('.caregiver')
              ? '.caregiver-header, .caregiver-tabs, .caregiver-tabpanel'
              : '.grid-board .tile, .letter-strip, .screen-guide, .message-panel, .emergency-status, .screen-notes li',
          )
          const overlaps = Array.from(others)
            .flatMap((el) => Array.from(el.getClientRects(), (rect) => ({ el, rect })))
            .filter(
              ({ rect }) =>
                rect.left < ring.right - 0.5 &&
                rect.right > ring.left + 0.5 &&
                rect.top < ring.bottom - 0.5 &&
                rect.bottom > ring.top + 0.5,
            )
            .map(({ el }) => el.className || el.tagName)
          return {
            overlaps,
            width: ring.width,
            fromRight: innerWidth - ring.right,
            fromBottom: innerHeight - ring.bottom,
            progress: Number(svg.dataset.progress),
          }
        }, root)
      const checkPlace = (state, name) => {
        if (!state) return fail(`${name}: 円が無い`)
        if (state.overlaps.length > 0) fail(`${name}: 重なり ${state.overlaps.join(',')}`)
        const inside =
          state.width >= 16 &&
          state.fromRight >= 0 &&
          state.fromRight <= 40 &&
          state.fromBottom >= 0 &&
          state.fromBottom <= 40
        if (!inside) fail(`${name}: 右下でない ${JSON.stringify(state)}`)
      }
      const SELF = '.app-shell > .idle-ring-slot'
      const MENU = '.caregiver-panel > .idle-ring-slot'
      const tapTile = async (label) => {
        await page.clock.runFor(700)
        await page.locator(`.grid-board .tile[aria-label="${label}"]`).click({ force: true })
      }

      if (await ringState(SELF)) fail('ホームに円がある')
      // 右下が空きマスの文字盤: 専用の行を作らず(盤面は画面の下端まで)、円は空きマスの中に収まる
      await tapTile('その他')
      await tapTile('文字盤')
      await page.clock.runFor(200)
      checkPlace(await ringState(SELF), '文字盤')
      const inCell = await page.evaluate(() => {
        const ring = document
          .querySelector('.app-shell > .idle-ring-slot svg')
          .getBoundingClientRect()
        const cell = Array.from(document.querySelectorAll('.tile-empty')).at(-1)
        const board = document.querySelector('.grid-board').getBoundingClientRect()
        const box = cell?.getBoundingClientRect()
        return {
          boardToBottom: innerHeight - board.bottom,
          boardNarrowedBy: innerWidth - board.width,
          inside:
            !!box &&
            ring.left >= box.left &&
            ring.right <= box.right &&
            ring.top >= box.top &&
            ring.bottom <= box.bottom,
        }
      })
      if (
        !inCell.inside ||
        Math.abs(inCell.boardToBottom) > 1 ||
        Math.abs(inCell.boardNarrowedBy) > 1
      ) {
        fail(`文字盤: 空きマスの外か、行がある ${JSON.stringify(inCell)}`)
      }
      await tapTile('戻る')
      // 緊急の下位画面: 案内の帯と同じ行
      await tapTile('緊急')
      await page.clock.runFor(200)
      checkPlace(await ringState(SELF), '緊急')
      // 8 項目の下位画面: 先頭待機 2 秒 + 残り 23 項目 × 1.5 秒で戻る
      await tapTile('戻る')
      await tapTile('不快')
      await page.clock.runFor(2000 + 22 * 1500)
      const almost = await ringState(SELF)
      checkPlace(almost, '不快')
      if (!almost || almost.progress < 0.9 || almost.progress >= 1) {
        fail(`戻る直前の円 ${almost?.progress}`)
      }
      await page.clock.runFor(1600)
      if (await ringState(SELF)) fail('3 周の時刻を過ぎてもホームへ戻らない')
      // 介助者メニュー: 60 秒で閉じる
      await page.locator('.caregiver-button').click()
      await page.clock.runFor(59000)
      const menu = await ringState(MENU)
      checkPlace(menu, '介助者メニュー')
      if (!menu || Math.abs(menu.progress - 59 / 60) > 0.01) fail(`59秒の円 ${menu?.progress}`)
      await page.clock.runFor(1100)
      if (await ringState(MENU)) fail('60 秒で閉じない')
      await page.close()
    }
  } catch (error) {
    failures.push(`[idle-ring] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

// Issue #32: 周期的に「コンコン」という音がするという報告の回帰検査。
// 現行版に周期音は無い(緊急警告音は #43 で廃止)。残る周期的な出力は緊急中の振動(3秒ごと)だけで、
// 硬い面に置いた端末ではその振動が音として聞こえうる。ここでは音(oscillator・AudioBufferSourceNode・
// <audio> 要素の再生)・読み上げ(speechSynthesis)・振動(navigator.vibrate)をすべて記録し、
// 通常時・緊急中・解除後の3状態で想定外の周期出力が生まれていないことを実ブラウザで確かめる。
// 記録した種類のうち vibrate 以外はすべて「音・読み上げ」として扱い、緊急中はゼロ、通常時と
// 解除後は全種類ゼロを要求するので、oscillator 以外の経路で音が出てもこの検査で拾える。
async function checkNoPeriodicAudio(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (message) => failures.push(`[no-periodic-audio] ${message}`)
  const instrument = () => {
    window.__audioProbe = []
    const push = (kind, detail) =>
      window.__audioProbe.push({ at: performance.now(), kind, detail })
    try {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: (pattern) => {
          push('vibrate', JSON.stringify(pattern))
          return true
        },
      })
    } catch {
      // 振動を差し替えられない環境では、音と読み上げだけでも検査する
    }
    const AC = window.AudioContext || window.webkitAudioContext
    if (AC) {
      const originalCreate = AC.prototype.createOscillator
      AC.prototype.createOscillator = function (...args) {
        const oscillator = originalCreate.apply(this, args)
        const originalStart = oscillator.start.bind(oscillator)
        oscillator.start = (...startArgs) => {
          push('oscillator', '')
          return originalStart(...startArgs)
        }
        return oscillator
      }
    }
    // oscillator 以外の音の経路も記録する: <audio> 要素(new Audio() を含む)の再生と、
    // AudioBufferSourceNode の再生開始。どちらも「音」として、無音であるべき局面ではゼロを要求する
    if (window.HTMLAudioElement) {
      const originalPlay = window.HTMLAudioElement.prototype.play
      window.HTMLAudioElement.prototype.play = function (...args) {
        push('audio-element', '')
        return originalPlay.apply(this, args)
      }
    }
    if (window.AudioBufferSourceNode) {
      const originalBufferStart = window.AudioBufferSourceNode.prototype.start
      window.AudioBufferSourceNode.prototype.start = function (...args) {
        push('buffer-source', '')
        return originalBufferStart.apply(this, args)
      }
    }
    if (window.speechSynthesis) {
      const originalSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis)
      window.speechSynthesis.speak = (utterance) => {
        push('speech', utterance?.text ?? '')
        return originalSpeak(utterance)
      }
    }
  }
  const probe = (page) => page.evaluate(() => window.__audioProbe)
  try {
    // 通常時: 無操作で 12 秒置いても、音・読み上げ・振動のどれも出ない
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
      const page = await context.newPage()
      await page.addInitScript(instrument)
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(12000)
      const entries = await probe(page)
      if (entries.length > 0) fail(`通常時の無操作で出力があった: ${JSON.stringify(entries)}`)
      await context.close()
    }
    // 緊急中(保存状態からの復元): 音・読み上げは一切出ず、振動だけが 3 秒周期で出る。
    // 解除(帯のボタンを 2 回押し)後は振動も止まる
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
      const page = await context.newPage()
      await page.addInitScript(instrument)
      await page.addInitScript(() => {
        // 効果音モードを 'always' にしておく。既定の 'fallback' では、上の計測で差し替えた
        // navigator.vibrate が「振動できる」と判定され、緊急イベントが SILENT_TONE_EVENTS から
        // 外れる変異があっても効果音の経路に入らず、検査が変異に鈍感になるため
        localStorage.setItem('libra', JSON.stringify({ hapticSoundMode: 'always' }))
        localStorage.setItem(
          'libra:emergency',
          JSON.stringify({ active: true, details: [], sub: null }),
        )
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      // 緊急フェーズの測定前に実クリックを 1 回入れる。AudioContext はユーザー操作が無いと
      // 作られない/resume されないため、操作ゼロのままだと playTonePattern が早期 return し、
      // やはり変異に鈍感になる。解除ボタンの 1 回押しは「もう一度押すと解除」の構えに入るだけで
      // 音・振動・読み上げを出さず(構えは 5 秒で自動的に解ける)、AudioContext だけが resume される
      await page.click('.emergency-clear')
      // クリック自体に由来する記録は測定対象外として捨て、ここからを緊急フェーズとする
      await page.evaluate(() => {
        window.__audioProbe = []
      })
      await page.waitForTimeout(10500)
      const during = await probe(page)
      const sounds = during.filter((entry) => entry.kind !== 'vibrate')
      if (sounds.length > 0) fail(`緊急中に音・読み上げが出た: ${JSON.stringify(sounds)}`)
      const vibrations = during.filter((entry) => entry.kind === 'vibrate')
      if (vibrations.length < 2 || vibrations.length > 4) {
        fail(`緊急中の周期振動が想定外の回数: ${vibrations.length}`)
      }
      for (let i = 1; i < vibrations.length; i += 1) {
        const gap = vibrations[i].at - vibrations[i - 1].at
        if (gap < 2500 || gap > 3500) fail(`緊急中の振動間隔が 3 秒でない: ${gap}ms`)
      }
      await page.click('.emergency-clear')
      await page.waitForTimeout(600)
      await page.click('.emergency-clear')
      await page.waitForTimeout(500)
      if (await page.locator('.emergency-status-message').count()) {
        fail('介助者の解除で緊急表示が消えない')
      }
      await page.evaluate(() => {
        window.__audioProbe = []
      })
      await page.waitForTimeout(7000)
      const after = await probe(page)
      if (after.length > 0) fail(`解除後も周期出力が続いた: ${JSON.stringify(after)}`)
      await context.close()
    }
  } catch (error) {
    failures.push(`[no-periodic-audio] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

await runChecks(
  [
    {
      name: 'back-navigation-and-emergency-retention',
      fast: true,
      run: checkBackNavigationAndEmergencyRetention,
    },
    { name: 'breadcrumb-not-truncated', fast: true, run: checkBreadcrumbNotTruncated },
    { name: 'press-anywhere', run: checkPressAnywhere },
    { name: 'idle-ring', run: checkIdleRing },
    { name: 'no-periodic-audio', run: checkNoPeriodicAudio },
  ],
  { basePort: 4720 },
)
