'use client'

import { useEffect, useRef, useState } from 'react'
import { Banner, Button } from '@/components/ui'
import {
  listSupportedRecordingTypes,
  pickRecordingMimeType,
  type RecordingDebugInfo,
} from '@/lib/audio'

/**
 * 録音 UI。
 * スマホ最優先のため、大きな録音ボタンと録音時間を表示します。
 * 音声ファイルは保存せず、文字起こし後に破棄します。
 *
 * debug が true のときは、調査用に録音中の音量も計測します。
 */

function formatSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** 録音中の最大音量を計測します（調査用）。戻り値で計測を止めて最大値を返します */
function startPeakMeter(stream: MediaStream): () => number {
  const context = new AudioContext()
  // iOS では suspended で始まることがあるため明示的に再開します
  void context.resume()
  const analyser = context.createAnalyser()
  analyser.fftSize = 2048
  context.createMediaStreamSource(stream).connect(analyser)
  const buffer = new Float32Array(analyser.fftSize)
  let peak = 0
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buffer)
    buffer.forEach((sample) => {
      peak = Math.max(peak, Math.abs(sample))
    })
  }, 100)
  return () => {
    clearInterval(timer)
    void context.close()
    return peak
  }
}

export function VoiceRecorder({
  onRecorded,
  disabled,
  debug = false,
}: {
  onRecorded: (blob: Blob, info: RecordingDebugInfo) => void
  disabled?: boolean
  debug?: boolean
}) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
      }
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop())
    }
  }, [])

  async function startRecording() {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // 端末ごとに対応形式が違うため、対応している形式を指定します（無ければブラウザ任せ）
      const mimeType = pickRecordingMimeType()
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const track = stream.getAudioTracks()[0]
      const startedAt = Date.now()
      const stopPeakMeter = debug ? startPeakMeter(stream) : null
      chunksRef.current = []

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const info: RecordingDebugInfo = {
          requestedMimeType: mimeType ?? null,
          recorderMimeType: recorder.mimeType,
          supportedTypes: listSupportedRecordingTypes(),
          trackLabel: track?.label ?? '',
          trackMuted: track?.muted ?? false,
          trackReadyState: track?.readyState ?? '',
          durationSec: Math.round((Date.now() - startedAt) / 100) / 10,
          chunkCount: chunksRef.current.length,
          peakLevel: stopPeakMeter ? stopPeakMeter() : null,
        }
        stream.getTracks().forEach((item) => item.stop())
        onRecorded(blob, info)
      }

      recorder.start()
      recorderRef.current = recorder
      setRecording(true)
      setSeconds(0)
      timerRef.current = setInterval(() => setSeconds((prev) => prev + 1), 1000)
    } catch {
      setError('マイクを使用できません。ブラウザのマイク許可を確認してください。')
    }
  }

  function stopRecording() {
    recorderRef.current?.stop()
    recorderRef.current = null
    setRecording(false)
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  return (
    <div className="space-y-3">
      {error ? <Banner tone="error">{error}</Banner> : null}

      {recording ? (
        <>
          <div className="flex items-center justify-center gap-3 rounded-[3px] bg-[#ffebe6] py-4">
            <span className="h-3 w-3 animate-pulse rounded-full bg-[#de350b]" />
            <span className="text-sm font-semibold text-[#bf2600]">
              録音中です。下の案件一覧を見ながら話せます
            </span>
          </div>

          {/* 一覧をスクロールしてもすぐ停止できるよう、画面下に固定します */}
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#ffbdad] bg-white shadow-[0_-2px_6px_rgba(9,30,66,0.15)]">
            <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-[#de350b]" />
              <span className="text-sm font-semibold text-[#bf2600]">録音中</span>
              <span className="flex-1 font-mono text-xl text-[#bf2600]">
                {formatSeconds(seconds)}
              </span>
              <Button variant="danger" onClick={stopRecording}>
                ■ 停止
              </Button>
            </div>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={startRecording}
          disabled={disabled}
          className="flex min-h-[140px] w-full items-center justify-center rounded-[3px] bg-[#0052cc] text-xl font-bold text-white shadow-[0_1px_2px_rgba(9,30,66,0.25)] hover:bg-[#0065ff] disabled:bg-[#a5adba]"
        >
          🎤 進捗を音声入力
        </button>
      )}
    </div>
  )
}
