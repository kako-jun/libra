// Issue #103: 伝達まわりの状態遷移(純関数)の単体テスト。
// 以前は App.test.tsx 等の描画テストでしか固定できなかった遷移規則を、任意の状態から直接固定する。
// 描画側の固定(App.test.tsx 等)は残してあり、ここは「状態と Effect の並び」だけを見る。
import { describe, expect, it } from 'vitest'
import {
  applyIdleLap,
  canRepeat,
  clearEmergency,
  completeTransmission,
  emergencyReleasedMessage,
  goToScreen,
  initialTransmissionState,
  liveIndex,
  olderEntries,
  pastEntry,
  raiseEmergency,
  runMenuAction,
  stepHistory,
  type TransmissionState,
} from '../transmission'
import { SENTENCE_REGISTER_SCREEN, SENTENCE_SCREEN, buildMenu, type MenuItem } from '../menus'
import { EMERGENCY_MESSAGE } from '../phrases'
import { setLocale } from '../i18n'

const fresh = (): TransmissionState => initialTransmissionState(null)

const item = (
  screen: Parameters<typeof buildMenu>[0],
  id: string,
  options?: Parameters<typeof buildMenu>[1],
): MenuItem => {
  const found = buildMenu(screen, options).find((entry) => entry.id === id)
  if (!found) throw new Error(`menu item not found: ${screen}/${id}`)
  return found
}

const effectTypes = (effects: readonly { type: string }[]) => effects.map((e) => e.type)

describe('initialTransmissionState', () => {
  it('通常起動はホーム・伝達なし・緊急なし', () => {
    const state = fresh()
    expect(state.screen).toBe('home')
    expect(state.message).toBeNull()
    expect(state.emergencyActive).toBe(false)
    expect(state.history).toEqual([])
    expect(canRepeat(state)).toBe(false)
  })

  it('復元した緊急は、詳細と直前の伝達と履歴を持って立つ', () => {
    const state = initialTransmissionState({
      active: true,
      details: ['痛い'],
      sub: 'はい。',
      subTone: 'urgent',
    })
    expect(state.emergencyActive).toBe(true)
    expect(state.emergencyDetails).toEqual(['痛い'])
    expect(state.message).toBe('はい。')
    expect(state.messageTone).toBe('urgent')
    expect(state.emergencySub).toEqual({ text: 'はい。', tone: 'urgent' })
    expect(state.history).toEqual([{ text: 'はい。', tone: 'urgent', emergency: false }])
  })
})

describe('goToScreen', () => {
  it('画面を移し、無入力ステップを 0 に戻し、スキャン再開と先頭読み上げを返す', () => {
    const before = { ...fresh(), idleSteps: 5 }
    const { state, effects } = goToScreen(before, 'reply')
    expect(state.screen).toBe('reply')
    expect(state.idleSteps).toBe(0)
    expect(effects).toEqual([
      { type: 'morseStop' },
      { type: 'restartScan' },
      { type: 'announceFirstItem', screen: 'reply' },
    ])
  })

  it('モールスへ移るときだけ morseStart になる', () => {
    const { effects } = goToScreen(fresh(), 'morse')
    expect(effects[0]).toEqual({ type: 'morseStart' })
  })
})

describe('screenChanged(画面遷移を含むかの明示フラグ)', () => {
  // 従来は App が Effect の並びに restartScan が含まれるかで画面遷移を推測していた。
  // フラグはその推測と全経路で一致しなければならない(一致が崩れると無入力の数え直しがずれる)
  it('goToScreen は常に true、clearEmergency は画面を移らないので false', () => {
    expect(goToScreen(fresh(), 'reply').screenChanged).toBe(true)
    expect(goToScreen(fresh(), 'home').screenChanged).toBe(true)
    const raised = raiseEmergency(fresh(), '痛い').state
    expect(clearEmergency(raised).screenChanged).toBe(false)
  })

  it('画面を移らない遷移は false: 文字盤の1字消しは Effect も画面遷移も無い', () => {
    const withText = { ...goToScreen(fresh(), 'letters').state, letterText: 'あい' }
    const deleted = runMenuAction(withText, {
      id: 'letter-backspace',
      label: '1字消す',
      action: { type: 'letterBackspace' },
    })
    expect(deleted.state.letterText).toBe('あ')
    expect(deleted.effects).toEqual([])
    expect(deleted.screenChanged).toBe(false)
  })

  it('goToScreen を経る遷移は、包み直しても true のまま伝わる', () => {
    // 伝達完了・緊急(詳細あり/なし)・もう一度・本人による解除は、どれも最後に goToScreen を経る
    expect(completeTransmission(fresh(), 'はい。').screenChanged).toBe(true)
    expect(raiseEmergency(fresh()).screenChanged).toBe(true)
    expect(raiseEmergency(fresh(), '痛い').screenChanged).toBe(true)
    expect(runMenuAction(fresh(), item('home', 'yes')).screenChanged).toBe(true)
    // 伝えるものが無い「もう一度」も、従来は restartScan を含んでいたので true(ホームへ戻る)
    expect(runMenuAction(fresh(), item('home', 'repeat')).screenChanged).toBe(true)
    const raised = raiseEmergency(fresh(), '痛い').state
    expect(
      runMenuAction(raised, {
        id: 'release',
        label: '解除する',
        action: { type: 'emergencyRelease' },
      }).screenChanged,
    ).toBe(true)
    // 文字入れは読み上げを前に足して包み直すが、goToScreen 経由なので true
    const onRow = runMenuAction(
      goToScreen(fresh(), 'letters').state,
      item('letters', 'letter-row-0'),
    ).state
    expect(
      runMenuAction(onRow, item('lettersRow', 'letter-あ', { letterRow: 0 })).screenChanged,
    ).toBe(true)
  })

  it('applyIdleLap はホームへ戻るときだけ true', () => {
    const onReply = goToScreen(fresh(), 'reply').state
    expect(applyIdleLap(onReply, 10, false).screenChanged).toBe(false)
    expect(applyIdleLap(onReply, 10, true).screenChanged).toBe(false)
    expect(applyIdleLap(fresh(), 10, false).screenChanged).toBe(false)
    const midway = { ...onReply, idleSteps: 10 * 3 - 1 }
    expect(applyIdleLap(midway, 10, false).screenChanged).toBe(true)
  })

  it('代表的な遷移では、フラグは従来の推測(restartScan の有無)と一致する', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const results = [
      goToScreen(fresh(), 'reply'),
      completeTransmission(fresh(), 'はい。'),
      completeTransmission(raised, 'はい。'),
      raiseEmergency(fresh()),
      raiseEmergency(fresh(), '痛い'),
      raiseEmergency(raised),
      clearEmergency(raised),
      runMenuAction(fresh(), item('home', 'yes')),
      runMenuAction(fresh(), item('home', 'repeat')),
      runMenuAction(raised, {
        id: 'release',
        label: '解除する',
        action: { type: 'emergencyRelease' },
      }),
      applyIdleLap(goToScreen(fresh(), 'reply').state, 10, false),
    ]
    for (const transition of results) {
      expect(transition.screenChanged).toBe(
        transition.effects.some((effect) => effect.type === 'restartScan'),
      )
    }
  })
})

describe('completeTransmission / runMenuAction の伝達', () => {
  it('はい は振動の合図なしで伝わり、履歴に積まれてホームへ戻る(#219)', () => {
    const { state, effects } = runMenuAction(fresh(), item('home', 'yes'))
    expect(state.message).toBe('はい。')
    expect(state.screen).toBe('home')
    expect(state.history).toEqual([{ text: 'はい。', tone: 'neutral', emergency: false }])
    expect(effects).toEqual([
      { type: 'announce', text: 'はい。', shortText: 'はい。' },
      { type: 'morseStop' },
      { type: 'restartScan' },
      { type: 'announceFirstItem', screen: 'home' },
    ])
  })

  it('緊急中の伝達は緊急を残したまま、副表示と伝達欄へ出る', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const { state, effects } = completeTransmission(raised, 'はい。', 'neutral')
    expect(state.emergencyActive).toBe(true)
    expect(state.emergencyDetails).toEqual(['痛い'])
    expect(state.emergencySub).toEqual({ text: 'はい。', tone: 'neutral' })
    expect(state.message).toBe('はい。')
    // 伝達は自分で選んだ操作なので、フィードバックの Effect は出ない(#219)
    expect(effects.some((effect) => effect.type === 'feedback')).toBe(false)
    expect(effects[0]).toEqual({ type: 'announce', text: 'はい。', shortText: 'はい。' })
    expect(state.screen).toBe('home')
  })

  it('緊急中に赤い文を伝えても tone は副表示へ残る', () => {
    const raised = raiseEmergency(fresh(), '苦しい').state
    const { state } = completeTransmission(raised, 'つらいです。', 'urgent')
    expect(state.emergencySub).toEqual({ text: 'つらいです。', tone: 'urgent' })
    expect(state.messageTone).toBe('urgent')
  })
})

describe('raiseEmergency', () => {
  it('詳細なしの初回は、緊急の振動→主文の読み上げ→詳細画面の順', () => {
    const { state, effects } = raiseEmergency(fresh())
    expect(state.emergencyActive).toBe(true)
    expect(state.screen).toBe('urgentDetail')
    expect(state.message).toBeNull()
    expect(state.history).toEqual([{ text: EMERGENCY_MESSAGE, tone: 'urgent', emergency: true }])
    expect(effects).toEqual([
      { type: 'feedback', event: 'emergency' },
      { type: 'announce', text: EMERGENCY_MESSAGE, shortText: EMERGENCY_MESSAGE },
      { type: 'morseStop' },
      { type: 'restartScan' },
      { type: 'announceFirstItem', screen: 'urgentDetail' },
    ])
  })

  it('詳細つきの初回は主文と詳細を 1 文で読み、詳細を積んでホームへ戻る', () => {
    const { state, effects } = raiseEmergency(fresh(), '息ができない')
    expect(state.emergencyDetails).toEqual(['息ができない'])
    expect(state.screen).toBe('home')
    expect(state.repeatTargetsEmergency).toBe(true)
    expect(effects[1]).toEqual({
      type: 'announce',
      text: `${EMERGENCY_MESSAGE}息ができない`,
      shortText: EMERGENCY_MESSAGE,
    })
    expect(state.history.map((h) => h.text)).toEqual([
      EMERGENCY_MESSAGE,
      `${EMERGENCY_MESSAGE}息ができない`,
    ])
  })

  it('緊急中の再選択(詳細なし)は詳細を消さず、詳細画面へ移る', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const { state, effects } = raiseEmergency(raised)
    expect(state.emergencyDetails).toEqual(['痛い'])
    expect(state.screen).toBe('urgentDetail')
    expect(effects[0]).toEqual({ type: 'feedback', event: 'emergency' })
  })

  it('同じ詳細は二重に積まず、履歴にも積まない。別の詳細は積む', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const dup = raiseEmergency(raised, '痛い')
    expect(dup.state.emergencyDetails).toEqual(['痛い'])
    expect(dup.state.history).toEqual(raised.history)
    // 既出でも「もう一度」の対象は緊急のまま
    expect(dup.state.repeatTargetsEmergency).toBe(true)
    const added = raiseEmergency(raised, '苦しい')
    expect(added.state.emergencyDetails).toEqual(['痛い', '苦しい'])
    // 詳細を足すのは自分で選んだ操作なので振動は出さず、読み上げだけが先頭に来る(#219)
    expect(added.effects[0]).toEqual({
      type: 'announce',
      text: `${EMERGENCY_MESSAGE}苦しい`,
      shortText: '苦しい',
    })
    expect(added.effects.some((effect) => effect.type === 'feedback')).toBe(false)
  })

  it('詳細は上限文字数で切る', () => {
    const long = 'あ'.repeat(100)
    const { state } = raiseEmergency(fresh(), long)
    expect(state.emergencyDetails).toEqual(['あ'.repeat(40)])
  })

  it('赤い定型文(message で tone が urgent)は緊急に合流し、伝達欄は変えない', () => {
    const urgentPhrase: MenuItem = {
      id: 'phrase-urgent',
      label: '苦しいです',
      action: { type: 'message', text: '苦しいです。', tone: 'urgent' },
    }
    const { state } = runMenuAction(fresh(), urgentPhrase)
    expect(state.emergencyActive).toBe(true)
    expect(state.emergencyDetails).toEqual(['苦しいです'])
    expect(state.message).toBeNull()
  })
})

describe('緊急の解除', () => {
  it('clearEmergency は帯と伝達欄を消し、cleared の振動だけを返す(画面は移らない)', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const { state, effects } = clearEmergency(raised)
    expect(state.emergencyActive).toBe(false)
    expect(state.emergencyDetails).toEqual([])
    expect(state.emergencySub).toBeNull()
    expect(state.message).toBeNull()
    expect(state.screen).toBe('home')
    expect(effects).toEqual([{ type: 'feedback', event: 'cleared' }])
  })

  it('clearEmergency(…, false) は解除の合図を返さない(本人による解除の経路。#219)', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const { state, effects } = clearEmergency(raised, false)
    expect(state.emergencyActive).toBe(false)
    expect(effects).toEqual([])
  })

  it('本人による解除は、詳細入りの解除文を伝達として残す', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const withDetail = raiseEmergency(raised, '苦しい').state
    const releaseItem: MenuItem = {
      id: 'release',
      label: '解除する',
      action: { type: 'emergencyRelease' },
    }
    const { state, effects } = runMenuAction(withDetail, releaseItem)
    expect(state.emergencyActive).toBe(false)
    expect(state.message).toBe('緊急を解除しました。痛い・苦しいと伝えていました。')
    expect(state.history.at(-1)).toEqual({
      text: '緊急を解除しました。痛い・苦しいと伝えていました。',
      tone: 'neutral',
      emergency: false,
    })
    // 本人による解除は自分で選んだ操作なので、解除の合図([500])は出ない(#219)
    expect(effects.some((effect) => effect.type === 'feedback')).toBe(false)
    expect(effects[0]).toEqual({
      type: 'announce',
      text: '緊急を解除しました。痛い・苦しいと伝えていました。',
      shortText: '緊急を解除しました。痛い・苦しいと伝えていました。',
    })
    expect(state.screen).toBe('home')
  })

  it('緊急でないときの解除はホームへ戻るだけ', () => {
    const releaseItem: MenuItem = {
      id: 'release',
      label: '解除する',
      action: { type: 'emergencyRelease' },
    }
    const onDetail = goToScreen(fresh(), 'emergencyRelease').state
    const { state, effects } = runMenuAction(onDetail, releaseItem)
    expect(state.screen).toBe('home')
    expect(effectTypes(effects)).toEqual(['morseStop', 'restartScan', 'announceFirstItem'])
  })

  it('emergencyReleasedMessage は詳細なしでは素の文', () => {
    expect(emergencyReleasedMessage([])).toBe('緊急を解除しました。')
    expect(emergencyReleasedMessage(['痛い'])).toBe('緊急を解除しました。痛いと伝えていました。')
  })
})

describe('もう一度(repeat)', () => {
  it('直前の伝達を、振動の合図なしで伝え直し、履歴は変えない(#219)', () => {
    const sent = runMenuAction(fresh(), item('home', 'no')).state
    const { state, effects } = runMenuAction(sent, item('home', 'repeat'))
    expect(state.history).toEqual(sent.history)
    expect(state.repeatedMessage).toBe(true)
    expect(state.repeatedEmergency).toBe(false)
    expect(state.repeatPulse).toBe(1)
    expect(effects.some((effect) => effect.type === 'feedback')).toBe(false)
    expect(effects[0]).toEqual({ type: 'announce', text: 'いいえ。', shortText: 'いいえ。' })
  })

  it('緊急の詳細を伝えた後は、伝達ではなく緊急(帯)を伝え直す', () => {
    const sent = runMenuAction(fresh(), item('home', 'yes')).state
    const raised = raiseEmergency(sent, '痛い').state
    const { state, effects } = runMenuAction(raised, item('home', 'repeat'))
    expect(state.repeatedEmergency).toBe(true)
    expect(effects[0]).toEqual({ type: 'feedback', event: 'emergency' })
    expect(effects[1]).toEqual({
      type: 'announce',
      text: `${EMERGENCY_MESSAGE}痛い`,
      shortText: EMERGENCY_MESSAGE,
    })
  })

  it('伝えるものが無ければ、振動も読み上げも返さない', () => {
    const { state, effects } = runMenuAction(fresh(), item('home', 'repeat'))
    expect(state.repeatPulse).toBe(0)
    expect(effectTypes(effects)).toEqual(['morseStop', 'restartScan', 'announceFirstItem'])
  })

  it('言語を切り替えても、何も伝えていない状態は「もう一度」で何もしない(Issue #208)', () => {
    // 「何も伝えていない」は初期文の文字列ではなく null で持つので、初期状態を作った
    // 言語と違う言語で「もう一度」を押しても、初期文を伝達として扱わない
    const state = fresh()
    setLocale('en')
    try {
      expect(state.message).toBeNull()
      expect(canRepeat(state)).toBe(false)
      const repeated = runMenuAction(state, item('home', 'repeat'))
      expect(repeated.state.repeatPulse).toBe(0)
      expect(repeated.state.repeatedMessage).toBe(false)
      expect(repeated.effects.some((effect) => effect.type === 'announce')).toBe(false)
    } finally {
      setLocale('ja')
    }
  })

  it('新しい伝達をすると「もう一度」の対象はその伝達へ戻る', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    const sent = completeTransmission(raised, 'はい。', 'neutral').state
    expect(sent.repeatTargetsEmergency).toBe(false)
    const { effects } = runMenuAction(sent, item('home', 'repeat'))
    expect(effects[0]).toEqual({ type: 'announce', text: 'はい。', shortText: 'はい。' })
  })
})

describe('履歴の振り返り', () => {
  it('stepHistory は古い伝達へ戻り、最新より先へは進まない', () => {
    let state = runMenuAction(fresh(), item('home', 'yes')).state
    state = runMenuAction(state, item('home', 'no')).state
    expect(olderEntries(state)).toHaveLength(1)
    const back = stepHistory(state, 1)
    expect(back.historyBack).toBe(1)
    expect(pastEntry(back)).toEqual({ text: 'はい。', tone: 'neutral', emergency: false })
    expect(stepHistory(back, 1).historyBack).toBe(1)
    expect(stepHistory(back, -1).historyBack).toBe(0)
    expect(pastEntry(stepHistory(back, -1))).toBeNull()
  })

  it('緊急の記録は「最新」にならない(伝達欄は空のまま)。振り返ると緊急の記録が出る', () => {
    const raised = raiseEmergency(fresh(), '痛い').state
    expect(raised.message).toBeNull()
    expect(liveIndex(raised)).toBe(-1)
    // 最新が空なので、履歴の全件が「いまの最新を除いた振り返れる分」になる(緊急の記録を含む)
    expect(olderEntries(raised)).toHaveLength(2)
    expect(pastEntry(raised)).toBeNull()
    const back = stepHistory(raised, 1)
    expect(pastEntry(back)).toEqual({
      text: `${EMERGENCY_MESSAGE}痛い`,
      tone: 'urgent',
      emergency: true,
    })
  })

  it('履歴は 50 件で古いものから捨てる', () => {
    let state = fresh()
    for (let i = 0; i < 55; i += 1) {
      state = completeTransmission(state, `文${i}`).state
    }
    expect(state.history).toHaveLength(50)
    expect(state.history[0].text).toBe('文5')
  })
})

describe('戻る・痛み・文字盤', () => {
  it('痛みの強さの「戻る」は、場所を選んだ画面へ戻る', () => {
    const onHead = goToScreen(fresh(), 'painHead').state
    const chosen = runMenuAction(onHead, {
      id: 'pain-site-forehead',
      label: 'おでこ',
      action: { type: 'painLocation', label: 'おでこ', text: 'おでこが痛いです。' },
    })
    expect(chosen.state.screen).toBe('painIntensity')
    expect(chosen.state.painChoice?.from).toBe('painHead')
    const backItem = buildMenu('painIntensity', { pain: chosen.state.painChoice }).find(
      (entry) => entry.action.type === 'back',
    )
    if (!backItem) throw new Error('back item not found')
    const back = runMenuAction(chosen.state, backItem)
    expect(back.state.screen).toBe('painHead')
  })

  it('痛い場所が分からないときの「戻る」は静的な親(痛い場所)へ戻る', () => {
    const onIntensity = goToScreen(fresh(), 'painIntensity').state
    const backItem = buildMenu('painIntensity').find((entry) => entry.action.type === 'back')
    if (!backItem) throw new Error('back item not found')
    expect(runMenuAction(onIntensity, backItem).state.screen).toBe('painLocation')
  })

  it('文字盤: 行→文字→行 の2段階で1字入り、確定でできた文の画面へ進み、伝えるで伝わる(#239 段 3)', () => {
    let state = goToScreen(fresh(), 'letters').state
    state = runMenuAction(state, item('letters', 'letter-row-0')).state
    expect(state.screen).toBe('lettersRow')
    expect(state.letterRow).toBe(0)
    const appended = runMenuAction(state, item('lettersRow', 'letter-あ', { letterRow: 0 }))
    expect(appended.state.letterText).toBe('あ')
    expect(appended.state.screen).toBe('letters')
    expect(appended.effects[0]).toEqual({ type: 'announce', text: 'あ', shortText: 'あ' })
    const deleted = runMenuAction(appended.state, {
      id: 'letter-backspace',
      label: '1字消す',
      action: { type: 'letterBackspace' },
    })
    expect(deleted.state.letterText).toBe('')
    expect(deleted.effects).toEqual([])
    const committed = runMenuAction(appended.state, {
      id: 'commit',
      label: '確定',
      action: { type: 'letterCommit' },
    })
    // 確定ではまだ伝えない。文は残す(できた文の「戻る」で文字盤へ戻ったとき、そのまま直せる)
    expect(committed.state.screen).toBe(SENTENCE_SCREEN)
    expect(committed.state.letterText).toBe('あ')
    expect(committed.state.message).toBeNull()
    expect(effectTypes(committed.effects)).not.toContain('announce')
    const told = runMenuAction(committed.state, item(SENTENCE_SCREEN, 'sentence-tell'))
    expect(told.state.letterText).toBe('')
    expect(told.state.message).toBe('あ')
    expect(told.state.screen).toBe('home')
    expect(told.effects[0]).toEqual({ type: 'announce', text: 'あ', shortText: 'あ' })
  })

  it('できた文の「戻る」は文字盤の行へ戻り、文は消えない(#239 段 3)', () => {
    const onSentence = goToScreen({ ...fresh(), letterText: 'みず' }, SENTENCE_SCREEN).state
    const back = runMenuAction(onSentence, item(SENTENCE_SCREEN, 'back'))
    expect(back.state.screen).toBe('letters')
    expect(back.state.letterText).toBe('みず')
  })

  it('できた文の「読み上げる」は全文を読むだけで、伝達欄・履歴・画面・文を変えない(#239 段 3)', () => {
    const onSentence = goToScreen({ ...fresh(), letterText: 'みず ' }, SENTENCE_SCREEN).state
    const read = runMenuAction(onSentence, item(SENTENCE_SCREEN, 'sentence-read-aloud'))
    expect(read.effects).toEqual([{ type: 'readAloud', text: 'みず' }])
    expect(read.screenChanged).toBe(false)
    expect(read.state).toEqual(onSentence)
  })

  it('定型文に登録は、登録の Effect を出してできた文の画面へ戻り、文は残す(#239 段 3)', () => {
    const onRegister = goToScreen(
      { ...fresh(), letterText: 'みず' },
      SENTENCE_REGISTER_SCREEN,
    ).state
    const registered = runMenuAction(onRegister, {
      id: 'register-my-phrases',
      label: '私の言葉',
      action: { type: 'sentenceRegister', screen: 'myPhrases' },
    })
    expect(registered.state.screen).toBe(SENTENCE_SCREEN)
    expect(registered.state.letterText).toBe('みず')
    expect(registered.state.message).toBeNull()
    // 登録の結果の読み上げを、遷移先の先頭項目の読み上げより先に出す
    expect(effectTypes(registered.effects)).toEqual([
      'registerSentence',
      'morseStop',
      'restartScan',
      'announceFirstItem',
    ])
    expect(registered.effects[0]).toEqual({
      type: 'registerSentence',
      screen: 'myPhrases',
      text: 'みず',
    })
  })

  it('文字盤の確定は、入力が空なら文字盤へ戻るだけ', () => {
    const state = goToScreen(fresh(), 'lettersRow').state
    const { state: next, effects } = runMenuAction(state, {
      id: 'letter-commit',
      label: '伝える',
      action: { type: 'letterCommit' },
    })
    expect(next.screen).toBe('letters')
    expect(next.message).toBeNull()
    expect(effectTypes(effects)).not.toContain('announce')
  })
})

describe('applyIdleLap(無入力周回)', () => {
  it('下位画面ではステップが増え、項目数×3 でホームへ戻る', () => {
    let state = goToScreen(fresh(), 'reply').state
    const itemCount = buildMenu('reply').length
    for (let i = 0; i < itemCount * 3 - 1; i += 1) {
      const lap = applyIdleLap(state, itemCount, false)
      expect(lap.returnedHome).toBe(false)
      state = lap.state
    }
    const last = applyIdleLap(state, itemCount, false)
    expect(last.returnedHome).toBe(true)
    expect(last.state.screen).toBe('home')
    expect(last.state.idleSteps).toBe(0)
    expect(effectTypes(last.effects)).toEqual(['morseStop', 'restartScan', 'announceFirstItem'])
  })

  it('押している間は数えず、ステップは 0 に戻る', () => {
    const state = { ...goToScreen(fresh(), 'reply').state, idleSteps: 7 }
    const lap = applyIdleLap(state, 10, true)
    expect(lap.returnedHome).toBe(false)
    expect(lap.state.idleSteps).toBe(0)
  })

  it('ホームとモールスでは数えない', () => {
    expect(applyIdleLap(fresh(), 8, false).returnedHome).toBe(false)
    const morse = goToScreen(fresh(), 'morse').state
    expect(applyIdleLap(morse, 8, false).state.idleSteps).toBe(0)
  })

  it('任意の途中状態からでも、残りステップだけで戻る判定が決まる', () => {
    const midway = { ...goToScreen(fresh(), 'reply').state, idleSteps: 10 * 3 - 1 }
    const lap = applyIdleLap(midway, 10, false)
    expect(lap.returnedHome).toBe(true)
    expect(lap.state.screen).toBe('home')
  })
})
