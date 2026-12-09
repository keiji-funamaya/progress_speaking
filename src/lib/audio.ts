/**
 * 録音形式の判定。
 *
 * 端末・ブラウザごとに MediaRecorder が出力できる形式が異なるため、
 * 対応している形式を選び、文字起こし API が判定できる拡張子を付けます。
 *
 *   Android (Chrome / Edge / Samsung Internet) / PC Chrome … audio/webm
 *   iPhone・iPad (Safari / iOS 版 Chrome)                   … audio/mp4
 *   Firefox                                                 … audio/ogg
 */

/** 録音に使う形式の候補（優先順） */
const RECORDING_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const

/** MIME type の部分一致 → 拡張子（文字起こし API が対応している拡張子のみ） */
const EXTENSION_BY_MIME: { match: string; extension: string }[] = [
  { match: 'webm', extension: 'webm' },
  { match: 'mp4', extension: 'mp4' },
  { match: 'aac', extension: 'mp4' },
  { match: 'm4a', extension: 'mp4' },
  { match: 'ogg', extension: 'ogg' },
  { match: 'mpeg', extension: 'mp3' },
  { match: 'wav', extension: 'wav' },
]

/** 判別できない場合の拡張子 */
const DEFAULT_EXTENSION = 'webm'

/** この端末で録音できる形式を返します。判定できなければ undefined（ブラウザ任せ） */
export function pickRecordingMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined
  }
  return RECORDING_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type))
}

/** この端末で録音できる形式の一覧（調査用） */
export function listSupportedRecordingTypes(): string[] {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return []
  }
  return RECORDING_MIME_CANDIDATES.filter((type) => MediaRecorder.isTypeSupported(type))
}

/** 録音の調査用情報（`?debug=1` のときに画面表示します） */
export interface RecordingDebugInfo {
  /** pickRecordingMimeType() で指定した形式（未指定なら null） */
  requestedMimeType: string | null
  /** MediaRecorder が実際に使った形式 */
  recorderMimeType: string
  /** 端末が対応している形式 */
  supportedTypes: string[]
  /** 使用したマイク名（Bluetooth イヤホンかどうかの確認用） */
  trackLabel: string
  /** 停止時のマイクの状態 */
  trackMuted: boolean
  trackReadyState: string
  /** 録音秒数（実測） */
  durationSec: number
  /** dataavailable の回数 */
  chunkCount: number
  /** 録音中の最大音量（0〜1。0 に近ければ無音） */
  peakLevel: number | null
}

/** 録音データの MIME type から拡張子を決めます */
export function audioExtension(mimeType: string): string {
  const normalized = mimeType.toLowerCase()
  return EXTENSION_BY_MIME.find((item) => normalized.includes(item.match))?.extension ?? DEFAULT_EXTENSION
}
