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
// - sentence-exit: 文字盤の「確定」でできた文の画面へ進み、定型文に登録して(#239 段 3)、読み込み直しても
//   その他 › 私の言葉 から 1 回で伝えられる。狭い画面でも、文・結果の一行・パネルが画面内に収まる
// - pattern-compose: パターン作文(#239 段 4)。その他 › 私の言葉 › 文を作る から 何を・どうしたい・どれだけ を選び、
//   その段だけの文字盤でも書いて、できた文から伝える・定型文に登録できる。狭い画面でも、文とパネルが画面内に収まる
// - bbs-read: 掲示板を読む(#239 段 7)。その他 › 私の言葉 › 掲示板 で新しい投稿が出て、押すと読み上げる。板がまだ無い・
//   つながらないときは落ち着いた文を出し、緊急はいつもどおり効く。狭い画面でも投稿のパネルが画面内に収まり、文字がパネルから
//   はみ出さない。掲示板の API は page.route で差し替え、本物のサーバーには一度もつながない
// - bbs-write: 掲示板に書く(#239 段 8)。できた文の「BBS に書く」と、投稿を読む画面の「定型文から書く」から、
//   書く前に確かめる画面で文と注意(病院名・病室・本名を書かない)を出し、注意は 1 回だけ読む。「書き込む」で
//   action=post を 1 回だけ送り(名前は付けない)、続けて書きすぎた(429)ときは文を残して待つ秒数を出す。
//   狭い画面でも文・注意・パネルが画面内に収まる。掲示板の API は page.route で差し替え、本物のサーバーには一度もつながない

import { launchBrowser, panelsWith, runChecks, startServer } from './lib.mjs'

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
      // ホームの「その他」と、その下の画面(#203 段階 6)。文字盤も その他 の下へ移り、モールスは #239 段 3 で文字盤の中へ移った
      ['homeOther', ['その他']],
      ['feelingsMain', ['その他', '気持ち']],
      ['feelingsMore', ['その他', '気持ち', 'その他']],
      ['greetingsMain', ['その他', 'あいさつ']],
      ['greetingsMore', ['その他', 'あいさつ', 'その他']],
      ['surroundingsMain', ['その他', 'まわり']],
      ['surroundingsMore', ['その他', 'まわり', 'その他']],
      ['questionsMain', ['その他', '聞きたい']],
      ['questionsMore', ['その他', '聞きたい', 'その他']],
      ['myPhrases', ['その他', '私の言葉']],
      // パターン作文の段(#239 段 4)。戻るは 1 つ前の段(最初の段は 私の言葉)
      ['@patternWhat', ['その他', '私の言葉', '文を作る']],
      ['@patternAction', ['その他', '私の言葉', '文を作る', '水']],
      ['@patternAmount', ['その他', '私の言葉', '文を作る', '水', 'ください']],
      ['letters', ['その他', '文字盤']],
      ['lettersRow', ['その他', '文字盤', 'あ行']],
      ['morse', ['その他', '文字盤', 'モールス']],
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
      // 長い自作ラベルは、細かい部位の画面(脚・足)に入れる(#203 段階 5。痛い場所の画面に
      // 直接出る部位は胸だけのため)。言葉はパネル定義 `libra:panels` に入れる(Issue #239 段 2)
      const panels = await panelsWith({
        painLeg: [
          { id: 'long', label: LONG_PAIN_LABEL, text: '脇腹が痛いです。', ask: 'painIntensity' },
        ],
      })
      await page.addInitScript((value) => {
        localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000 }))
        localStorage.setItem('libra:panels', value)
      }, panels)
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
        if (JSON.stringify(crumbs) !== JSON.stringify(['ホーム', '不快', '痛い場所', '脚・足'])) {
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
          // 自分で選んだ操作では振動しない(#219)。二重実行の検出は上の expectState と
          // through-operation-flow の読み上げ回数が担い、ここでは「選択で振動が起きない」
          // こと自体を新モデルの不変条件として確かめる
          const count = await page.evaluate(() => window.__vibrations)
          if (count !== 0) {
            failures.push(
              `[press-anywhere touch] 2 本の指(${name}): 振動 ${count} 回(期待 0。#219 で選択時の振動は廃止)`,
            )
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
// #219 以降、通常時に周期的に出る出力は「黄色い枠が移るたびの合図」だけが意図したもので、
// それ以外に周期音は無い(緊急警告音は #43 で廃止)。残る周期的な出力は、枠の合図(知らせ方で
// 選んだ音または振動)と、緊急中の振動(3秒ごと)だけで、硬い面に置いた端末ではその振動が
// 音として聞こえうる。ここでは音(oscillator・AudioBufferSourceNode・<audio> 要素の再生)・
// 読み上げ(speechSynthesis)・振動(navigator.vibrate)をすべて記録し、次の3局面を確かめる:
//   - 知らせ方「知らせない」での通常時: 音・読み上げ・振動のどれも出ない
//   - 知らせ方「音の代わりに振動」での通常時: 出るのは枠の合図の振動([40])だけで、
//     音・読み上げは出ない(意図しない周期音があればここで拾える)
//   - 緊急中・解除後: 音・読み上げは一切出ず、振動だけが 3 秒周期で出て、解除で止まる
// 記録した種類のうち vibrate 以外はすべて「音・読み上げ」として扱うので、oscillator 以外の
// 経路で音が出てもこの検査で拾える。
async function checkNoPeriodicAudio(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (message) => failures.push(`[no-periodic-audio] ${message}`)
  const instrument = () => {
    window.__audioProbe = []
    const push = (kind, detail) => window.__audioProbe.push({ at: performance.now(), kind, detail })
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
    // 通常時(知らせ方「知らせない」): 無操作で 12 秒置いても、音・読み上げ・振動のどれも出ない。
    // 枠の合図を止めた状態では、周期的な出力の経路そのものが残っていないことを確かめる
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
      const page = await context.newPage()
      await page.addInitScript(instrument)
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'off' }))
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(12000)
      const entries = await probe(page)
      if (entries.length > 0)
        fail(`通常時(合図なし)の無操作で出力があった: ${JSON.stringify(entries)}`)
      await context.close()
    }
    // 通常時(知らせ方「音の代わりに振動」): 周期的に出るのは枠の合図の振動([40])だけ。
    // 音・読み上げが混ざれば、意図しない周期音として検出する
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
      const page = await context.newPage()
      await page.addInitScript(instrument)
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'vibration' }))
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(12000)
      const entries = await probe(page)
      const sounds = entries.filter((entry) => entry.kind !== 'vibrate')
      if (sounds.length > 0)
        fail(`通常時(振動の合図)に音・読み上げが出た: ${JSON.stringify(sounds)}`)
      const signals = entries.filter((entry) => entry.kind === 'vibrate')
      if (signals.length < 4) fail(`枠の合図の振動が少なすぎる: ${signals.length} 回`)
      for (const entry of signals) {
        if (entry.detail !== '[40]') fail(`枠の合図でない振動が出た: ${entry.detail}`)
      }
      for (let i = 1; i < signals.length; i += 1) {
        const gap = signals[i].at - signals[i - 1].at
        if (gap < 1000 || gap > 2500) fail(`枠の合図の間隔がスキャン周期(1.5 秒)でない: ${gap}ms`)
      }
      await context.close()
    }
    // 緊急中(保存状態からの復元): 音・読み上げは一切出ず、振動だけが 3 秒周期で出る。
    // 解除(帯のボタンを 2 回押し)後は振動も止まる
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } })
      const page = await context.newPage()
      await page.addInitScript(instrument)
      await page.addInitScript(() => {
        // 知らせ方は既定の 'sound'(音で知らせる)にしておく。緊急中は枠の合図を止める決まり
        // (#219)なので、止め忘れる変異があると、再開した AudioContext 経由で枠の合図の音が
        // 記録され、この検査で拾える。緊急の振動そのものは知らせ方の選び方に左右されない
        localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'sound' }))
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
      // 解除後に残ってよいのは、ホーム画面のスキャンが再開して枠が移るたびの
      // scanMove 音(scanSignalMode='sound' の正規の挙動)だけ。緊急の周期振動が
      // 止まったことは「振動が 1 件も無い」ことで、音がスキャン間隔(約 1.5 秒)
      // 以上に密でないことで確かめる(旧モデルでは解除後は完全な無音だったが、
      // 新モデルでは枠移動音が正規に出るため、無音そのものは前提にできない)
      const vibrationsAfter = after.filter((entry) => entry.kind === 'vibrate')
      if (vibrationsAfter.length > 0) {
        fail(`解除後も緊急の周期振動が続いた: ${JSON.stringify(vibrationsAfter)}`)
      }
      const othersAfter = after.filter(
        (entry) => entry.kind !== 'vibrate' && entry.kind !== 'oscillator',
      )
      if (othersAfter.length > 0) {
        fail(`解除後に音・読み上げが出た: ${JSON.stringify(othersAfter)}`)
      }
      const tonesAfter = after.filter((entry) => entry.kind === 'oscillator')
      for (let i = 1; i < tonesAfter.length; i += 1) {
        const gap = tonesAfter[i].at - tonesAfter[i - 1].at
        if (gap < 900) fail(`解除後の音がスキャン間隔より密に出た: ${gap}ms`)
      }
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

// Issue #35: 「操作が成立しないように見える」の通し検証。起動→スキャン→はい/いいえ(キー入力・
// 背景の押下・タイルの直接クリック)→不快・要望の言葉→緊急→本人の解除→介助者メニューで
// 設定変更→閉じる→本人画面へ反映、までを 1 本の実フローで踏み、次の不変条件を明示的に assert する:
//   (1) 1 回の入力が 2 回実行されない(伝達の読み上げ回数で数える)。#219 で自分で選んだ操作への
//       振動は無くなったため、旧来の「受理+伝達の振動 2 回」という物差しは使えない。代わりに
//       伝達文の読み上げ(speechSynthesis.speak に渡った回数)を数える: 二重実行されれば同じ文が
//       2 回読まれる。あわせて、選択で振動が 0 回であることも新モデルの不変条件として確かめる。
//       実行経路は経路ごとに別物なので分けて確かめる:
//       - キー経路: Space の keydown でスキャン位置の項目を実行する
//       - 背景経路: 背景は pointerdown だけで実行する(click には実行ハンドラが無い。実行は pointerdown のみ)
//       - タイル直接経路: タイルは pointerdown で押したタイルを実行し、続く click は onTileClick の
//         clickBackedByPointer ガードが捨てる。連打無視(debounceMs: 100)より長く押し続けてから離すので、
//         ガードが壊れれば click 側の実行が連打無視をすり抜け、振動回数に二重実行として現れる
//   (2) 介助者メニューの操作が本人の入力経路へ漏れない。開いている間に確かめる: タブ切替・設定変更で
//       伝達・本人画面の項目・緊急が変わらず、本人の選択フィードバック(振動)も起きず、閉じる直前まで
//       メニューが開いたままであること(閉じると closeCaregiverMenu がホームへ戻す仕様なので、
//       閉じた後の画面では遷移の漏れを見分けられない)
//   (3) メニュー/カテゴリが正しく開閉する(不快・要望へ入り言葉を選べる、介助者タブが切り替わる)
//   (4) 設定変更(枠が移る間隔 0.5 秒→0.8 秒)が本人画面のスキャン周期へ反映される(複数マスの滞在時間の中央値で判定)
//   (5) 介助者メニューから戻った後もスキャンが正しく回り続ける
async function checkThroughOperationFlow(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[through-flow] ${step}: ${detail}`)

  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } })
    await page.addInitScript(() => {
      localStorage.setItem(
        'libra',
        // debounceMs: 100 はタイル直接クリックの二重実行を見えるようにするための設定(手順 3b 参照)。
        // voiceMode: 'full' は伝達の読み上げ回数を二重実行の物差しにするために要る(既定は 'off')
        JSON.stringify({
          intervalMs: 500,
          headHoldMultiplier: 1,
          morseEnabled: true,
          debounceMs: 100,
          voiceMode: 'full',
        }),
      )
    })
    await page.goto(`http://localhost:${port}/`)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(800)
    // 伝達の読み上げ回数で「実行された伝達の数」を数え、振動は「選択では出ない」ことを数える
    await page.evaluate(() => {
      window.__vibrations = 0
      navigator.vibrate = () => {
        window.__vibrations += 1
        return true
      }
      window.__speakCounts = {}
      if (window.speechSynthesis) {
        const originalSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis)
        window.speechSynthesis.speak = (utterance) => {
          const text = utterance?.text ?? ''
          window.__speakCounts[text] = (window.__speakCounts[text] ?? 0) + 1
          return originalSpeak(utterance)
        }
      }
    })
    const vibrations = () => page.evaluate(() => window.__vibrations)
    const speakCount = (text) => page.evaluate((t) => window.__speakCounts?.[t] ?? 0, text)
    const labels = () => page.locator('.grid-board .tile-label').allTextContents()
    const scanningLabel = () =>
      page.evaluate(() => document.querySelector('.tile.scanning .tile-label')?.textContent)
    const message = async () =>
      ((await page.locator('.message-panel h1').textContent()) ?? '').trim()
    const waitForCursor = (label) =>
      page.waitForFunction(
        (expected) =>
          document.querySelector('.tile.scanning .tile-label')?.textContent === expected,
        label,
        { timeout: 8000, polling: 20 },
      )
    const pressSpace = async () => {
      await page.keyboard.press('Space')
      await page.waitForTimeout(550)
    }
    const selectByKeyboard = async (label) => {
      await waitForCursor(label)
      await pressSpace()
    }
    const backToHome = async () => {
      for (let i = 0; i < 4 && (await labels())[0] !== '緊急'; i += 1) {
        await selectByKeyboard('戻る')
      }
      if ((await labels())[0] !== '緊急') fail('home', 'ホームへ戻れない')
    }

    // 1. 通常起動してスキャンが回っている
    const firstScan = await scanningLabel()
    if (!firstScan) fail('boot', '起動後にスキャン中のタイルが無い')
    await page.waitForFunction(
      (prev) => document.querySelector('.tile.scanning .tile-label')?.textContent !== prev,
      firstScan,
      { timeout: 3000, polling: 20 },
    )

    // 2. キー入力(Space)でスキャン選択: はい → いいえ。各 1 回の押下で、その伝達の読み上げは
    //    1 回だけ・振動は 0 回(不変条件 1)
    let before = await vibrations()
    let speaksBefore = await speakCount('はい。')
    await selectByKeyboard('はい')
    if ((await message()) !== 'はい。')
      fail('keyboard-hai', `伝達が「はい。」でない: ${await message()}`)
    if ((await speakCount('はい。')) - speaksBefore !== 1) {
      fail(
        'keyboard-hai',
        `Space 1 回で「はい。」の読み上げ ${(await speakCount('はい。')) - speaksBefore} 回(二重実行の疑い)`,
      )
    }
    if ((await vibrations()) - before !== 0) {
      fail(
        'keyboard-hai',
        `Space 1 回で振動 ${(await vibrations()) - before} 回(#219 では選択で振動しない)`,
      )
    }
    before = await vibrations()
    speaksBefore = await speakCount('いいえ。')
    await selectByKeyboard('いいえ')
    if ((await message()) !== 'いいえ。') {
      fail('keyboard-iie', `伝達が「いいえ。」でない: ${await message()}`)
    }
    if ((await speakCount('いいえ。')) - speaksBefore !== 1) {
      fail(
        'keyboard-iie',
        `Space 1 回で「いいえ。」の読み上げ ${(await speakCount('いいえ。')) - speaksBefore} 回(二重実行の疑い)`,
      )
    }
    if ((await vibrations()) - before !== 0) {
      fail(
        'keyboard-iie',
        `Space 1 回で振動 ${(await vibrations()) - before} 回(#219 では選択で振動しない)`,
      )
    }

    // 3. 背景経路: 背景の 1 クリックで はい を 1 回だけ選ぶ。背景の実行は pointerdown のみで、
    //    click には実行ハンドラが無い(不変条件 1 のうち背景の分。タイルの click の重複排除は 3b で確かめる)
    before = await vibrations()
    speaksBefore = await speakCount('はい。')
    await waitForCursor('はい')
    const guide = await page.locator('.screen-guide h2').boundingBox()
    await page.mouse.click(guide.x + guide.width * 0.2, guide.y + guide.height / 2)
    await page.waitForTimeout(400)
    if ((await message()) !== 'はい。') {
      fail('pointer-hai', `背景クリックで「はい。」にならない: ${await message()}`)
    }
    if ((await speakCount('はい。')) - speaksBefore !== 1) {
      fail(
        'pointer-hai',
        `背景 1 クリックで「はい。」の読み上げ ${(await speakCount('はい。')) - speaksBefore} 回(二重実行の疑い)`,
      )
    }
    if ((await vibrations()) - before !== 0) {
      fail(
        'pointer-hai',
        `背景 1 クリックで振動 ${(await vibrations()) - before} 回(#219 では選択で振動しない)`,
      )
    }

    // 3b. タイル直接経路: タイルを直接押すと pointerdown でそのタイルを実行し、続く click は
    //     onTileClick の clickBackedByPointer ガードが捨てる。連打無視(100ms)より長く押し続けて
    //     から離すことで、ガードが壊れた場合は click 側の実行が連打無視をすり抜けて二重実行に
    //     なり、読み上げ回数(正しくは 1 回)に出るようにする
    before = await vibrations()
    speaksBefore = await speakCount('いいえ。')
    const tileBox = await page.locator('.grid-board .tile[aria-label="いいえ"]').boundingBox()
    await page.mouse.move(tileBox.x + tileBox.width / 2, tileBox.y + tileBox.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(300)
    await page.mouse.up()
    await page.waitForTimeout(400)
    if ((await message()) !== 'いいえ。') {
      fail('tile-click', `タイル直接クリックで「いいえ。」にならない: ${await message()}`)
    }
    if ((await speakCount('いいえ。')) - speaksBefore !== 1) {
      fail(
        'tile-click',
        `タイル 1 クリックで「いいえ。」の読み上げ ${(await speakCount('いいえ。')) - speaksBefore} 回(pointerdown と click の二重実行の疑い)`,
      )
    }
    if ((await vibrations()) - before !== 0) {
      fail(
        'tile-click',
        `タイル 1 クリックで振動 ${(await vibrations()) - before} 回(#219 では選択で振動しない)`,
      )
    }

    // 4. 不快フロー: 入って言葉(痰を取ってほしい)を選び、伝達される(不変条件 3)。
    //    赤い定型文(苦しい等)は #203 の仕様で緊急へ合流し伝達欄を変えないので、ここでは通常の言葉を使う
    await selectByKeyboard('不快')
    if ((await labels())[0] !== '戻る') fail('discomfort', '不快の画面が開かない')
    await selectByKeyboard('痰を取ってほしい')
    if ((await message()) !== '痰を取ってほしいです。') {
      fail('discomfort', `伝達が「痰を取ってほしいです。」でない: ${await message()}`)
    }
    await backToHome()

    // 5. 要望フロー: 入って言葉(トイレ)を選び、伝達される(不変条件 3)
    await selectByKeyboard('要望')
    if ((await labels())[0] !== '戻る') fail('requests', '要望の画面が開かない')
    await selectByKeyboard('トイレ')
    if ((await message()) !== 'トイレに行きたいです。') {
      fail('requests', `伝達が「トイレに行きたいです。」でない: ${await message()}`)
    }
    await backToHome()

    // 6. 緊急 → 本人による解除(緊急を解除 → 解除する)
    await selectByKeyboard('緊急')
    await page.waitForFunction(
      () => document.querySelector('.emergency-status-message')?.textContent?.includes('緊急です'),
      null,
      { timeout: 5000 },
    )
    await selectByKeyboard('緊急を解除')
    await selectByKeyboard('解除する')
    await page.waitForTimeout(300)
    if (await page.locator('.emergency-status').count()) {
      fail('emergency-release', '解除したのに緊急の帯が残る')
    }
    if (!(await message()).includes('解除しました')) {
      fail('emergency-release', `解除の伝達が出ない: ${await message()}`)
    }
    const savedEmergency = await page.evaluate(() => localStorage.getItem('libra:emergency'))
    if (savedEmergency) fail('emergency-release', '解除したのに緊急の保存状態が残る')
    await backToHome()

    // 7. 介助者メニュー: 開く→タブ切替→枠が移る間隔を 0.5 秒から 0.8 秒へ→閉じる。
    //    漏れ(不変条件 2)は閉じる前に確かめる: 閉じると closeCaregiverMenu がホームへ戻す仕様で、
    //    閉じた後の画面では「操作中に遷移していた」漏れを見分けられないため
    const messageBeforeMenu = await message()
    const labelsBeforeMenu = await labels()
    const vibrationsBeforeMenu = await vibrations()
    await page.locator('.caregiver-button').click()
    await page.waitForSelector('.caregiver-overlay')
    await page.locator('#caregiver-tab-scan').click()
    const stepUp = page.locator('[aria-label="枠が移る間隔を増やす"]')
    await stepUp.click()
    await stepUp.click()
    await stepUp.click()
    const intervalText = await page.evaluate(
      () =>
        [...document.querySelectorAll('.caregiver-range label')]
          .map((el) => el.textContent)
          .find((text) => text?.includes('枠が移る間隔')) ?? '',
    )
    if (!intervalText.includes('0.8 秒')) {
      fail('caregiver-setting', `間隔の表示が 0.8 秒にならない: ${intervalText}`)
    }
    const savedInterval = await page.evaluate(
      () => JSON.parse(localStorage.getItem('libra') ?? '{}').intervalMs,
    )
    if (savedInterval !== 800)
      fail('caregiver-setting', `保存された間隔が 800 でない: ${savedInterval}`)
    // タブが切り替わること(表示タブに文字サイズが出る)
    await page.locator('#caregiver-tab-display').click()
    await page.waitForTimeout(300)
    const displayPanel = await page.locator('.caregiver-tabpanel').textContent()
    if (!displayPanel?.includes('文字サイズ')) fail('caregiver-tabs', '表示タブへ切り替わらない')
    // 漏れの確認(閉じる直前): メニューが開いたままで、本人の伝達・画面の項目・緊急は変わらず、
    // 本人の選択フィードバック(振動)も 1 回も起きていないこと
    if (!(await page.locator('.caregiver-overlay').count())) {
      fail('caregiver-leak', '閉じる前にメニューが閉じている(操作中の漏れを確かめられない)')
    }
    if ((await message()) !== messageBeforeMenu) {
      fail('caregiver-leak', `介助者操作で本人の伝達が変わった: ${await message()}`)
    }
    if (JSON.stringify(await labels()) !== JSON.stringify(labelsBeforeMenu)) {
      fail(
        'caregiver-leak',
        `介助者操作で本人画面の項目が変わった: ${JSON.stringify(await labels())}(遷移の漏れ)`,
      )
    }
    if ((await vibrations()) - vibrationsBeforeMenu !== 0) {
      fail(
        'caregiver-leak',
        `介助者操作で本人の選択フィードバック(振動)が ${(await vibrations()) - vibrationsBeforeMenu} 回起きた`,
      )
    }
    if (await page.locator('.emergency-status').count()) {
      fail('caregiver-leak', '介助者操作で緊急が立った')
    }
    await page.locator('.caregiver-close').click()
    await page.waitForTimeout(300)
    if (await page.locator('.caregiver-overlay').count())
      fail('caregiver-close', 'メニューが閉じない')
    if ((await message()) !== messageBeforeMenu) {
      fail('caregiver-close', `閉じる押下が本人へ漏れた: ${await message()}`)
    }
    if ((await vibrations()) - vibrationsBeforeMenu !== 0) {
      fail('caregiver-close', '閉じる押下で本人の選択フィードバック(振動)が起きた')
    }
    if ((await labels())[0] !== '緊急') fail('caregiver-close', '閉じた後にホームでない')

    // 8. 設定の反映とスキャンの継続(不変条件 4・5): 周期が約 0.8 秒になり、3 つ以上のタイルを巡る。
    //    周期は「カーソルが移った瞬間→次に移る瞬間」で測る(滞在の途中から測ると短く出る)。
    //    1 回だけの計測は遅いフレーム 1 つでぶれるので、4 マス分の滞在を測って中央値で判定する
    const waitScanChange = async (prev) => {
      await page.waitForFunction(
        (p) => document.querySelector('.tile.scanning .tile-label')?.textContent !== p,
        prev,
        { timeout: 3000, polling: 20 },
      )
      return scanningLabel()
    }
    const dwellSamples = []
    const seen = new Set()
    let cursor = await waitScanChange(await scanningLabel())
    seen.add(cursor)
    for (let i = 0; i < 4; i += 1) {
      const changeAt = Date.now()
      cursor = await waitScanChange(cursor)
      dwellSamples.push(Date.now() - changeAt)
      seen.add(cursor)
    }
    const sortedSamples = [...dwellSamples].sort((a, b) => a - b)
    const medianDwell = (sortedSamples[1] + sortedSamples[2]) / 2
    // 変更前は 0.5 秒。反映されていれば 1 マスの滞在は 0.8 秒前後(先頭マスの保持倍率は 1)
    if (medianDwell < 600 || medianDwell > 1500) {
      fail(
        'setting-effect',
        `スキャン周期(中央値)が 0.8 秒前後でない: ${medianDwell}ms(実測 ${dwellSamples.join(', ')}ms)`,
      )
    }
    if (seen.size < 3)
      fail('scan-continues', `戻った後にスキャンが巡らない: ${[...seen].join(',')}`)
  } catch (error) {
    failures.push(`[through-flow] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkSentenceExit(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[sentence-exit] ${step}: ${detail}`)
  try {
    for (const [width, height] of [
      [1024, 768],
      [320, 568],
    ]) {
      const size = `${width}x${height}`
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      // 枠は動かさない(押す前に枠が動いて、押したいパネルの見た目が変わり続けないように)
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000 }))
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      const labels = () => page.locator('.grid-board .tile-label').allTextContents()
      const message = async () =>
        ((await page.locator('.message-panel h1').textContent()) ?? '').trim()
      // 連打を数えない時間(既定 0.5 秒)を過ぎてから、パネルを直接押す
      const tapTile = async (label) => {
        await page.waitForTimeout(600)
        try {
          await page
            .locator('.grid-board .tile')
            .filter({ has: page.locator('.tile-label', { hasText: new RegExp(`^${label}$`) }) })
            .first()
            .click({ timeout: 5000 })
        } catch (error) {
          throw new Error(
            `${size}: 「${label}」を押せない(画面のパネル: ${(await labels()).join(',')}): ${error.message.split('\n')[0]}`,
          )
        }
      }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

      for (const label of ['その他', '文字盤', 'か行', 'か', 'さ行', 'さ', '確定'])
        await tapTile(label)
      const exit = await labels()
      if (!same(exit, ['戻る', '緊急', '伝える', '定型文に登録', 'BBS に書く', '読み上げる'])) {
        fail(size, `できた文の画面の並びが違う: ${exit.join(',')}`)
      }
      const typed = ((await page.locator('.letter-strip output').textContent()) ?? '').trim()
      if (typed !== 'かさ') fail(size, `できた文に打った文が出ない: ${typed}`)

      await tapTile('定型文に登録')
      const places = await labels()
      if (!same(places, ['戻る', '緊急', '私の言葉'])) {
        fail(size, `登録する場所の並びが違う: ${places.join(',')}`)
      }
      await tapTile('私の言葉')
      const note = page.locator('.sentence-note')
      const noteText = ((await note.textContent()) ?? '').trim()
      if (noteText !== '「かさ」を私の言葉に登録しました。') {
        fail(size, `登録の結果の一行が違う: ${noteText}`)
      }
      // 文・結果の一行・パネルが、画面の中に見えている(スクロールできない画面なので、はみ出すと読めない)
      const layout = await page.evaluate(() => {
        const inView = (el) => {
          if (!el) return false
          const r = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            r.width > 0 &&
            r.height > 0 &&
            r.top >= 0 &&
            r.left >= 0 &&
            r.bottom <= innerHeight + 0.5 &&
            r.right <= innerWidth + 0.5
          )
        }
        return {
          output: inView(document.querySelector('.letter-strip output')),
          note: inView(document.querySelector('.sentence-note')),
          tiles: [...document.querySelectorAll('.grid-board .tile')].map(inView),
          scroll: document.documentElement.scrollHeight - innerHeight,
        }
      })
      if (!layout.output || !layout.note || layout.tiles.some((v) => !v) || layout.scroll > 0) {
        fail(size, `できた文の画面が画面からはみ出す: ${JSON.stringify(layout)}`)
      }
      const saved = await page.evaluate(() => {
        const ja = JSON.parse(localStorage.getItem('libra:panels') ?? '{}').ja
        return ja?.screens?.find((screen) => screen.id === 'myPhrases')?.panels ?? null
      })
      // 私の言葉 の最後はパターン作文の入口(#239 段 4)と掲示板の入口(#239 段 7)。登録した定型文はその前に入る
      if (
        !same(saved, [
          { type: 'phrase', id: 'custom-1', label: 'かさ', text: 'かさ' },
          { type: 'pattern', label: '文を作る' },
          { type: 'bbs', label: '掲示板', boards: [{ id: 'github-9731ab06', name: '雑談' }] },
        ])
      ) {
        fail(size, `保存した定型文が違う: ${JSON.stringify(saved)}`)
      }
      await tapTile('伝える')
      if ((await message()) !== 'かさ') fail(size, `伝えるで伝わらない: ${await message()}`)

      // 読み込み直しても、その他 › 私の言葉 から 1 回で伝えられる
      await page.reload()
      await page.evaluate(() => document.fonts.ready)
      await tapTile('その他')
      await tapTile('私の言葉')
      const mine = await labels()
      if (!same(mine, ['戻る', '緊急', 'かさ', '文を作る', '掲示板'])) {
        fail(size, `読み込み直した後の私の言葉が違う: ${mine.join(',')}`)
      }
      await tapTile('かさ')
      if ((await message()) !== 'かさ') {
        fail(size, `登録した定型文で伝わらない: ${await message()}`)
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[sentence-exit] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkPatternCompose(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[pattern-compose] ${step}: ${detail}`)
  try {
    for (const [width, height] of [
      [1024, 768],
      [320, 568],
    ]) {
      const size = `${width}x${height}`
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      // 枠は動かさない(押す前に枠が動いて、押したいパネルの見た目が変わり続けないように)
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000, morseEnabled: true }))
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      const labels = () => page.locator('.grid-board .tile-label').allTextContents()
      const strip = async () =>
        ((await page.locator('.letter-strip output').textContent()) ?? '').trim()
      const crumbs = async () =>
        (await page.locator('.screen-breadcrumb li').allTextContents()).map((t) => t.trim())
      const message = async () =>
        ((await page.locator('.message-panel h1').textContent()) ?? '').trim()
      // 連打を数えない時間(既定 0.5 秒)を過ぎてから、パネルを直接押す
      const tapTile = async (label) => {
        await page.waitForTimeout(600)
        try {
          await page
            .locator('.grid-board .tile')
            .filter({ has: page.locator('.tile-label', { hasText: new RegExp(`^${label}$`) }) })
            .first()
            .click({ timeout: 5000 })
        } catch (error) {
          throw new Error(
            `${size}: 「${label}」を押せない(画面のパネル: ${(await labels()).join(',')}): ${error.message.split('\n')[0]}`,
          )
        }
      }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
      // 文とパネルが、画面の中に見えている(スクロールできない画面なので、はみ出すと読めない)
      const fits = () =>
        page.evaluate(() => {
          const inView = (el) => {
            if (!el) return false
            const r = el.getBoundingClientRect()
            const style = getComputedStyle(el)
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              r.width > 0 &&
              r.height > 0 &&
              r.top >= 0 &&
              r.left >= 0 &&
              r.bottom <= innerHeight + 0.5 &&
              r.right <= innerWidth + 0.5
            )
          }
          return {
            output: inView(document.querySelector('.letter-strip output')),
            tiles: [...document.querySelectorAll('.grid-board .tile')].map(inView),
            scroll: document.documentElement.scrollHeight - innerHeight,
          }
        })
      const checkFits = async (step) => {
        const layout = await fits()
        if (!layout.output || layout.tiles.some((v) => !v) || layout.scroll > 0) {
          fail(size, `${step}が画面からはみ出す: ${JSON.stringify(layout)}`)
        }
      }

      for (const label of ['その他', '私の言葉', '文を作る']) await tapTile(label)
      const step = await labels()
      if (!same(step, ['戻る', '緊急', '水', '枕', 'ベッド', 'テレビ', '飛ばす', '文字盤で書く'])) {
        fail(size, `何を の段の並びが違う: ${step.join(',')}`)
      }
      await checkFits('何を の段')
      // 何を は その段だけの文字盤で書く(モールスを使う設定でも、モールスの入口は出さない)
      await tapTile('文字盤で書く')
      if ((await labels()).includes('モールス')) fail(size, 'その段だけの文字盤にモールスが出る')
      for (const label of ['ま行', 'み', 'さ行', 'す', '確定']) await tapTile(label)
      if ((await crumbs()).at(-1) !== 'どうしたい') {
        fail(size, `文字盤で書いた後に どうしたい へ進まない: ${(await crumbs()).join(' › ')}`)
      }
      await tapTile('ください')
      await tapTile('少し')
      const exit = await labels()
      if (
        !same(exit, [
          '戻る',
          '緊急',
          '伝える',
          '定型文に登録',
          'BBS に書く',
          '読み上げる',
          'いつを足す',
          'どこを足す',
        ])
      ) {
        fail(size, `パターン作文から来た できた文 の並びが違う: ${exit.join(',')}`)
      }
      if ((await strip()) !== 'みすを少しください。') fail(size, `できた文が違う: ${await strip()}`)
      await checkFits('できた文')
      await tapTile('いつを足す')
      await tapTile('あとで')
      if ((await strip()) !== 'あとでみすを少しください。') {
        fail(size, `いつを足した文が違う: ${await strip()}`)
      }
      await tapTile('定型文に登録')
      await tapTile('私の言葉')
      const saved = await page.evaluate(() => {
        const ja = JSON.parse(localStorage.getItem('libra:panels') ?? '{}').ja
        return ja?.screens?.find((screen) => screen.id === 'myPhrases')?.panels ?? null
      })
      const sentence = 'あとでみすを少しください。'
      if (
        !same(saved, [
          { type: 'phrase', id: 'custom-1', label: sentence, text: sentence },
          { type: 'pattern', label: '文を作る' },
          { type: 'bbs', label: '掲示板', boards: [{ id: 'github-9731ab06', name: '雑談' }] },
        ])
      ) {
        fail(size, `保存した定型文が違う: ${JSON.stringify(saved)}`)
      }
      await tapTile('伝える')
      if ((await message()) !== sentence) fail(size, `伝えるで伝わらない: ${await message()}`)
      await context.close()
    }
  } catch (error) {
    failures.push(`[pattern-compose] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/**
 * Issue #239 段 5: 介助者メニューの「パネル」タブの編集画面の golden path。
 * 画面の一覧 → 要望 → トイレ で、表示名を変え、赤フラグを付けて保存すると、本人の画面に新しい名前が出て、
 * 押すと緊急になる。固定マス(戻る・緊急)は灰色の行で、押せない。保存しないで閉じた変更は、開き直しても残る。
 * 幅 320px でも、どの段も横にはみ出さない
 */
async function checkPanelEditor(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[panel-editor] ${step}: ${detail}`)
  try {
    for (const [width, height] of [
      [1024, 768],
      [320, 568],
    ]) {
      const size = `${width}x${height}`
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.addInitScript(() => {
        if (!localStorage.getItem('libra')) {
          localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000 }))
        }
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      const overflow = () =>
        page.evaluate(() => {
          const panel = document.querySelector('.caregiver-tabpanel')
          return panel ? panel.scrollWidth - panel.clientWidth : -1
        })
      const checkOverflow = async (step) => {
        const value = await overflow()
        if (value > 0) fail(size, `${step}が横に ${value}px はみ出す`)
      }
      const openPanel = async (label) =>
        page
          .locator('.mm-panel-button')
          .filter({ has: page.locator('.mm-row-label', { hasText: new RegExp(`^${label}$`) }) })
          .click()

      await page.locator('.caregiver-button').click()
      await page.locator('#caregiver-tab-panels').click()
      await checkOverflow('画面の一覧')
      await page.locator('.mm-screen-button[aria-label^="要望（"]').click()
      await checkOverflow('要望のパネルの一覧')
      // 固定マスは 戻る・緊急 の順で、押せる部品を持たない。見た目もパネルの行と違う(灰色の面・点線)
      const fixed = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.mm-fixed'), (row) => ({
          label: row.querySelector('.mm-row-label')?.textContent,
          buttons: row.querySelectorAll('button').length,
          border: getComputedStyle(row.querySelector('.mm-row-static')).borderStyle,
        })),
      )
      if (
        JSON.stringify(fixed.map((f) => f.label)) !== JSON.stringify(['戻る', '緊急']) ||
        fixed.some((f) => f.buttons > 0 || f.border !== 'dashed')
      ) {
        fail(size, `固定マスの行が違う: ${JSON.stringify(fixed)}`)
      }
      await openPanel('トイレ')
      await checkOverflow('パネル 1 つの編集')
      await page.locator('.mm-label').fill('お手洗い')
      await page.locator('.mm-urgent-toggle').check()
      if (!(await page.locator('.mm-urgent-note').isVisible())) {
        fail(size, '赤フラグを付けても「押すと緊急になります。」が見えない')
      }
      // 保存しないで閉じ、開き直しても変更は残っている
      await page.locator('.caregiver-close').click()
      await page.locator('.caregiver-button').click()
      await page.locator('#caregiver-tab-panels').click()
      if (
        !(await page
          .locator('.mm-savebar', { hasText: '保存していない変更があります。' })
          .isVisible())
      ) {
        fail(size, '閉じて開き直すと、保存していない変更が消えた')
      }
      const saveButton = page.locator('.mm-save')
      const box = await saveButton.boundingBox()
      if (!box || box.height < 44) fail(size, `「保存」の高さが 44px 未満: ${box?.height}`)
      await saveButton.click()
      if (!(await page.locator('.mm-savebar', { hasText: '保存しました。' }).isVisible())) {
        fail(size, '保存しましたが出ない')
      }
      await page.locator('.caregiver-close').click()
      await page.waitForTimeout(600)
      await page
        .locator('.grid-board .tile')
        .filter({ has: page.locator('.tile-label', { hasText: /^要望$/ }) })
        .click()
      await page.waitForTimeout(600)
      const toilet = page
        .locator('.grid-board .tile')
        .filter({ has: page.locator('.tile-label', { hasText: /^お手洗い$/ }) })
      if ((await toilet.count()) !== 1) {
        fail(
          size,
          `本人の画面に「お手洗い」が出ない: ${(await page.locator('.grid-board .tile-label').allTextContents()).join(',')}`,
        )
      } else {
        if (!(await toilet.evaluate((el) => el.classList.contains('tile-urgent')))) {
          fail(size, '赤フラグを付けたパネルが、赤みのある面になっていない')
        }
        await toilet.click()
        if ((await page.locator('.emergency-status').count()) !== 1) {
          fail(size, '赤フラグを付けたパネルを押しても緊急にならない')
        }
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[panel-editor] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

/** 掲示板の API(Nostalgic BBS)。e2e では必ず page.route で差し替え、本物のサーバーにはつながない */
const BBS_API_PATTERN = /^https:\/\/api\.nostalgic\.llll-ll\.com\/bbs/

async function checkBbsRead(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[bbs-read] ${step}: ${detail}`)
  const longPost =
    '今日は天気がよかったので、窓から外を見ていました。>>1 さんの言うとおり、春が近いですね。また書きます。'.repeat(
      3,
    )
  const answers = {
    posts: {
      status: 200,
      body: {
        success: true,
        data: {
          id: 'github-9731ab06',
          totalMessages: 2,
          messages: [
            { id: 'm2', author: 'A', message: longPost, timestamp: '2026-12-23 10:00:00Z' },
            { id: 'm1', author: 'B', message: 'こんにちは', timestamp: '2026-12-23 09:00:00Z' },
          ],
        },
      },
    },
    missing: { status: 404, body: { error: 'BBS not found' } },
  }
  try {
    for (const [width, height] of [
      [1024, 768],
      [320, 568],
    ]) {
      const size = `${width}x${height}`
      const context = await browser.newContext({ viewport: { width, height } })
      let answer = 'posts'
      const requests = []
      await context.route(BBS_API_PATTERN, (route) => {
        requests.push(route.request().url())
        if (answer === 'offline') return route.abort('internetdisconnected')
        const { status, body } = answers[answer]
        return route.fulfill({
          status,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify(body),
        })
      })
      const page = await context.newPage()
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000 }))
        // 読み上げた文を記録する(実際には鳴らさない)
        window.__spoken = []
        if (window.speechSynthesis) {
          window.speechSynthesis.speak = (utterance) => window.__spoken.push(utterance.text)
        }
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      const labels = () => page.locator('.grid-board .tile-label').allTextContents()
      const crumbs = async () =>
        (await page.locator('.screen-breadcrumb li').allTextContents()).map((t) => t.trim())
      const tapTile = async (label) => {
        await page.waitForTimeout(600)
        await page
          .locator('.grid-board .tile')
          .filter({ has: page.locator('.tile-label', { hasText: label }) })
          .first()
          .click({ timeout: 5000 })
      }
      const waitLabel = (index, text) =>
        page.waitForFunction(
          ([i, t]) => document.querySelectorAll('.grid-board .tile-label')[i]?.textContent === t,
          [index, text],
          { timeout: 8000 },
        )

      for (const label of ['その他', '私の言葉', '掲示板']) await tapTile(label)
      const path = await crumbs()
      if (path.join(' › ') !== 'ホーム › その他 › 私の言葉 › 掲示板') {
        fail(size, `パンくずが違う: ${path.join(' › ')}`)
      }
      await waitLabel(3, 'こんにちは')
      const shown = await labels()
      if (
        shown.length !== 8 ||
        shown[0] !== '戻る' ||
        shown[1] !== '緊急' ||
        shown[7] !== '読み直す'
      ) {
        fail(size, `投稿を読む画面の並びが違う: ${shown.join(',')}`)
      }
      // 投稿のパネルが画面の中にあり、文字がパネルからはみ出さない(長い本文は 4 行で切る)
      const layout = await page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.grid-board .tile.tile-post')]
        return {
          count: tiles.length,
          inView: tiles.every((tile) => {
            const r = tile.getBoundingClientRect()
            return (
              r.top >= 0 &&
              r.left >= 0 &&
              r.bottom <= innerHeight + 0.5 &&
              r.right <= innerWidth + 0.5
            )
          }),
          clipped: tiles.every((tile) => {
            const label = tile.querySelector('.tile-label')
            const t = tile.getBoundingClientRect()
            const l = label.getBoundingClientRect()
            return (
              l.top >= t.top - 0.5 &&
              l.bottom <= t.bottom + 0.5 &&
              l.left >= t.left - 0.5 &&
              l.right <= t.right + 0.5
            )
          }),
          scroll: document.documentElement.scrollHeight - innerHeight,
        }
      })
      if (layout.count !== 2 || !layout.inView || !layout.clipped || layout.scroll > 0) {
        fail(size, `投稿のパネルが画面やパネルからはみ出す: ${JSON.stringify(layout)}`)
      }
      // 投稿を押すと、本文を読み上げる(伝達欄は変えない)
      await tapTile('こんにちは')
      const spoken = await page.evaluate(() => window.__spoken)
      if (!spoken.includes('こんにちは'))
        fail(size, `投稿を読み上げない: ${JSON.stringify(spoken)}`)
      // 板がまだ無いとき・つながらないとき
      answer = 'missing'
      await tapTile('読み直す')
      await waitLabel(2, 'まだ投稿がありません')
      answer = 'offline'
      await tapTile('読み直す')
      await waitLabel(2, 'いまは読めません')
      // 掲示板の画面でも、緊急はいつもどおり効く
      await tapTile('緊急')
      await page.waitForSelector('.emergency-status', { timeout: 5000 })
      // 読む要求(action=get)だけを送り、作る・書く・消すは送らない
      const readOnly = requests.every((url) => {
        const params = new URL(url).searchParams
        return params.get('action') === 'get' && params.get('id') === 'github-9731ab06'
      })
      if (requests.length !== 3 || !readOnly) {
        fail(size, `掲示板への要求が違う: ${JSON.stringify(requests)}`)
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[bbs-read] ${error.message.split('\n')[0]}`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
  return failures
}

async function checkBbsWrite(chromium, port) {
  const server = await startServer('plain', port)
  const browser = await launchBrowser(chromium)
  const failures = []
  const fail = (step, detail) => failures.push(`[bbs-write] ${step}: ${detail}`)
  const caution = '病院名・病室・本名は書かないでください。'
  try {
    for (const [width, height] of [
      [1024, 768],
      [320, 568],
    ]) {
      const size = `${width}x${height}`
      const context = await browser.newContext({ viewport: { width, height } })
      let postAnswer = {
        status: 429,
        body: { error: 'Please wait 7 seconds before posting again' },
      }
      const posts = []
      const gets = []
      await context.route(BBS_API_PATTERN, (route) => {
        const url = new URL(route.request().url())
        const reply = (status, body) =>
          route.fulfill({
            status,
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify(body),
          })
        if (url.searchParams.get('action') === 'post') {
          posts.push({ method: route.request().method(), url })
          return reply(postAnswer.status, postAnswer.body)
        }
        gets.push(url)
        return reply(200, { success: true, data: { id: 'github-9731ab06', messages: [] } })
      })
      const page = await context.newPage()
      await page.addInitScript(() => {
        localStorage.setItem('libra', JSON.stringify({ intervalMs: 600000, voiceMode: 'full' }))
        window.__spoken = []
        if (window.speechSynthesis) {
          window.speechSynthesis.speak = (utterance) => window.__spoken.push(utterance.text)
        }
      })
      await page.goto(`http://localhost:${port}/`)
      await page.evaluate(() => document.fonts.ready)
      const labels = () => page.locator('.grid-board .tile-label').allTextContents()
      const crumbs = async () =>
        (await page.locator('.screen-breadcrumb li').allTextContents()).map((t) => t.trim())
      const text = async (selector) =>
        ((await page.locator(selector).first().textContent()) ?? '').trim()
      const spoken = () => page.evaluate(() => window.__spoken)
      const tapTile = async (label) => {
        await page.waitForTimeout(600)
        try {
          await page
            .locator('.grid-board .tile')
            .filter({ has: page.locator('.tile-label', { hasText: new RegExp(`^${label}$`) }) })
            .first()
            .click({ timeout: 5000 })
        } catch (error) {
          throw new Error(
            `${size}: 「${label}」を押せない(画面のパネル: ${(await labels()).join(',')}): ${error.message.split('\n')[0]}`,
          )
        }
      }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

      // できた文から書く
      for (const label of ['その他', '文字盤', 'か行', 'か', 'さ行', 'さ', '確定', 'BBS に書く'])
        await tapTile(label)
      if ((await crumbs()).at(-1) !== '書く前に確かめる') {
        fail(size, `書く前に確かめる画面へ進まない: ${(await crumbs()).join(' › ')}`)
      }
      if (!same(await labels(), ['戻る', '緊急', '読み上げる', '書き込む'])) {
        fail(size, `書く前に確かめる画面の並びが違う: ${(await labels()).join(',')}`)
      }
      if ((await text('.letter-strip output')) !== 'かさ') {
        fail(size, `書く文が出ない: ${await text('.letter-strip output')}`)
      }
      if ((await text('.sentence-note')) !== caution) {
        fail(size, `注意が出ない: ${await text('.sentence-note')}`)
      }
      if (!(await spoken()).includes(caution)) fail(size, '注意を読み上げない')
      // 文・注意・パネルが画面の中に見えている
      const layout = await page.evaluate(() => {
        const inView = (el) => {
          if (!el) return false
          const r = el.getBoundingClientRect()
          return (
            r.width > 0 &&
            r.height > 0 &&
            r.top >= 0 &&
            r.left >= 0 &&
            r.bottom <= innerHeight + 0.5 &&
            r.right <= innerWidth + 0.5
          )
        }
        return {
          output: inView(document.querySelector('.letter-strip output')),
          note: inView(document.querySelector('.sentence-note')),
          tiles: [...document.querySelectorAll('.grid-board .tile')].every(inView),
          scroll: document.documentElement.scrollHeight - innerHeight,
        }
      })
      if (!layout.output || !layout.note || !layout.tiles || layout.scroll > 0) {
        fail(size, `書く前に確かめる画面がはみ出す: ${JSON.stringify(layout)}`)
      }
      // 続けて書きすぎた(429): 文を残して、待つ秒数を出す
      await tapTile('書き込む')
      await page.waitForFunction(
        () => document.querySelector('.sentence-note')?.textContent?.includes('7 秒'),
        null,
        { timeout: 8000 },
      )
      if ((await text('.letter-strip output')) !== 'かさ') fail(size, '書けなかったのに文が消えた')
      // 書ける: 投稿を読む画面へ移って読み直す
      postAnswer = { status: 200, body: { success: true, data: { messages: [] } } }
      await tapTile('書き込む')
      await page.waitForFunction(
        () =>
          document.querySelector('.screen-breadcrumb li:last-child')?.textContent?.trim() ===
          '掲示板',
        null,
        { timeout: 8000 },
      )
      if (!(await spoken()).includes('書き込みました。')) fail(size, '書けたことを読み上げない')

      // 定型文から書く(注意はもう読まない)
      await page.evaluate(() => {
        window.__spoken = []
      })
      for (const label of ['定型文から書く', 'その他', 'あいさつ', 'ありがとう'])
        await tapTile(label)
      if ((await text('.letter-strip output')) !== 'ありがとう。') {
        fail(size, `定型文が書く文にならない: ${await text('.letter-strip output')}`)
      }
      if ((await spoken()).includes(caution)) fail(size, '注意を 2 回目も読み上げた')
      await tapTile('書き込む')
      await page.waitForFunction(
        () =>
          document.querySelector('.screen-breadcrumb li:last-child')?.textContent?.trim() ===
          '掲示板',
        null,
        { timeout: 8000 },
      )
      // 書く前に確かめる画面でも、緊急はいつもどおり効く
      for (const label of ['定型文から書く', 'その他', 'あいさつ', 'ありがとう', '緊急'])
        await tapTile(label)
      await page.waitForSelector('.emergency-status', { timeout: 5000 })

      // 送ったのは「書き込む」を選んだ 3 回だけ。GET で、action=post・id・message だけ(名前は付けない)
      const sent = posts.map(({ method, url }) => ({
        method,
        keys: [...url.searchParams.keys()],
        id: url.searchParams.get('id'),
        message: url.searchParams.get('message'),
      }))
      const want = ['かさ', 'かさ', 'ありがとう。'].map((message) => ({
        method: 'GET',
        keys: ['action', 'id', 'message'],
        id: 'github-9731ab06',
        message,
      }))
      if (!same(sent, want)) fail(size, `書く要求が違う: ${JSON.stringify(sent)}`)
      if (!gets.every((url) => url.searchParams.get('action') === 'get')) {
        fail(size, `読む要求が違う: ${gets.map(String).join(' ')}`)
      }
      await context.close()
    }
  } catch (error) {
    failures.push(`[bbs-write] ${error.message.split('\n')[0]}`)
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
    { name: 'through-operation-flow', run: checkThroughOperationFlow },
    { name: 'breadcrumb-not-truncated', fast: true, run: checkBreadcrumbNotTruncated },
    { name: 'press-anywhere', run: checkPressAnywhere },
    { name: 'idle-ring', run: checkIdleRing },
    { name: 'no-periodic-audio', run: checkNoPeriodicAudio },
    { name: 'sentence-exit', fast: true, run: checkSentenceExit },
    { name: 'pattern-compose', fast: true, run: checkPatternCompose },
    { name: 'panel-editor', fast: true, run: checkPanelEditor },
    { name: 'bbs-read', fast: true, run: checkBbsRead },
    { name: 'bbs-write', fast: true, run: checkBbsWrite },
  ],
  { basePort: 4720 },
)
