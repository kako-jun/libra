// 介助者メニュー(Issue #103 で App.tsx から分離)。全タブの UI をこのファイルに置く。
// 設定の読み書き・写真・入力テストの状態そのものは App が持ち、props で渡す。
// メニューを閉じる・開く、無操作タイマー、タブ移動キーの記録先(dispatch)は App 側に残る。
import { For, Show, createEffect, createSignal, type Accessor } from 'solid-js'
import {
  DEBOUNCE_MS_MIN,
  MORSE_WORD_GAP_MARGIN_MS,
  type Settings,
  type SettingsSection,
} from './lib/settings'
import { HAPTIC_STRENGTHS, SCAN_SIGNAL_MODES } from './lib/feedback'
import { effectiveDashMs } from './lib/morse'
import type { MasumelDoc } from 'masumel'
import type { DraftStore } from 'masumel/editor'
import { rejectedPanelsNotice } from './lib/panelTree'
import { detectLocale, formatNumber, locale as localeSignal, t, tx, type Locale } from './lib/i18n'
import {
  APP_RELEASE_DATE,
  AUTHOR_SITE_URL,
  FEEDBACK_BBS_URL,
  FONT_LICENSE_URL,
  USER_GUIDE_URL,
} from './lib/appInfo'
import type { WakeLockStatus } from './lib/wakeLock'
import type { OfflineReadyStatus } from './lib/offlineReady'
import type { BehaviorNoteMap } from './lib/guidance'
import type { InputTestState, PointerTestState } from './lib/inputTest'
import { isCaregiverTabNavKey } from './lib/inputDispatch'
import PanelsTab from './PanelsTab'
import { DataSection } from './DataSection'
import RangeField from './RangeField'
import ChoiceField from './ChoiceField'
import InstallSection from './InstallSection'
import IdleRing from './IdleRing'
import CaregiverInputTestPanel from './CaregiverInputTestPanel'

/** 介助者メニューのカテゴリタブ(Issue #31)。重要なものほど左、関係の近いものは隣(Issue #140)。矢印キーの移動順もこの並び */
const CAREGIVER_TABS = [
  { id: 'status', label: '使用準備' },
  { id: 'scan', label: '選び方' },
  { id: 'feedback', label: '音と振動' },
  { id: 'display', label: '表示' },
  { id: 'panels', label: 'パネル' },
  { id: 'input', label: 'モールス' },
  { id: 'inputtest', label: '入力テスト' },
  { id: 'backup', label: '設定の保存' },
  { id: 'credits', label: 'クレジット' },
  { id: 'about', label: 'このアプリ' },
] as const
export type CaregiverTabId = (typeof CAREGIVER_TABS)[number]['id']

const VOICE_LABELS: Record<Settings['voiceMode'], string> = {
  off: '読まない',
  tone: '効果音だけ',
  short: '短く読む',
  full: '全部読む',
}

const VOICE_MODES: Settings['voiceMode'][] = ['off', 'tone', 'short', 'full']

// Issue #5: 画面スリープ防止(Wake Lock)の状態を介助者メニューに表示する文言。
// 'active' 以外は本人の入力が届かなくなる恐れがあるため、端末側の自動ロック解除を促す。
export const WAKE_LOCK_LABELS: Record<WakeLockStatus, string> = {
  active: '画面を消さない設定: できています',
  unsupported:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
  error:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
  released:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
}

// PR #11 レビュー対応(should-1): オフラインで動く準備(Service Worker がこのページを
// 制御しているか)を Wake Lock と同じ扱いで介助者メニューに表示する。

export const OFFLINE_READY_LABELS: Record<OfflineReadyStatus, string> = {
  ready: '通信なしで使える準備: できています',
  'not-ready':
    '通信なしで使える準備: できていません — 通信できる場所で、このページを開き直してください。',
}

const HAPTIC_STRENGTH_LABELS: Record<Settings['hapticsStrength'], string> = {
  light: '弱',
  standard: '標準',
  strong: '強',
}

const SCAN_SIGNAL_LABELS: Record<Settings['scanSignalMode'], string> = {
  sound: '音で知らせる',
  both: '音と振動で知らせる',
  vibration: '音の代わりに振動で知らせる',
  off: '知らせない',
}

const FONT_SIZE_LABELS: Record<Settings['fontSize'], string> = {
  standard: '標準',
  large: '大',
  xlarge: '特大',
}

const FONT_SIZES: Settings['fontSize'][] = ['standard', 'large', 'xlarge']

const THEME_LABELS: Record<Settings['theme'], string> = {
  light: '明るい',
  dark: '暗い',
  auto: '端末の設定に合わせる',
}

const ACTIVATE_ON_LABELS: Record<Settings['activateOn'], string> = {
  press: '押した瞬間',
  release: '離した瞬間',
}

const ACTIVATE_ONS: Settings['activateOn'][] = ['press', 'release']

const PRESS_MODE_LABELS: Record<Settings['pressMode'], string> = {
  tile: '押した場所のパネルを選ぶ',
  anywhere: 'どこを押しても黄色を選ぶ',
}

const PRESS_MODES: Settings['pressMode'][] = ['tile', 'anywhere']

const THEMES: Settings['theme'][] = ['light', 'dark', 'auto']

/** 選択肢のラベル集を現在の言語に訳したもの(Issue #208)。元の Record は日本語の正本 */
const locLabels = <K extends string>(labels: Record<K, string>): Record<K, string> =>
  Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, tx(v as string)])) as Record<
    K,
    string
  >

const LOCALE_OPTIONS: Locale[] = ['ja', 'en']
const LOCALE_LABELS: Record<Locale, string> = { ja: '日本語', en: 'English' }

/** 語の区切りのスライダーで選べる下限。文字の確定より余白ぶん長い値を、100ms の目盛りへ切り上げる */
const wordGapFloor = (letterGapMs: number) =>
  Math.max(1500, Math.ceil((letterGapMs + MORSE_WORD_GAP_MARGIN_MS) / 100) * 100)

export interface CaregiverMenuProps {
  settings: Accessor<Settings>
  updateSettings: (patch: Partial<Settings>) => void
  resetSection: (section: SettingsSection) => void
  replaceSettings: (next: Settings) => boolean
  /** 表示言語のパネル定義(Issue #239 段 2。保存したものか標準ツリー) */
  panelTree: Accessor<MasumelDoc>
  /** 言語ごとの今のパネル定義(「パネル」タブで、読み込むファイルと比べる。Issue #239 段 9) */
  panelTreeFor: (loc: Locale) => MasumelDoc
  /** 読み込んだパネル定義で、loc の言語を置き換える(その言語の確定していない変更は捨てる) */
  importPanels: (loc: Locale, doc: MasumelDoc) => boolean
  /** loc の言語に、確定していない変更があるか */
  hasPanelDraft: (loc: Locale) => boolean
  /** その言語のパネル定義を保存して反映する。doc が null なら標準ツリーに戻す。保存できなければ false */
  replacePanels: (loc: Locale, doc: MasumelDoc | null) => boolean
  /** 「パネル」タブの編集画面の、保存していない変更の置き場(Issue #239 段 5。メニューを閉じても残す) */
  panelDraft: DraftStore
  /** 本人の登録で、保存していない変更を捨てたときの知らせ(無ければ null) */
  droppedDraftNote: () => string | null
  onDismissDroppedDraft: () => void
  /** 保存した値が検査を通らず、標準ツリーで開いている言語(「使用準備」と「データ」タブに注意を出す) */
  rejectedPanels?: Accessor<readonly Locale[]>
  behaviorNotes: Accessor<BehaviorNoteMap>
  wakeLockStatus: Accessor<WakeLockStatus>
  offlineReadyStatus: Accessor<OfflineReadyStatus>
  usageCount: Accessor<number | null>
  photo: Accessor<string | null>
  photoStatus: Accessor<string>
  onPhotoFile: (file: File | undefined) => void
  onRemovePhoto: () => void
  /** 表示タブの初期化(設定のリセットと写真の削除をまとめて行う) */
  onResetDisplayTab: () => void
  inputTest: Accessor<InputTestState>
  pointerTest: Accessor<PointerTestState>
  onClearInputTest: () => void
  caregiverTab: Accessor<CaregiverTabId>
  /** タブの選択(App 側で入力テストの初期化をしてから選択する) */
  onSelectTab: (id: CaregiverTabId) => void
  /** タブ移動のキーコードを入力の振り分け側へ知らせる(その押下を入力テストに記録しないため) */
  onTabNavKey: (code: string) => void
  caregiverIdleProgress: () => number
  viewportSize: Accessor<{ width: number; height: number }>
  onClose: () => void
}

export default function CaregiverMenu(props: CaregiverMenuProps) {
  let photoInputEl: HTMLInputElement | undefined
  // ARIA tablist: フォーカスを動かすと同時に選択する(自動アクティベーション)
  const onCaregiverTabKeyDown = (event: KeyboardEvent) => {
    if (!isCaregiverTabNavKey(event)) return
    if (props.caregiverTab() === 'inputtest') return // 入力テストでは矢印も記録する(window の keydown 側)
    const last = CAREGIVER_TABS.length - 1
    const current = CAREGIVER_TABS.findIndex((tab) => tab.id === props.caregiverTab())
    let next = current
    if (event.key === 'ArrowRight') next = current >= last ? 0 : current + 1
    else if (event.key === 'ArrowLeft') next = current <= 0 ? last : current - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    event.preventDefault()
    props.onTabNavKey(event.code)
    selectTab(CAREGIVER_TABS[next].id)
    // フォーカスによるブラウザ任せのスクロールはさせず、見える位置への移動は revealSelectedTab だけが行う
    document
      .getElementById(`caregiver-tab-${CAREGIVER_TABS[next].id}`)
      ?.focus({ preventScroll: true })
  }

  // Issue #111: タブ列が横に続くとき、続きがある側の矢印だけを出す
  let tablistEl: HTMLDivElement | undefined
  const [tabScroll, setTabScroll] = createSignal({ left: false, right: false })
  const updateTabScroll = () => {
    const el = tablistEl
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    // 端数(DPR・小数スクロール)で矢印が残らないよう 2px の余裕を見る
    setTabScroll({ left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 })
  }
  /** タブ列の表示範囲を、選択中のタブ全体が入る位置へ動かす */
  const scrollSelectedTabIntoList = () => {
    const el = tablistEl
    const tab = el?.querySelector('[aria-selected="true"]')
    if (!el || !tab) return
    const list = el.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    // 端数で 1px 欠けないよう、外側へ切り上げて動かす
    if (box.left < list.left) el.scrollLeft -= Math.ceil(list.left - box.left)
    else if (box.right > list.right) el.scrollLeft += Math.ceil(box.right - list.right)
  }
  /**
   * 選択中のタブを全部見せる。矢印は出入りするとタブ列の幅が変わる(出た矢印の分だけ右端が欠ける)ので、
   * 矢印の出し分けを反映してからもう一度合わせる。矢印は左右の 2 つなので、3 回で落ち着く。
   * 矢印で表示範囲を動かす操作からは呼ばない(呼ぶと選択中のタブへ引き戻される)
   */
  const revealSelectedTab = () => {
    for (let pass = 0; pass < 3; pass += 1) {
      scrollSelectedTabIntoList()
      updateTabScroll()
    }
  }
  /** タブを選ぶ。選択済みのタブ(矢印で一部だけ見えている状態)を押したときも全部見せる。
   * 入力テストを離れたときの初期化は App 側(props.onSelectTab)が行う */
  const selectTab = (id: CaregiverTabId) => {
    props.onSelectTab(id)
    revealSelectedTab()
  }
  const scrollCaregiverTabs = (direction: -1 | 1) => {
    const el = tablistEl
    if (!el) return
    const left = el.scrollLeft + direction * Math.max(120, el.clientWidth * 0.7)
    if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior: 'smooth' })
    else el.scrollLeft = left
    updateTabScroll()
  }
  createEffect(() => {
    props.viewportSize() // 画面の大きさ・向きが変わると、タブ列の幅が変わる
    // 開いた直後は DOM がまだ無いので、描画の後に合わせる
    queueMicrotask(revealSelectedTab)
  })

  return (
    <div class="caregiver-overlay" data-caregiver-control>
      <div class="caregiver-panel">
        <div class="caregiver-header">
          <div class="caregiver-header-grid">
            <h2>{t('介助者メニュー')}</h2>
            <button
              type="button"
              class="caregiver-action caregiver-close"
              onClick={() => props.onClose()}
            >
              {t('閉じる')}
            </button>
          </div>
        </div>

        {/* Issue #111: タブが横に続くときは、続きがある側にだけ矢印を出す。タップで表示範囲を動かす */}
        <div class="caregiver-tabs">
          <button
            type="button"
            class="caregiver-tab-scroll"
            aria-label={t('前のタブを表示')}
            hidden={!tabScroll().left}
            onClick={() => scrollCaregiverTabs(-1)}
          >
            <svg viewBox="0 0 20 24" aria-hidden="true">
              <path d="M15 3 L5 12 L15 21" />
            </svg>
          </button>
          <div
            class="caregiver-tablist"
            role="tablist"
            aria-label={t('設定カテゴリ')}
            ref={(el) => {
              tablistEl = el
            }}
            onScroll={updateTabScroll}
          >
            <For each={CAREGIVER_TABS}>
              {(tab) => (
                <button
                  type="button"
                  role="tab"
                  class="caregiver-tab"
                  id={`caregiver-tab-${tab.id}`}
                  aria-selected={props.caregiverTab() === tab.id}
                  aria-controls="caregiver-tabpanel"
                  tabindex={props.caregiverTab() === tab.id ? 0 : -1}
                  classList={{ active: props.caregiverTab() === tab.id }}
                  onClick={() => selectTab(tab.id)}
                  onKeyDown={onCaregiverTabKeyDown}
                >
                  {tx(tab.label)}
                </button>
              )}
            </For>
          </div>
          <button
            type="button"
            class="caregiver-tab-scroll"
            aria-label={t('次のタブを表示')}
            hidden={!tabScroll().right}
            onClick={() => scrollCaregiverTabs(1)}
          >
            <svg viewBox="0 0 20 24" aria-hidden="true">
              <path d="M5 3 L15 12 L5 21" />
            </svg>
          </button>
        </div>

        <Show when={props.caregiverTab() === 'status'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-status"
            tabindex="0"
          >
            {/* Issue #111: 状態の表示は、ボタンに見える囲みにしない。変えられる設定は無い。
                    このタブの操作はインストール(Issue #158)だけ */}
            <p class="caregiver-lead">
              {t('この端末で使う準備ができているかを表示します。ここで変える設定はありません。')}
            </p>
            <StatusRow
              label={tx(WAKE_LOCK_LABELS[props.wakeLockStatus()])}
              ok={props.wakeLockStatus() === 'active'}
            />
            <StatusRow
              label={tx(OFFLINE_READY_LABELS[props.offlineReadyStatus()])}
              ok={props.offlineReadyStatus() === 'ready'}
            />
            {/* Issue #239 段 2: 保存したパネル定義が検査を通らないときは、直すまで出し続ける */}
            <Show when={(props.rejectedPanels?.() ?? []).length > 0}>
              <StatusRow label={rejectedPanelsNotice(props.rejectedPanels?.() ?? [])} ok={false} />
            </Show>
            <InstallSection />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'scan'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-scan"
            tabindex="0"
          >
            <RangeField
              name={t('枠が移る間隔')}
              min={500}
              max={5000}
              step={100}
              value={props.settings().intervalMs}
              onValue={(intervalMs) => props.updateSettings({ intervalMs })}
            >
              {t('枠が移る間隔: {value} 秒', {
                value: (props.settings().intervalMs / 1000).toFixed(1),
              })}
            </RangeField>

            {/* 倍率は 1/3 刻み（既定 4/3 を丸めずに選べる）。値は整数（3倍した値）で扱う */}
            <RangeField
              name={t('最初のパネルの長さ')}
              min={3}
              max={15}
              step={1}
              value={Math.round(props.settings().headHoldMultiplier * 3)}
              onValue={(thirds) => props.updateSettings({ headHoldMultiplier: thirds / 3 })}
            >
              {t('最初のパネルの長さ: 間隔の {times} 倍で、約 {value} 秒', {
                times: Number(props.settings().headHoldMultiplier.toFixed(1)),
                value: (
                  (props.settings().intervalMs * props.settings().headHoldMultiplier) /
                  1000
                ).toFixed(1),
              })}
            </RangeField>

            <div class="caregiver-item">
              <RangeField
                name={t('連打を数えない時間')}
                min={DEBOUNCE_MS_MIN}
                max={3000}
                step={100}
                value={props.settings().debounceMs}
                onValue={(debounceMs) => props.updateSettings({ debounceMs })}
              >
                {t('連打を数えない時間: {value} 秒', {
                  value: (props.settings().debounceMs / 1000).toFixed(1),
                })}
              </RangeField>
              <Show when={props.behaviorNotes().debounce}>
                {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
              </Show>
            </div>

            <div class="caregiver-item">
              <RangeField
                name={t('押したと数える長さ')}
                min={0}
                max={2000}
                step={100}
                value={props.settings().minHoldMs}
                onValue={(minHoldMs) => props.updateSettings({ minHoldMs })}
              >
                {t('押したと数える長さ: {value} 秒', {
                  value: (props.settings().minHoldMs / 1000).toFixed(1),
                })}
              </RangeField>

              <ChoiceField
                label={t('決まるタイミング')}
                options={ACTIVATE_ONS}
                labels={locLabels(ACTIVATE_ON_LABELS)}
                value={props.settings().activateOn}
                onSelect={(activateOn) => props.updateSettings({ activateOn })}
              />
              <Show when={props.behaviorNotes().hold}>
                {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
              </Show>
            </div>

            <div class="caregiver-item">
              <ChoiceField
                label={t('画面を押したとき')}
                layout="stack"
                options={PRESS_MODES}
                labels={locLabels(PRESS_MODE_LABELS)}
                value={props.settings().pressMode}
                onSelect={(pressMode) => props.updateSettings({ pressMode })}
              />
              <p class="caregiver-hint">
                {t(
                  'マウス・ペンは、どのボタンでも押したことになります。「どこを押しても黄色を選ぶ」では、パネルの上を押しても黄色を選びます。介助者用・前へ・次へ・パンくずのボタンは別で、押した場所の操作をします。',
                )}
              </p>
            </div>

            <div class="caregiver-item">
              <label class="caregiver-field caregiver-checkbox">
                <input
                  type="checkbox"
                  checked={props.settings().auditoryScan}
                  onChange={(event) =>
                    props.updateSettings({ auditoryScan: event.currentTarget.checked })
                  }
                />
                <span>{t('枠が移るたびに読み上げる')}</span>
              </label>
              <p class="caregiver-hint">
                {t('黄色の枠が次のパネルへ移るたびに、そのパネルの名前を読み上げます。')}
              </p>
              <Show when={props.behaviorNotes().speech}>
                {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
              </Show>
            </div>

            <TabReset
              tabLabel={t('選び方')}
              targets={t(
                '枠が移る間隔・最初のパネルの長さ・連打を数えない時間・押したと数える長さ・決まるタイミング・画面を押したとき・枠が移るたびに読み上げる',
              )}
              onReset={() => props.resetSection('scan')}
            />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'input'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-input"
            tabindex="0"
          >
            <div class="caregiver-item">
              <label class="caregiver-field caregiver-checkbox">
                <input
                  type="checkbox"
                  checked={props.settings().morseEnabled}
                  onChange={(event) =>
                    props.updateSettings({ morseEnabled: event.currentTarget.checked })
                  }
                />
                <span>{t('モールス入力を使う')}</span>
              </label>
              <p class="caregiver-hint">
                {t('短く押す・長く押すの組み合わせで、文字を伝える方法です。')}
              </p>
              <p class="caregiver-hint">
                {t(
                  '押すことと離すことを同時に送るシャッターでは、長押しが使えず、緊急のSOSも出せません。',
                )}
              </p>
            </div>

            <Show when={props.settings().morseEnabled}>
              <div class="caregiver-sub">
                <RangeField
                  name={t('長押しの境目')}
                  min={150}
                  max={1500}
                  step={50}
                  value={props.settings().morseDashMs}
                  onValue={(morseDashMs) => props.updateSettings({ morseDashMs })}
                >
                  {t('長押しの境目: {value} 秒', {
                    value: (props.settings().morseDashMs / 1000).toFixed(1),
                  })}
                </RangeField>
                <Show
                  when={
                    effectiveDashMs(props.settings().morseDashMs, props.settings().minHoldMs) >
                    props.settings().morseDashMs
                  }
                >
                  <p class="caregiver-hint">
                    {t('押したと数える長さが設定されているため、実際は {value} 秒です。', {
                      value: (
                        effectiveDashMs(props.settings().morseDashMs, props.settings().minHoldMs) /
                        1000
                      ).toFixed(1),
                    })}
                  </p>
                </Show>
                <RangeField
                  name={t('文字が決まるまでの間隔')}
                  min={500}
                  max={3000}
                  step={100}
                  value={props.settings().morseLetterGapMs}
                  onValue={(letterGap) =>
                    // 語の区切りは文字の確定より常に長くする。足りなければ一緒に延ばす
                    props.updateSettings({
                      morseLetterGapMs: letterGap,
                      morseWordGapMs: Math.max(
                        props.settings().morseWordGapMs,
                        letterGap + MORSE_WORD_GAP_MARGIN_MS,
                      ),
                    })
                  }
                >
                  {t('文字が決まるまでの間隔: {value} 秒', {
                    value: (props.settings().morseLetterGapMs / 1000).toFixed(1),
                  })}
                </RangeField>
                <RangeField
                  name={t('語の区切りまでの間隔')}
                  min={1500}
                  max={8000}
                  step={100}
                  floor={wordGapFloor(props.settings().morseLetterGapMs)}
                  value={props.settings().morseWordGapMs}
                  onValue={(morseWordGapMs) => props.updateSettings({ morseWordGapMs })}
                >
                  {t('語の区切りまでの間隔: {value} 秒', {
                    value: (props.settings().morseWordGapMs / 1000).toFixed(1),
                  })}
                </RangeField>
              </div>
            </Show>

            <TabReset
              tabLabel={t('モールス')}
              targets={t(
                'モールス入力・長押しの境目・文字が決まるまでの間隔・語の区切りまでの間隔',
              )}
              onReset={() => props.resetSection('input')}
            />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'inputtest'}>
          <CaregiverInputTestPanel
            state={props.inputTest()}
            pointerState={props.pointerTest()}
            onClear={props.onClearInputTest}
          />
        </Show>

        <Show when={props.caregiverTab() === 'feedback'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-feedback"
            tabindex="0"
          >
            <div class="caregiver-group">
              <h3 class="caregiver-group-title">{t('声で知らせる')}</h3>
              <ChoiceField
                label={t('音声モード')}
                options={VOICE_MODES}
                labels={locLabels(VOICE_LABELS)}
                value={props.settings().voiceMode}
                onSelect={(voiceMode) => props.updateSettings({ voiceMode })}
              />
            </div>

            <div class="caregiver-group">
              <h3 class="caregiver-group-title">{t('振動で知らせる')}</h3>
              <div class="caregiver-item">
                <label class="caregiver-field caregiver-checkbox">
                  <input
                    type="checkbox"
                    checked={props.settings().hapticsEnabled}
                    onChange={(event) =>
                      props.updateSettings({ hapticsEnabled: event.currentTarget.checked })
                    }
                  />
                  <span>{t('振動を使う')}</span>
                </label>
                <p class="caregiver-hint">
                  {t(
                    '緊急のときと、下の「枠が移るときの知らせ方」で振動を選んだときに振動します。はい・いいえなど、自分で選んだ操作では振動しません。',
                  )}
                </p>
              </div>

              <Show when={props.settings().hapticsEnabled}>
                <div class="caregiver-sub">
                  <ChoiceField
                    label={t('振動の強さ')}
                    options={HAPTIC_STRENGTHS}
                    labels={locLabels(HAPTIC_STRENGTH_LABELS)}
                    value={props.settings().hapticsStrength}
                    onSelect={(hapticsStrength) => props.updateSettings({ hapticsStrength })}
                  />
                </div>
              </Show>
            </div>

            <div class="caregiver-group">
              <h3 class="caregiver-group-title">{t('知らせ方')}</h3>
              <ChoiceField
                label={t('枠が移るときの知らせ方')}
                layout="stack"
                options={SCAN_SIGNAL_MODES}
                labels={locLabels(SCAN_SIGNAL_LABELS)}
                value={props.settings().scanSignalMode}
                onSelect={(scanSignalMode) => props.updateSettings({ scanSignalMode })}
              />
              <p class="caregiver-hint">
                {t(
                  '黄色い枠が次のパネルへ移るたびに、短い合図を出します。ふだんは音で知らせます。音が聞こえにくいときは『音の代わりに振動で知らせる』を選んでください。緊急のときは、どの選び方でも音は鳴らず、振動で知らせます。ただし『振動を使う』を切っているときは、緊急でも振動しません。',
                )}
              </p>
            </div>

            <TabReset
              tabLabel={t('音と振動')}
              targets={t('音声モード・振動を使う・振動の強さ・枠が移るときの知らせ方')}
              onReset={() => props.resetSection('feedback')}
            />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'display'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-display"
            tabindex="0"
          >
            <div class="caregiver-item">
              <ChoiceField
                label={t('言語')}
                options={LOCALE_OPTIONS}
                labels={LOCALE_LABELS}
                value={props.settings().locale ?? detectLocale()}
                onSelect={(locale) => props.updateSettings({ locale })}
              />
            </div>

            <div class="caregiver-item">
              <ChoiceField
                label={t('パネルの文字サイズ')}
                options={FONT_SIZES}
                labels={locLabels(FONT_SIZE_LABELS)}
                value={props.settings().fontSize}
                onSelect={(fontSize) => props.updateSettings({ fontSize })}
              />
              {/* Issue #111: 文字サイズも明るさと同じくその場で分かるよう、本人画面のタイルと同じ式で描くサンプル */}
              <div
                class="font-size-sample"
                role="img"
                aria-label={t('パネルの文字サイズのサンプル')}
              >
                <span class="tile-label">{t('はい')}</span>
              </div>
            </div>

            <ChoiceField
              label={t('明るさ')}
              options={THEMES}
              labels={locLabels(THEME_LABELS)}
              columns="content"
              value={props.settings().theme}
              onSelect={(theme) => props.updateSettings({ theme })}
            />

            <label class="caregiver-field caregiver-checkbox">
              <input
                type="checkbox"
                checked={props.settings().highContrast}
                onChange={(event) =>
                  props.updateSettings({ highContrast: event.currentTarget.checked })
                }
              />
              <span>{t('色をはっきりさせる')}</span>
            </label>

            <div class="caregiver-item">
              <div class="caregiver-field">
                <span>{t('好きな画像')}</span>
                <div class="phrase-actions">
                  <button
                    type="button"
                    class="caregiver-action"
                    onClick={() => photoInputEl?.click()}
                  >
                    {props.photo() ? t('画像を変える') : t('画像を選ぶ')}
                  </button>
                  <Show when={props.photo()}>
                    <button type="button" class="caregiver-action" onClick={props.onRemovePhoto}>
                      {t('画像を消す')}
                    </button>
                  </Show>
                </div>
              </div>
              <input
                type="file"
                accept="image/*"
                class="photo-input"
                hidden
                ref={(el) => {
                  photoInputEl = el
                }}
                onChange={(event) => {
                  const input = event.currentTarget
                  props.onPhotoFile(input.files?.[0])
                  // 同じファイルを選び直しても change が出るようにする
                  input.value = ''
                }}
              />
              <Show when={props.photo()}>
                {(src) => <img class="photo-preview" src={src()} alt={t('いまの画像')} />}
              </Show>
              <p class="caregiver-hint">
                {t(
                  'いつも使う画面の上の案内欄に、「介助者用」ボタンの左へ壁紙のように敷かれます。左側は透けて消え、枠に合わせて切り抜かれます。画像はこの端末の中だけに保存します。外へは送りません。設定の書き出しには含まれません。',
                )}
              </p>
              <Show when={props.photoStatus()}>
                <p class="caregiver-status" role="status">
                  <span class="caregiver-status-text">{props.photoStatus()}</span>
                </p>
              </Show>
            </div>

            <TabReset
              tabLabel={t('表示')}
              targets={t('言語・パネルの文字サイズ・明るさ・色をはっきりさせる・好きな画像')}
              onReset={props.onResetDisplayTab}
            />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'panels'}>
          <div
            class="caregiver-tabpanel caregiver-tabpanel-panels"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-panels"
            tabindex="0"
          >
            {/* Issue #239 段 5: 両アプリで共通の編集画面。「標準に戻す」は画面ごとと全部の画面の 2 つで、
                編集画面の中にある(このタブには、タブごとの「初期値に戻す」を置かない) */}
            <PanelsTab
              tree={props.panelTree()}
              locale={localeSignal()}
              save={(doc) => props.replacePanels(localeSignal(), doc)}
              treeFor={props.panelTreeFor}
              applyPanels={props.importPanels}
              hasDraft={props.hasPanelDraft}
              rejected={props.rejectedPanels?.() ?? []}
              draft={props.panelDraft}
              droppedNote={props.droppedDraftNote()}
              onDismissDropped={props.onDismissDroppedDraft}
            />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'backup'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-backup"
            tabindex="0"
          >
            <DataSection settings={props.settings()} applySettings={props.replaceSettings} />
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'credits'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-credits"
            tabindex="0"
          >
            {/* Issue #191: フォントのライセンスなどクレジット類を置く、「このアプリ」から分けた専用タブ。オフラインでも開ける */}
            <dl class="app-info">
              <div>
                <dt>
                  <a href={FONT_LICENSE_URL} target="_blank" rel="noopener noreferrer">
                    {t('フォントのライセンス')}
                  </a>
                </dt>
                <dd>{t('画面に使っているフォントのライセンスを開きます。')}</dd>
              </div>
            </dl>
          </div>
        </Show>

        <Show when={props.caregiverTab() === 'about'}>
          <div
            class="caregiver-tabpanel"
            role="tabpanel"
            id="caregiver-tabpanel"
            aria-labelledby="caregiver-tab-about"
            tabindex="0"
          >
            {/* Issue #118・#149: 利用ガイド・掲示板・作者サイト・利用回数・バージョン(フォントのライセンスは「クレジット」タブ)。
                    使い方の本文は置かず、利用ガイドへのリンクだけにする。外部リンクはオフラインでは開けないだけで、
                    伝達機能には影響しない */}
            {/* Issue #191: 各項目は「見出し + 一段インデントした説明文」の縦並び(枠・背景・右寄せなし) */}
            <dl class="app-info">
              <div>
                <dt>
                  <a href={USER_GUIDE_URL} target="_blank" rel="noopener noreferrer">
                    {t('利用ガイド')}
                  </a>
                </dt>
                <dd>{t('使い方を説明したページを開きます。')}</dd>
              </div>
              <div>
                <dt>
                  <a href={FEEDBACK_BBS_URL} target="_blank" rel="noopener noreferrer">
                    {t('ご意見・ご感想の掲示板')}
                  </a>
                </dt>
                <dd>{t('ご意見やご感想を書き込める掲示板を開きます。')}</dd>
              </div>
              <div>
                <dt>
                  <a href={AUTHOR_SITE_URL} target="_blank" rel="noopener noreferrer">
                    {t('作者サイト')}
                  </a>
                </dt>
                <dd>{t('作者の公式サイトを開きます。')}</dd>
              </div>
              <div class="app-facts-start">
                <dt>{t('利用回数')}</dt>
                <dd class="app-usage-count">
                  {props.usageCount() === null
                    ? t('取得できませんでした')
                    : t('{count} 回', { count: formatNumber(props.usageCount() ?? 0) })}
                </dd>
              </div>
              <div>
                <dt>{t('バージョン')}</dt>
                <dd class="app-version">{APP_RELEASE_DATE}</dd>
              </div>
            </dl>
          </div>
        </Show>
        {/* Issue #139: 自動で閉じるまでの円。パネルの中なので、ここのタップでも数え直す */}
        <IdleRing
          progress={props.caregiverIdleProgress}
          caption={
            localeSignal() === 'en'
              ? ['If nothing is pressed', 'for 60 seconds,', 'it goes back home.']
              : ['操作しないまま', '60秒たつと、', 'ホームに戻ります。']
          }
        />
      </div>
    </div>
  )
}

/** 介助者メニュー「使用準備」の1行。操作できない状態表示なので、ボタンに見える囲みにしない(Issue #111) */
function StatusRow(props: { label: string; ok: boolean }) {
  // 「項目: 値 — 必要な対応」を、状態と対応に分けて出す
  const parts = () => props.label.split(' — ')
  return (
    <p class="caregiver-status" classList={{ warn: !props.ok }}>
      <span class="caregiver-status-mark" aria-hidden="true">
        {props.ok ? '✓' : '!'}
      </span>
      <span class="caregiver-status-text">
        <span>{parts()[0]}</span>
        <Show when={parts()[1]}>
          <span class="caregiver-status-todo">{parts()[1]}</span>
        </Show>
      </span>
    </p>
  )
}

/**
 * タブごとの「初期値に戻す」(Issue #117)。2 回押しで実行する。1 回目は、どのタブの何が戻るかを表示するだけ。
 * タブ切替・メニューを閉じるとこのコンポーネントごと消えるので、確認状態も解除される。
 */
function TabReset(props: {
  tabLabel: string
  targets: string
  /** 戻す。保存できなかったら false を返す(failure の文を出す) */
  onReset: () => boolean | void
  /** 保存できなかったときの文 */
  failure?: string
}) {
  const [armed, setArmed] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const press = () => {
    if (!armed()) {
      setDone(false)
      setFailed(false)
      setArmed(true)
      return
    }
    setArmed(false)
    if (props.onReset() === false) {
      setFailed(true)
      return
    }
    setDone(true)
  }
  return (
    <div class="caregiver-reset">
      <Show when={armed()}>
        <p class="caregiver-status warn" role="status">
          <span class="caregiver-status-text">
            {t(
              '「{tab}」タブの設定が初期値に戻ります。対象は{targets}です。元に戻せません。ほかのタブの設定は変わりません。よければもう一度押してください。',
              {
                tab: props.tabLabel,
                targets: props.targets,
              },
            )}
          </span>
        </p>
      </Show>
      <Show when={done()}>
        <p class="caregiver-status" role="status">
          <span class="caregiver-status-text">
            {t('「{tab}」タブの設定を初期値に戻しました。', { tab: props.tabLabel })}
          </span>
        </p>
      </Show>
      <Show when={failed()}>
        <p class="caregiver-status warn caregiver-reset-failed" role="status">
          <span class="caregiver-status-text">{props.failure}</span>
        </p>
      </Show>
      <div class="phrase-actions">
        <Show when={armed()}>
          <button
            type="button"
            class="caregiver-action caregiver-reset-cancel"
            onClick={() => setArmed(false)}
          >
            {t('やめる')}
          </button>
        </Show>
        <button type="button" class="caregiver-action caregiver-reset-button" onClick={press}>
          {armed()
            ? t('もう一度押すと初期値に戻す')
            : t('「{tab}」タブの設定を初期値に戻す', { tab: props.tabLabel })}
        </button>
      </div>
    </div>
  )
}
