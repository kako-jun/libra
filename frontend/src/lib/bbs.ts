// 掲示板を読む(#239 段 7)・書く(#239 段 8。設計 §4.5)。板は esuna と共通の Nostalgic BBS。
// 読み込み・書き込みと読み上げの整形は、両アプリで共通の masumel の部品(readBbs・postBbs・speakableBbsText)を使う。
// ここでは、libra の画面に出す状態(BbsView)と、投稿のパネルの文と、書いた結果を本人に伝える文を作る。
// 通信の失敗も、板がまだ無いことも、例外にしない。緊急・伝達・スキャンには触らない(requirements.md §8)。

import {
  postBbs,
  readBbs,
  speakableBbsText,
  type BbsBoard,
  type BbsPost,
  type BbsPostResult,
} from 'masumel'
import { t, type Locale } from './i18n'

/**
 * 投稿を読む画面に出す投稿の数(戻る・緊急・投稿 4 つ・定型文から書く・読み直す で 8 マス)。
 * #239 段 8 で、定型文から書く のマスを作るため 5 から 4 にした(読み直す の位置と時間は変わらない)
 */
export const BBS_POST_SLOTS = 4

/** 読むのを待つ時間(ミリ秒)。利用回数の取得(appInfo.ts)と同じ 8 秒 */
export const BBS_TIMEOUT_MS = 8000

/** 投稿のパネルに出す本文の長さの上限(字)。それより長い本文は切って「…」を付ける(読み上げは全文) */
export const BBS_LABEL_MAX = 48

/**
 * 投稿を読む画面の状態。loading は読み込み中、ok は読めた(投稿が 0 のこともある)、
 * missing は板がまだ無い、failed は読めなかった(つながらない・時間切れ・形が違う)
 */
export type BbsView =
  | { status: 'loading' }
  | { status: 'ok'; posts: BbsPost[] }
  | { status: 'missing' }
  | { status: 'failed' }

/**
 * 板の新しい投稿を読む。例外は投げない。呼んだ側が止めた(画面を離れた)ときは null
 * (止めた後の結果で画面を描き直さないため)
 */
export async function loadBbs(
  board: BbsBoard,
  signal?: AbortSignal,
  doFetch?: typeof fetch,
): Promise<BbsView | null> {
  try {
    const result = await readBbs(board.id, {
      limit: BBS_POST_SLOTS,
      timeoutMs: BBS_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
      ...(doFetch ? { fetch: doFetch } : {}),
    })
    if (result.status === 'ok')
      return { status: 'ok', posts: result.posts.slice(0, BBS_POST_SLOTS) }
    if (result.status === 'missing') return { status: 'missing' }
    return result.reason === 'aborted' ? null : { status: 'failed' }
  } catch {
    return signal?.aborted ? null : { status: 'failed' }
  }
}

/** 投稿のパネルに出す文。改行と続く空白を 1 つの空白にし、長ければ切って「…」を付ける */
export function bbsPostLabel(message: string): string {
  const flat = message.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > BBS_LABEL_MAX ? `${chars.slice(0, BBS_LABEL_MAX).join('')}…` : flat
}

/** 投稿を押したときに読み上げる文(本文だけ。投稿者の名前と時刻は読まない。masumel の speakableBbsText) */
export function bbsPostSpeech(post: BbsPost, loc: Locale): string {
  return speakableBbsText(post.message, loc)
}

/** 投稿が無いとき・読めないときに、最初のマスに出す文(パネルの名前と、押したときに読む文) */
export function bbsStatusText(view: BbsView): { label: string; speech: string } | null {
  switch (view.status) {
    case 'loading':
      return { label: t('読み込んでいます'), speech: t('読み込んでいます。') }
    case 'missing':
      return { label: t('まだ投稿がありません'), speech: t('まだ投稿がありません。') }
    case 'failed':
      return {
        label: t('いまは読めません'),
        speech: t('いまは読めません。通信できるときに「読み直す」を選んでください。'),
      }
    case 'ok':
      return view.posts.length === 0
        ? { label: t('まだ投稿がありません'), speech: t('まだ投稿がありません。') }
        : null
  }
}

// ---- 書く(#239 段 8) ----

/** 書くのを待つ時間(ミリ秒)。読むのと同じ 8 秒 */
export const BBS_POST_TIMEOUT_MS = 8000

/**
 * 板に書く。例外は投げない(masumel の postBbs)。投稿者の名前は送らない(サーバーの既定の Anonymous。
 * 本名を板に出さないため)。1 回呼ぶと 1 回だけ送る
 */
export async function sendBbsPost(
  board: BbsBoard,
  text: string,
  doFetch?: typeof fetch,
): Promise<BbsPostResult> {
  try {
    return await postBbs(board.id, text, {
      timeoutMs: BBS_POST_TIMEOUT_MS,
      ...(doFetch ? { fetch: doFetch } : {}),
    })
  } catch {
    return { status: 'failed', reason: 'offline' }
  }
}

/** 書いた結果を本人に伝える文(画面の文の欄に出し、読み上げる)。止めた(aborted)ときは null */
export function bbsPostNote(result: BbsPostResult): string | null {
  if (result.status === 'ok') return t('書き込みました。')
  switch (result.reason) {
    case 'empty':
      return t('書く文がありません。')
    case 'tooLong':
      return t('文が長すぎます。420 字までにしてください。')
    case 'missing':
      return t('この板はまだありません。書き込めませんでした。')
    case 'rateLimited':
      return result.waitSeconds
        ? t(
            '続けては書き込めません。{seconds} 秒待ってから、もう一度「書き込む」を選んでください。',
            {
              seconds: result.waitSeconds,
            },
          )
        : t('続けては書き込めません。少し待ってから、もう一度「書き込む」を選んでください。')
    case 'timeout':
      return t('書き込めたか分かりません。掲示板を読んで確かめてから、もう一度書いてください。')
    case 'offline':
      return t('いまは書き込めません。通信できるときに、もう一度「書き込む」を選んでください。')
    case 'aborted':
      return null
    default:
      return t('いまは書き込めません。少し待ってから、もう一度「書き込む」を選んでください。')
  }
}

/** 最初に書く前に 1 回だけ読み上げる注意(設計 §5 の 5) */
export function bbsCautionText(): string {
  return t('病院名・病室・本名は書かないでください。')
}

/** 注意を読み上げたことを覚える保存キー(端末ごと。設定のキー libra とは別) */
export const BBS_CAUTION_STORAGE_KEY = 'libra:bbsCaution'

/** この端末で、注意をもう読み上げたか。localStorage が使えないときは false(もう一度読むほうが安全) */
export function bbsCautionHeard(): boolean {
  try {
    return window.localStorage.getItem(BBS_CAUTION_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** 注意を読み上げたことを覚える。保存できなくても例外にしない(次も読むだけ) */
export function markBbsCautionHeard(): void {
  try {
    window.localStorage.setItem(BBS_CAUTION_STORAGE_KEY, '1')
  } catch {
    // 保存できなければ、次に書くときにもう一度読む
  }
}
