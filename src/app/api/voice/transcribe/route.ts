import { type NextRequest } from 'next/server'
import { requireAuthContext } from '@/lib/auth/context'
import { isSilenceHallucination, transcribeAudio } from '@/lib/openai/transcribe'
import { handleApiError, jsonError, jsonOk } from '@/lib/api/response'

/**
 * 音声を文字起こしします。
 * 音声ファイルは保存せず、レスポンス後に破棄されます。
 */
export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    await requireAuthContext()

    const formData = await request.formData()
    const file = formData.get('audio')

    if (!(file instanceof File)) {
      return jsonError('音声ファイルが送信されていません', 400)
    }
    if (file.size === 0) {
      return jsonError('音声が録音されていません', 400)
    }

    // 調査用: サーバーが受け取ったファイルの情報（Vercel のログで確認できます）
    const received = { name: file.name, type: file.type, size: file.size }
    console.info('[voice/transcribe] received', received)
    const debug = formData.get('debug') === '1'

    const transcript = await transcribeAudio(file)
    console.info('[voice/transcribe] transcript length', transcript.length)

    if (isSilenceHallucination(transcript)) {
      return jsonError('音声を認識できませんでした。もう一度録音してください', 422, debug ? { received } : undefined)
    }
    return jsonOk({ transcript, received: debug ? received : undefined })
  } catch (error) {
    return handleApiError(error)
  }
}
