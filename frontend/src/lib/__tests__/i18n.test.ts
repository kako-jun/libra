// Issue #208: 多言語化(辞書・言語の保存・フレーズの言語別編集・文字盤・モールス)の検査
import { afterEach, describe, expect, it } from 'vitest'
import { detectLocale, setLocale, speechLang, t, tx } from '../i18n'
import { letterRows, buildLettersMenu, buildLettersRowMenu, buildMenu } from '../menus'
import { decodeMorse } from '../morse'
import { phrasesFor } from '../phrases'
import {
  DEFAULT_SETTINGS,
  exportSettingsJson,
  normalizeSettings,
  parseBackup,
  phraseSetsForLocale,
  withPhraseSetsForLocale,
} from '../settings'

afterEach(() => {
  setLocale('ja')
})

describe('辞書と t()', () => {
  it('日本語では原文がそのまま返る', () => {
    setLocale('ja')
    expect(t('返事')).toBe('返事')
    expect(t('緊急です。来てください。')).toBe('緊急です。来てください。')
  })

  it('英語では §7 の推奨訳になる', () => {
    setLocale('en')
    expect(t('返事')).toBe('Reply')
    expect(t('その他')).toBe('More')
    expect(t('おむつを替えてほしい')).toBe('Change my pad')
    expect(t('もう一度')).toBe('Say mine again')
    expect(t('もう一度言って')).toBe('Say it again')
    expect(speechLang()).toBe('en-US')
  })

  it('プレースホルダを置換する', () => {
    setLocale('en')
    expect(t('{count} 回', { count: 3 })).toBe('3 times')
    setLocale('ja')
    expect(t('{count} 回', { count: 3 })).toBe('3 回')
  })

  it('辞書に無い文字列(tx)はそのまま返す(編集済みフレーズを翻訳しない)', () => {
    setLocale('en')
    expect(tx('介助者が書いた言葉')).toBe('介助者が書いた言葉')
  })
})

describe('言語の検出', () => {
  it('英語の端末では英語、それ以外は日本語', () => {
    expect(detectLocale({ language: 'en-US' })).toBe('en')
    expect(detectLocale({ language: 'en' })).toBe('en')
    expect(detectLocale({ language: 'ja-JP' })).toBe('ja')
    expect(detectLocale({ language: 'fr-FR' })).toBe('ja')
    expect(detectLocale({})).toBe('ja')
    expect(detectLocale({ language: '' })).toBe('ja')
  })
})

describe('設定の locale', () => {
  it('保存値が無ければ未設定(undefined)のまま = 後方互換', () => {
    expect(normalizeSettings({}).locale).toBeUndefined()
    expect(normalizeSettings({ locale: 'en' }).locale).toBe('en')
    expect(normalizeSettings({ locale: 'fr' }).locale).toBeUndefined()
  })

  it('書き出しに locale は含まれず、取り込みでも言語は変わらない', () => {
    const settings = { ...DEFAULT_SETTINGS, locale: 'en' as const }
    const json = exportSettingsJson(settings)
    expect(JSON.parse(json)).not.toHaveProperty('locale')
    const result = parseBackup(json, { ...DEFAULT_SETTINGS, locale: 'ja' as const })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.settings.locale).toBe('ja')
  })
})

describe('フレーズの言語別編集', () => {
  it('旧保存値の phrases は日本語の編集として扱われる', () => {
    const settings = normalizeSettings({
      phrases: { reply: [{ id: 'x', label: 'まって', text: 'まって。' }] },
    })
    expect(phraseSetsForLocale(settings, 'ja').reply).toHaveLength(1)
    expect(phraseSetsForLocale(settings, 'en')).toEqual({})
  })

  it('英語の編集は phrasesEn にだけ入り、日本語の編集を変えない', () => {
    const base = normalizeSettings({})
    const next = withPhraseSetsForLocale(base, 'en', {
      reply: [{ id: 'x', label: 'Hold on', text: 'Hold on.' }],
    })
    expect(next.phrases).toEqual({})
    expect(phraseSetsForLocale(next, 'en').reply?.[0].label).toBe('Hold on')
  })

  it('英語では既定フレーズが英語になり、日本語では従来どおり', () => {
    setLocale('en')
    expect(phrasesFor('reply').map((p) => p.label)).toEqual(['Wait', "I don't know"])
    setLocale('ja')
    expect(phrasesFor('reply').map((p) => p.label)).toEqual(['待って', 'わからない'])
  })

  it('英語のホームの項目ラベルが英語になる', () => {
    setLocale('en')
    const labels = buildMenu('home').map((i) => i.label)
    expect(labels.slice(0, 4)).toEqual(['Emergency', 'Say mine again', 'Yes', 'No'])
  })
})

describe('文字盤(英語)', () => {
  it('英語ではアルファベットの行になり、項目数の上限に収まる', () => {
    setLocale('en')
    const rows = letterRows()
    expect(rows.map((r) => r.name)).toEqual(['A-E', 'F-J', 'K-O', 'P-T', 'U-Z'])
    expect(rows.flatMap((r) => r.chars)).toHaveLength(26)
    // 行段階は専用 15 セル格子に収まる。文字段階は 8 項目以内
    expect(buildLettersMenu().length).toBeLessThanOrEqual(15)
    for (let i = 0; i < rows.length; i += 1) {
      expect(buildLettersRowMenu(i).length).toBeLessThanOrEqual(8)
    }
  })

  it('日本語では五十音のまま', () => {
    setLocale('ja')
    expect(letterRows()[0].name).toBe('あ行')
  })
})

describe('モールス(英語)', () => {
  it('英語では国際モールスで復号する', () => {
    setLocale('en')
    expect(decodeMorse('.-')).toBe('A')
    expect(decodeMorse('...')).toBe('S')
    expect(decodeMorse('---')).toBe('O')
  })

  it('日本語では和文モールスのまま', () => {
    setLocale('ja')
    expect(decodeMorse('.-')).toBe('い')
  })
})
