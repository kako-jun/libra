// 本人の入力の振り分け(Issue #103 で App.tsx から分離)。
// pointer / key / click の3経路を window で受け、「押したパネルの実行」「黄色のパネル(スキャン対象)の
// 実行」「介助者メニュー表示中の扱い」「入力テストの記録」へ振り分ける。重複排除(pointerdown を伴う
// click の消費・同じタップの判定・複数ポインターの扱い)もここに閉じる。
// 判定の中身は従来の App.tsx の実装をそのまま移したもので、App は deps で状態と操作を渡し、
// タイルへは返り値の onTilePointerDown / onTileClick を結ぶだけにする。
import { onCleanup, onMount, type Setter } from 'solid-js'
import type { ScreenId } from './menus'
import type { Settings } from './settings'
import { initToneVisibilityResume, resumeToneAudioContext } from './tone'
import {
  isInputTestIgnoredKey,
  recordKeyDown,
  recordKeyUp,
  recordPointerCancel,
  recordPointerDown,
  recordPointerUp,
  releaseInputTest,
  releasePointerTest,
  type InputTestState,
  type PointerTestState,
} from './inputTest'

/** 押し始めの対象(タイルの直接タップ、またはキー押下時点のスキャン対象) */
export interface SwitchTarget {
  index: number
  screen: ScreenId
  itemId: string | undefined
}

export interface InputDispatchDeps {
  settings: () => Settings
  screen: () => ScreenId
  /** 表示中メニューの index の項目 id(押し始めの項目が同じ位置にあるかの照合用) */
  menuItemIdAt: (index: number) => string | undefined
  caregiverMenuOpen: () => boolean
  caregiverTab: () => string
  /** 本人のスイッチ入力(モールス/スキャンの振り分けは App 側) */
  input: {
    down: (sourceId: string, tile?: SwitchTarget) => void
    up: (sourceId: string) => void
    cancel: (sourceId: string) => void
    cancelAll: () => void
  }
  handleSwitchOn: (now: number, target?: SwitchTarget) => void
  activateIndex: (index: number) => void
  showDevNumbers: boolean
  /** 帯の解除ボタンの「もう一度押すと解除します」を「解除」へ戻す */
  disarmClear: () => void
  resetIdleSteps: () => void
  resetCaregiverIdleTimer: () => void
  closeCaregiverMenu: () => void
  setInputTest: Setter<InputTestState>
  setPointerTest: Setter<PointerTestState>
  /** 破棄時の後始末(介助者メニューの無操作タイマー解除・モールス入力の停止) */
  onDispose: () => void
}

/**
 * それ自身の操作だけをする要素(パネル・ボタン・矢印・パンくずのリンク等)。ここ以外の場所の押下は、
 * 黄色のパネルを選ぶ(Issue #134)。押せない状態のボタンもボタンなので、ここに含める
 */
// .history-gap は、反対側の矢印が出ている間の「矢印が無い側」の場所(何も描かない)。矢印を続けて押して
// 端に着いた直後の押下で黄色が選ばれないように、押しても何も起きない(Issue #129 と #134)
const OWN_OPERATION_SELECTOR =
  'button, a[href], input, select, textarea, label, summary, [role="button"], [role="tab"], .history-gap'
const ownOperationElement = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest(OWN_OPERATION_SELECTOR) : null


const CAREGIVER_TAB_NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
/** タブ移動に使うキーか。Ctrl/Alt/Meta 付きはブラウザ/OS のショートカット(Alt+←=戻る等)なので対象外 */
export function isCaregiverTabNavKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  return CAREGIVER_TAB_NAV_KEYS.includes(event.key)
}

/** 文字を入力する input の種類。これと textarea だけが「文字を入力する欄」 */
const TEXT_INPUT_TYPES = ['text', 'search', 'url', 'email', 'tel', 'password', 'number']
const SLIDER_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']

/**
 * 介助者メニューの中で、閉じずにその部品の操作として扱う打鍵か(requirements.md §6)。
 * 文字を入力する欄の文字入力・編集のキーと、スライダーの矢印キーだけ。ラジオ・チェックボックスなど
 * ほかの部品にフォーカスが残っていても、本人のスイッチとして扱う(値を変えずに閉じる)
 */
function isFieldEditingKey(event: KeyboardEvent): boolean {
  const el = event.target
  if (el instanceof HTMLTextAreaElement) return isTextEditingKey(event)
  if (!(el instanceof HTMLInputElement)) return false
  if (el.type === 'range') return SLIDER_KEYS.includes(event.key)
  return TEXT_INPUT_TYPES.includes(el.type) && isTextEditingKey(event)
}

/** 入力欄で文字を打つ・編集するキーか。Enter・Space(変換中以外)・Tab・メディア/音量キー等は含めない */
function isTextEditingKey(event: KeyboardEvent): boolean {
  if (event.isComposing || event.key === 'Process') return true
  if (event.key.length === 1) return event.key !== ' '
  return [
    'Backspace',
    'Delete',
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
  ].includes(event.key)
}


export function createInputDispatch(deps: InputDispatchDeps) {
  // 押している最中の入力元(キー・ポインター)。押している間は無入力として数えない(Issue #76)。
  // ポインターは終わりの通知を取りこぼしても、次の pointerdown で contacts と一緒に古いものを捨てる(Issue #169)。
  // キーは keyup の取りこぼしを時間で捨てない(同じキーの再押下・blur で解ける。長押し中の捨てを避ける)
  const heldInputs = new Set<string>()
  // 他のタブから矢印キーで入力テストへ移ったとき、その押下(の keyup)は記録しない。移動のためのキーなので
  let tabNavKeyCode: string | null = null
  // 本人の入力は2経路。①パネルの直接タップ/クリック(押したパネルを実行。onTilePointerDown)
  // ②黄色のパネル(現在のスキャン対象)を実行する「オン」。任意キーと、
  // パネル・ボタン・リンク以外の場所の押下(Issue #134)がこれに当たる。介助者メニュー表示中は働かない。
  // pointerdown を見たポインターの記録(ポインター単位)。続く click は同じ操作の一部なのでパネルは実行しない。
  // pointerdown を伴わない click だけを支援技術の合成として実行する。背景・オーバーレイ・介助者
  // メニューの押下も記録し、メニューを閉じた押下の click が下のパネルへ届いても実行されないようにする。
  // control: 押し始めた、それ自身の操作を持つ要素(背景なら null)。タッチでは、押した瞬間に画面が変わると、
  // 同じタップの click が指の下に現れた別のボタンへ届く(Issue #112: 開いた直後の「閉じる」)。
  // そのため click は押し始めた要素にだけ届け、別のボタンへは届けない(1回の押下で操作は1つ)
  // downAt: pointerdown の時刻 / upAt: pointerup の時刻(押下中は null) / x, y: 押した位置、離した後は離した位置
  type PointerRecord = {
    downAt: number
    upAt: number | null
    control: Element | null
    x: number
    y: number
  }
  const pointerSeen = new Map<number, PointerRecord>()
  // いま画面に触れているポインター(指・ペン・押したままのマウス)。手のひらや 2 本の指が同時に触れても、
  // 背景の分で操作が重ならないようにする(はい → 緊急 のように続けて選ばれると危ない)。
  // selectsByBackground: 背景の押下として受け付けたもの
  const contacts = new Map<number, { type: string; downAt: number; selectsByBackground: boolean }>()
  const POINTER_CLICK_WINDOW_MS = 1000 // pointerup 後、click を待つ上限(取りこぼし記録の破棄)
  const POINTER_STALE_MS = 10000 // pointerup/pointercancel が届かなかった記録の破棄(保険)
  // click の pointerId が pointerdown と違う環境で、同じタップの click とみなす範囲(離してからの時間と距離)
  const SAME_TAP_CLICK_MS = 700
  const SAME_TAP_CLICK_DISTANCE_PX = 25
  // 直近の click(capture で判定)が pointerdown に裏付けられていたか。タイルの click が読む
  let clickBackedByPointer = false
  // PointerEvent はスプレッドできない(getter)ので、記録に要るフィールドだけを取り出す
  const pointerFields = (event: PointerEvent) => ({
    pointerId: event.pointerId,
    button: event.button,
    pointerType: event.pointerType,
  })
  onMount(() => {
    const onPointerDownCapture = (event: PointerEvent) => {
      const now = Date.now()
      // 帯のボタン以外の本人の入力(背景・パネル)は、解除の 1 回目を「解除」へ戻す
      if (!(event.target instanceof Element && event.target.closest('.emergency-clear'))) {
        deps.disarmClear()
      }
      const control = ownOperationElement(event.target)
      pointerSeen.set(event.pointerId, {
        downAt: now,
        upAt: null,
        control,
        x: event.clientX,
        y: event.clientY,
      })
      // 離した通知を取りこぼした接触が残ると、背景の押下が効かなくなる。同じ種類の最初の接触(isPrimary)が
      // 始まったら、その種類の古い接触はもう無い。時間でも捨てる
      for (const [id, contact] of contacts) {
        const gone = event.isPrimary && contact.type === event.pointerType
        if (id === event.pointerId || gone || now - contact.downAt > POINTER_STALE_MS) {
          contacts.delete(id)
          // 押している最中の扱い(下位画面の無入力3周の数えを止める)も同じ接触の分なので一緒に捨てる(Issue #169)。
          // 捨てるのは新しい pointerdown が来たときだけ。押している最中に時間で勝手に捨てない
          heldInputs.delete(`pointer:${id}`)
        }
      }
      contacts.set(event.pointerId, {
        type: event.pointerType,
        downAt: now,
        // Issue #181: マウス・ペンのボタンは区別しない(どのボタンでもオン)。「どこを押しても黄色を選ぶ」モードでは、
        // パネル(押し始めの要素が .tile)も背景と同じ扱いにする。操作ボタン・パンくず等は従来どおりそれ自身の操作
        selectsByBackground:
          (control === null || (deps.settings().pressMode === 'anywhere' && control.matches('.tile'))) &&
          contacts.size === 0,
      })
      heldInputs.add(`pointer:${event.pointerId}`)
      deps.resetIdleSteps()
    }
    const onClickCapture = (event: MouseEvent) => {
      const now = Date.now()
      const pointerId = (event as PointerEvent).pointerId
      // 判定: click の pointerId が数値なら、その記録があれば同じ操作の click(消費)、無ければ
      // pointerdown を伴わない合成 click(実行)。pointerId が無い(undefined)環境だけは、
      // 記録済みの押下を先頭から1つ消費する。TalkBack / Switch Access が合成する click の
      // pointerId が実際にどうなるかは未確認で、実機確認事項(Issue #38)。
      // 一致する記録は、期限切れの判定より先に探して消費する(メインスレッドが1秒以上止まっても、
      // その押下の click を合成扱いして二重実行しないため)
      let consumed = typeof pointerId === 'number' ? pointerSeen.get(pointerId) : undefined
      if (typeof pointerId === 'number') pointerSeen.delete(pointerId)
      // click の pointerId が pointerdown と違う環境への備え: 位置を持つ実際の押下の click(detail が 1 以上。
      // キー操作・プログラムの click は 0)が、離したばかりの押下と同じ位置なら、その押下の続きとみなす
      if (!consumed && typeof pointerId === 'number' && event.detail > 0) {
        let match: [number, PointerRecord] | undefined
        for (const entry of pointerSeen) {
          const rec = entry[1]
          if (rec.upAt === null || now - rec.upAt > SAME_TAP_CLICK_MS) continue
          const distance = Math.hypot(event.clientX - rec.x, event.clientY - rec.y)
          if (distance > SAME_TAP_CLICK_DISTANCE_PX) continue
          if (!match || rec.upAt >= (match[1].upAt as number)) match = entry
        }
        if (match) {
          pointerSeen.delete(match[0])
          consumed = match[1]
        }
      }
      // 期限切れの記録は、消費した記録以外だけを対象に破棄する
      for (const [id, rec] of pointerSeen) {
        const expired =
          rec.upAt !== null
            ? now - rec.upAt > POINTER_CLICK_WINDOW_MS
            : now - rec.downAt > POINTER_STALE_MS
        if (expired) pointerSeen.delete(id)
      }
      if (consumed === undefined && typeof pointerId !== 'number') {
        // click は離した直後に届くので、いちばん新しく離した押下のもの。それより前に離した記録は、
        // click が出なかった押下(iOS は押せない場所のタップに click を出さないことがある)なので、
        // 次の click を誤って止めないように捨てる。離した記録が無ければ、先頭の記録を使う
        const released = [...pointerSeen]
          .filter(([, rec]) => rec.upAt !== null)
          .sort((a, b) => (a[1].upAt as number) - (b[1].upAt as number))
        const latest = released.at(-1)
        const picked = latest ?? [...pointerSeen][0]
        if (picked) {
          consumed = picked[1]
          pointerSeen.delete(picked[0])
          for (const [id] of released) pointerSeen.delete(id)
        }
      }
      clickBackedByPointer = consumed !== undefined
      // pointerId の無い click は記録を推定で消費しているので、まだ押している記録は元の押下とみなさない
      // (click は離した後に届く)
      if (!consumed || (typeof pointerId !== 'number' && consumed.upAt === null)) return
      const clicked = ownOperationElement(event.target)
      if (clicked && clicked !== consumed.control) {
        event.stopPropagation()
        event.preventDefault()
        // タッチでは、同じタップの mousedown で指の下のボタンへフォーカスが移ることがある。残すと、
        // 次のキー(本人のスイッチ)の Enter / Space がそのボタンを押してしまうので外す
        if (clicked instanceof HTMLElement && document.activeElement === clicked) clicked.blur()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      // M2: タッチでは pointerdown にユーザーアクティベーションが伴わないことがあるため、
      // 介助者ボタン除外より前に resume を試みる(効果音を取りこぼさないため)
      resumeToneAudioContext()
      const target = event.target as HTMLElement | null

      // 通常タップで開く介助者ボタン自身の pointerdown は、ボタンのハンドラだけで
      // 処理する。メニューを開いた直後にウィンドウ側が「パネル外タップ」として
      // 閉じないよう、介助者メニュー表示中かどうかより先に除外する。
      if (target?.closest('.caregiver-button')) return

      if (deps.caregiverMenuOpen()) {
        // Issue #180: 入力テスト表示中は、ポインターの押下を記録するだけ。パネル外の押下でもメニューを閉じない
        // (無線マウスのどのボタンが届くかを診断する。タブ・ボタンの操作は、それぞれの click が従来どおり行う)
        if (deps.caregiverTab() === 'inputtest') {
          deps.setPointerTest((s) => recordPointerDown(s, pointerFields(event), performance.now()))
          if (target?.closest('.caregiver-panel')) deps.resetCaregiverIdleTimer()
          return
        }
        // M3(b): パネル内のタップは通常の介助者操作。パネル外(オーバーレイ背景)へのタップは
        // メニューを閉じてスキャンをホーム先頭から再開する。この押下自体では項目を実行しない。
        // 全画面パネル化(#68)後は実ブラウザでパネル外が存在せず到達しない。合成イベント/支援技術への防御として残す
        if (target?.closest('.caregiver-panel')) {
          deps.resetCaregiverIdleTimer()
          return
        }
        deps.closeCaregiverMenu()
        return
      }

      // パネル・ボタン・リンクはそれ自身の操作だけをする(パネルは onTilePointerDown が処理する)。
      // それ以外の場所の押下は、キーと同じ「オン」: 押し始めに黄色だったパネルを実行する(モールス画面では
      // 符号になる)。マウス・ペンのボタンは区別しない(Issue #181)。判定は capture で取った押し始めの要素を使う
      // (パネルの押下で画面が切り替わると、ここへ来た時点で target は DOM から外れている)
      // 別の指などが触れたままの背景の押下は、記録だけして何もしない(1回の接触で操作を重ねない)
      if (!contacts.get(event.pointerId)?.selectsByBackground) return
      deps.input.down(`pointer:${event.pointerId}`)
    }

    const onPointerUp = (event: PointerEvent) => {
      // 「介助者用」ボタンは、メニュー表示中は全画面のメニューに覆われて押せない(pointerdown を記録しない)ので、
      // その離しも記録しない(離しだけの記録にならないように)
      if (
        deps.caregiverMenuOpen() &&
        deps.caregiverTab() === 'inputtest' &&
        !(event.target as Element | null)?.closest?.('.caregiver-button')
      ) {
        deps.setPointerTest((s) => recordPointerUp(s, pointerFields(event), performance.now()))
      }
      const rec = pointerSeen.get(event.pointerId)
      if (rec) {
        rec.upAt = Date.now()
        rec.x = event.clientX
        rec.y = event.clientY
      }
      contacts.delete(event.pointerId)
      heldInputs.delete(`pointer:${event.pointerId}`)
      deps.resetIdleSteps() // 離した時点から数え直す
      deps.input.up(`pointer:${event.pointerId}`)
    }
    // 取り消された押下は決定しない(離して決定でも実行しない)。他の入力元の押下は残す
    const onPointerCancel = (event: PointerEvent) => {
      if (deps.caregiverMenuOpen() && deps.caregiverTab() === 'inputtest') {
        deps.setPointerTest((s) => recordPointerCancel(s, pointerFields(event)))
      }
      pointerSeen.delete(event.pointerId) // 他のポインターの記録は残す
      contacts.delete(event.pointerId)
      heldInputs.delete(`pointer:${event.pointerId}`)
      deps.resetIdleSteps()
      deps.input.cancel(`pointer:${event.pointerId}`)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      deps.disarmClear() // 本人のスイッチ入力(キー)は解除の 1 回目を「解除」へ戻す
      deps.resetIdleSteps() // キーは(連打無視・長押しの繰り返しも)本人の入力
      heldInputs.add(`key:${event.code || event.key}`)
      if (!event.repeat) resumeToneAudioContext()

      // メニュー表示中の判定は、押しっぱなしのリピートも通す。リピートを素通しにすると、ブラウザの
      // 既定の動作(ラジオの値の移動・フォーカスしたボタンの実行)が本人のスイッチで起き、
      // 2 回押しの確認も通ってしまう(requirements.md §6)
      if (deps.caregiverMenuOpen()) {
        // Issue #8: 文字を入力する欄での「文字を打つキー」と、スライダーの矢印キーでは閉じない。欄に
        // フォーカスが残ったまま本人がスイッチ(Enter・音量キー・Space 等)を押しても、従来どおり閉じて
        // 本人が取り残されないよう、その部品の操作に使うキーだけを例外にする。無操作 60 秒の
        // 自動クローズ(§6)は打鍵では延ばさない(入力欄のタップ・フォーカスで延びる)
        const target = event.target as HTMLElement | null
        if (target?.closest?.('.caregiver-panel') && isFieldEditingKey(event)) return
        // Issue #31: カテゴリタブにフォーカスがあるときの左右/Home/End だけは、タブ移動(ARIA tablist)に使う。
        // Enter/Space など他のキーは従来どおり本人のスイッチ入力として扱い、閉じてスキャンへ戻す
        const onTab = (event.target as HTMLElement | null)?.closest?.('.caregiver-tab')
        // 無操作 60 秒タイマーは延ばさない(タブにフォーカスが残ったまま本人が矢印/Home/End の
        // スイッチを押し続けても、メニューが永久に開いたまま取り残されないようにする)
        // Issue #7: 入力テスト表示中は、キーを記録するだけ。閉じない・スキャンも選択もしない。
        // ←/→/Home/End もタブ移動に使わず他のキーと同様に記録する(ページめくり型リモコンは矢印を送る機種が多い)。
        // タブの切り替えはタップ/クリックで行う
        if (deps.caregiverTab() === 'inputtest') {
          // タブ移動(onCaregiverTabKeyDown)で今この押下により入力テストへ着いたときは、その押下は記録しない
          if (event.defaultPrevented && onTab && isCaregiverTabNavKey(event)) return
          // 同じキーを押し続けた OS リピートも記録しない(最初の押下を skip したのに、リピートだけ
          // 記録すると keyup が skip されて「押している間」で固定される)
          // リピートだけを無視する(新規押下は、stale な tabNavKeyCode が残っていても記録する)
          if (event.repeat && tabNavKeyCode !== null && event.code === tabNavKeyCode) {
            event.preventDefault()
            return
          }
          tabNavKeyCode = null
          // Tab はフォーカス移動に残す(記録も preventDefault もしない)
          if (!isInputTestIgnoredKey(event.key)) {
            event.preventDefault()
            deps.setInputTest((s) => recordKeyDown(s, event, performance.now()))
          }
          return
        }
        if (onTab && isCaregiverTabNavKey(event)) return
        // M3(b): 介助者はタッチで操作する想定。メニュー表示中の keydown は閉じて
        // ホーム先頭から再開する(その押下では項目を実行しない)
        event.preventDefault()
        deps.closeCaregiverMenu()
        return
      }

      // 本人画面ではリピートで何も実行しない。既定の動作も止める(「介助者用」などにフォーカスがあると、
      // Enter のリピートのたびにボタンが実行される。メニューが開閉を繰り返す)
      if (event.repeat) {
        event.preventDefault()
        return
      }

      // 介助者ボタンへフォーカスしている間の Enter / Space だけは、ブラウザ標準の
      // button activation に任せる。ほかの任意キーは本人のスイッチ入力として扱う。
      const caregiverControl = (event.target as HTMLElement | null)?.closest?.(
        '[data-caregiver-control]',
      )
      if (caregiverControl && (event.key === 'Enter' || event.key === ' ')) return
      // パンくずの祖先ボタンも同様。Enter / Space はボタン標準の click に任せ、本人のスイッチ入力にしない
      const breadcrumbControl = (event.target as HTMLElement | null)?.closest?.(
        '[data-breadcrumb-control]',
      )
      if (breadcrumbControl && (event.key === 'Enter' || event.key === ' ')) return
      if (deps.showDevNumbers && /^[1-9]$/.test(event.key)) {
        // 開発補助(?dev限定): 数字キーで先頭9項目を直接実行する。スイッチ扱いより先に処理し二重実行しない
        event.preventDefault()
        deps.activateIndex(Number(event.key) - 1)
        return
      }
      event.preventDefault()
      deps.input.down(`key:${event.code || event.key}`)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const navCode = tabNavKeyCode
      if (navCode === null || navCode === event.code) tabNavKeyCode = null
      if (
        deps.caregiverMenuOpen() &&
        deps.caregiverTab() === 'inputtest' &&
        !(navCode !== null && navCode === event.code) &&
        !isInputTestIgnoredKey(event.key)
      ) {
        // 「表示を消す」にフォーカスがあるとき、Space の keyup でクリックになる(Firefox)のを止める
        event.preventDefault()
        deps.setInputTest((s) => recordKeyUp(s, event, performance.now()))
      }
      heldInputs.delete(`key:${event.code || event.key}`)
      deps.resetIdleSteps() // 離した時点から数え直す
      deps.input.up(`key:${event.code || event.key}`)
    }
    // 画面が見えなくなった・フォーカスを失った押下は、離す動作を取りこぼすので取り消す
    const releaseAll = () => {
      heldInputs.clear()
      contacts.clear()
      deps.resetIdleSteps()
      deps.input.cancelAll()
      deps.setInputTest(releaseInputTest) // 入力テストの押下中も解放する(keyup の取りこぼし)
      deps.setPointerTest(releasePointerTest) // ポインターも同じ(pointerup の取りこぼし)
      tabNavKeyCode = null // タブ移動の押下も keyup を取りこぼすので忘れる
    }
    const onBlur = () => releaseAll()
    const onVisibilityHidden = () => {
      if (document.visibilityState === 'hidden') releaseAll()
    }

    // M2: タッチ端末では pointerdown だけでは AudioContext の resume が保証されないため、
    // pointerup/touchend/click(capture) でも試す。介助者ボタンを含め常に呼んでよい。
    const onUserActivation = () => resumeToneAudioContext()

    // 右クリック等でコンテキストメニューを出さない(介助者ボタンの誤操作対策 S3含む)
    const onContextMenu = (event: Event) => event.preventDefault()
    // Issue #180・#181: マウスの「戻る」「進む」ボタン(3・4)でブラウザの履歴移動をさせない
    // (どのボタンでもオンになるので、押すたびにアプリを離れては使えない)。mouseup の既定動作を止める
    // 中央ボタン(1)の mousedown も止める(Windows のブラウザはオートスクロールを始めることがある)。
    // 戻る・進むは除外なし(離脱の害が大きい)。中央の除外: 文字を入れる欄(貼り付け等を残す)、リンクの中クリックと、縦にスクロールする介助者用
    // パネル(オートスクロールを残す)も除外する。入力テスト表示中は、パネル内でも中央を止めて記録する
    const within = (target: EventTarget | null, selector: string) =>
      target instanceof Element && target.closest(selector) !== null
    const TEXT_ENTRY = 'input, textarea, select, [contenteditable]'
    const onMouseDownMiddle = (event: MouseEvent) => {
      if (event.button !== 1) return
      const inputTest = deps.caregiverMenuOpen() && deps.caregiverTab() === 'inputtest'
      const exempt =
        within(event.target, TEXT_ENTRY) ||
        (!inputTest && within(event.target, 'a[href], .caregiver-panel'))
      if (!exempt) event.preventDefault()
    }
    const onMouseUpHistoryButtons = (event: MouseEvent) => {
      if (event.button >= 3) event.preventDefault()
    }

    window.addEventListener('pointerdown', onPointerDownCapture, true)
    window.addEventListener('click', onClickCapture, true)
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibilityHidden)
    window.addEventListener('pointerup', onUserActivation, true)
    window.addEventListener('touchend', onUserActivation, true)
    window.addEventListener('click', onUserActivation, true)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('mouseup', onMouseUpHistoryButtons)
    window.addEventListener('mousedown', onMouseDownMiddle)
    const stopVisibilityResume = initToneVisibilityResume()

    onCleanup(() => {
      window.removeEventListener('pointerdown', onPointerDownCapture, true)
      window.removeEventListener('click', onClickCapture, true)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibilityHidden)
      deps.input.cancelAll()
      window.removeEventListener('pointerup', onUserActivation, true)
      window.removeEventListener('touchend', onUserActivation, true)
      window.removeEventListener('click', onUserActivation, true)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mouseup', onMouseUpHistoryButtons)
      window.removeEventListener('mousedown', onMouseDownMiddle)
      stopVisibilityResume()
      deps.onDispose()
    })
  })

  // タイルの直接タップ/クリック。押したタイルを実行する(スキャン位置とは無関係)。
  // 実行は pointerdown で行い、続く click は無視して二重実行を防ぐ(判定は window の capture)。
  // 支援技術が合成する click(pointerdown を伴わない)だけは、フォールバックとして実行する。
  const onTilePointerDown = (event: PointerEvent, index: number) => {
    // Issue #181: どのボタンでもオン(マウス・ペンのボタンは区別しない)。
    // 「どこを押しても黄色を選ぶ」モードでは押したパネルを選ばない(window の pointerdown が黄色を選ぶ)
    if (deps.settings().pressMode === 'anywhere') return
    if (deps.caregiverMenuOpen()) return
    // 背景の押下が続いている間に触れたパネルは実行しない(手のひらや 2 本の指が同時に触れたとき)
    for (const [id, contact] of contacts) {
      if (id !== event.pointerId && contact.selectsByBackground) return
    }
    deps.resetIdleSteps()
    resumeToneAudioContext()
    deps.input.down(`pointer:${event.pointerId}`, {
      index,
      screen: deps.screen(),
      itemId: deps.menuItemIdAt(index),
    })
  }
  const onTileClick = (index: number) => {
    if (clickBackedByPointer) return
    if (deps.caregiverMenuOpen()) return
    deps.resetIdleSteps()
    deps.handleSwitchOn(Date.now(), {
      index,
      screen: deps.screen(),
      itemId: deps.menuItemIdAt(index),
    })
  }

  return {
    /** 押している最中の入力元(無入力周回の数え・右下の円・自動再起動の可否が読む) */
    heldInputs,
    onTilePointerDown,
    onTileClick,
    tabNavKeyCode: () => tabNavKeyCode,
    setTabNavKeyCode: (code: string | null) => {
      tabNavKeyCode = code
    },
  }
}
