import { getOpenAI, TRANSCRIBE_MODEL } from '@/lib/openai/client'

/**
 * 音声文字起こし。
 * 音声ファイルは保存せず、文字起こし後に破棄します。
 */

/**
 * 無音・読み取れない音声のときに Whisper が返しがちな定型文。
 * 結果がこれ「だけ」の場合は認識失敗として扱います。
 */
const SILENCE_HALLUCINATIONS = [
  'ご視聴ありがとうございました',
  'ご視聴ありがとうございます',
  'チャンネル登録よろしくお願いします',
  'チャンネル登録お願いします',
  'おやすみなさい',
]

/** 比較用に句読点・記号・空白を除去します */
function stripPunctuation(value: string): string {
  return value.replace(/[\s　。、．，.,!！?？「」『』…・〜~]/g, '')
}

/** 文字起こし結果が無音時の定型文だけかどうか */
export function isSilenceHallucination(text: string): boolean {
  const normalized = stripPunctuation(text)
  return (
    normalized === '' ||
    SILENCE_HALLUCINATIONS.some((phrase) => normalized === stripPunctuation(phrase))
  )
}

export async function transcribeAudio(file: File): Promise<string> {
  const openai = getOpenAI()
  const result = await openai.audio.transcriptions.create({
    file,
    model: TRANSCRIBE_MODEL,
    language: 'ja',
  })
  return typeof result === 'string' ? result : (result.text ?? '')
}
