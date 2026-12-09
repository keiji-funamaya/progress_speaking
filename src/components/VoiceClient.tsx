'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ProjectBoard } from '@/components/ProjectBoard'
import { VoiceRecorder } from '@/components/VoiceRecorder'
import { ReviewBlockCard } from '@/components/ReviewBlockCard'
import { Badge, Banner, Button, Card, Label, SectionTitle } from '@/components/ui'
import { apiPost, apiPostForm, toMessage } from '@/lib/api/fetcher'
import { audioExtension, type RecordingDebugInfo } from '@/lib/audio'
import { displayValue, LOG_STATUS_LABEL, logStatusTone } from '@/lib/format'
import { writableMappings } from '@/lib/validation/writable'
import type { RollbackResult } from '@/lib/updates/rollback'
import type {
  AnalyzedBlock,
  ApplyCellResult,
  ApplyProjectPayload,
  ColumnMapping,
  ProjectRow,
} from '@/lib/types'

/**
 * 音声入力から反映までの一連の流れを管理する画面。
 *
 *   録音 → 文字起こし → 修正 → AI 解析 → 確認 → 手動修正 → 反映 → 完了
 *
 * AI 解析の途中データは DB へ保存せず、この画面の state でのみ保持します。
 * debug が true（URL に ?debug=1）のときは、録音の調査用情報と再生プレーヤーを表示します。
 */

type Step = 'record' | 'transcript' | 'review' | 'done'

/** 文字起こし・テキスト入力欄の共通スタイル */
const TEXTAREA_CLASS =
  'w-full rounded-[3px] border border-[#dfe1e6] bg-[#fafbfc] px-3 py-2 text-[#172b4d] focus:border-[#0052cc] focus:bg-white focus:outline-none'

interface AnalyzeResponse {
  sheetConfigId: string
  sheetName: string
  mappings: ColumnMapping[]
  projects: ProjectRow[]
  blocks: AnalyzedBlock[]
}

interface ApplyResponse {
  batchId: string
  results: ApplyCellResult[]
  appliedCount: number
  failedCount: number
  conflictCount: number
  sheetUrl: string
}

/** 調査用: 直近の録音の情報 */
interface DebugRecording {
  info: RecordingDebugInfo
  blobType: string
  blobSize: number
  fileName: string
  audioUrl: string
  /** サーバーが受け取ったファイルの情報（文字起こし成功時のみ） */
  received?: { name: string; type: string; size: number }
}

export function VoiceClient({ debug = false }: { debug?: boolean }) {
  const [step, setStep] = useState<Step>('record')
  const [debugRecording, setDebugRecording] = useState<DebugRecording | null>(null)
  const [transcript, setTranscript] = useState('')
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null)
  const [blocks, setBlocks] = useState<AnalyzedBlock[]>([])
  const [applyResult, setApplyResult] = useState<ApplyResponse | null>(null)
  /** 反映後に元に戻して確認・編集画面へ戻ってきた場合 true */
  const [rolledBack, setRolledBack] = useState(false)
  /** 元に戻す処理が競合・失敗で実行できなかった場合 true */
  const [rollbackFailed, setRollbackFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState<string | null>(null)

  const editable = analysis ? writableMappings(analysis.mappings) : []

  function run(key: string, task: () => Promise<void>) {
    setLoading(key)
    setError(null)
    task()
      .catch((err) => setError(toMessage(err)))
      .finally(() => setLoading(null))
  }

  function handleRecorded(blob: Blob, info: RecordingDebugInfo) {
    // 拡張子は文字起こし API 側のフォーマット判定に使われるため、実際の録音形式に合わせます
    const fileName = `recording.${audioExtension(blob.type)}`

    // 調査用: 文字起こしの成否にかかわらず、録音内容を確認できるようにします
    if (debug) {
      if (debugRecording) {
        URL.revokeObjectURL(debugRecording.audioUrl)
      }
      setDebugRecording({
        info,
        blobType: blob.type,
        blobSize: blob.size,
        fileName,
        audioUrl: URL.createObjectURL(blob),
      })
    }

    run('transcribe', async () => {
      const formData = new FormData()
      formData.append('audio', blob, fileName)
      if (debug) {
        formData.append('debug', '1')
      }
      const data = await apiPostForm<{
        transcript: string
        received?: DebugRecording['received']
      }>('/api/voice/transcribe', formData)
      setTranscript(data.transcript)
      setStep('transcript')
      if (data.received) {
        setDebugRecording((prev) => (prev ? { ...prev, received: data.received } : prev))
      }
    })
  }

  function handleAnalyze() {
    run('analyze', async () => {
      const data = await apiPost<AnalyzeResponse>('/api/voice/analyze', { transcript })
      setAnalysis(data)
      setBlocks(data.blocks)
      setStep('review')
    })
  }

  function handleApply() {
    if (!analysis) {
      return
    }

    // 反映対象を組み立てます。無効な案件・無効な候補・値が空の候補は除外します。
    const projects: ApplyProjectPayload[] = blocks
      .filter((block) => block.enabled && block.identifier !== null)
      .map((block) => ({
        identifier: block.identifier!,
        cells: block.candidates
          .filter((candidate) => candidate.enabled)
          .map((candidate) => ({
            columnIndex: candidate.columnIndex,
            newValue: candidate.newValue,
            observedOldValue: candidate.currentValue,
            // 個別指定がなければ送らず、サーバー側で列の事前設定を適用します
            format: candidate.format ?? undefined,
          })),
      }))
      .filter((project) => project.cells.length > 0)

    if (projects.length === 0) {
      setError('反映対象がありません。案件と更新項目を選択してください。')
      return
    }

    run('apply', async () => {
      const data = await apiPost<ApplyResponse>('/api/updates/apply', {
        sheetConfigId: analysis.sheetConfigId,
        projects,
      })
      setApplyResult(data)
      setRolledBack(false)
      setRollbackFailed(false)
      setStep('done')
    })
  }

  /**
   * 今回の更新を元に戻し、反映直前の確認・編集画面へ戻ります。
   * 編集内容（blocks）は残すため、そのまま修正して再反映できます。
   * 1 件でも戻せなかった場合は二重更新を避けるため、完了画面にとどまります。
   */
  function handleRollbackAndEdit() {
    if (!applyResult) {
      return
    }
    run('rollback', async () => {
      const result = await apiPost<RollbackResult>(
        `/api/updates/${applyResult.batchId}/rollback`,
      )
      if (result.aborted || result.conflictCount > 0 || result.failedCount > 0) {
        setRollbackFailed(true)
        throw new Error(`元に戻せませんでした。${result.message}`)
      }
      setApplyResult(null)
      setRollbackFailed(false)
      setRolledBack(true)
      setStep('review')
      window.scrollTo({ top: 0 })
    })
  }

  return (
    <div className="space-y-4">
      {error ? <Banner tone="error">{error}</Banner> : null}

      {/* 調査用: 直近の録音の情報と再生プレーヤー（?debug=1 のときのみ） */}
      {debug && debugRecording ? <RecordingDebugPanel recording={debugRecording} /> : null}

      {/* 1. 録音 */}
      {step === 'record' ? (
        <>
          <Card>
            <SectionTitle>進捗を話してください</SectionTitle>
            <p className="mb-4 text-sm text-[#5e6c84]">
              複数の案件をまとめて話せます。停止すると自動で文字起こしされます。
            </p>
            <VoiceRecorder
              onRecorded={handleRecorded}
              disabled={loading !== null}
              debug={debug}
            />
            {loading === 'transcribe' ? (
              <p className="mt-3 text-center text-sm text-[#5e6c84]">文字起こし中...</p>
            ) : null}
          </Card>

          {/* スプシの中身を見ながら話せるよう、同じ画面に案件一覧を表示します */}
          <ProjectBoard />
        </>
      ) : null}

      {/* 2. 文字起こし確認 */}
      {step === 'transcript' ? (
        <Card>
          <SectionTitle>文字起こしの確認</SectionTitle>
          <p className="mb-2 text-sm text-[#5e6c84]">
            誤変換があれば修正してから解析してください。
          </p>
          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={8}
            className={TEXTAREA_CLASS}
          />
          <div className="mt-3 flex gap-2">
            <Button onClick={handleAnalyze} disabled={loading !== null || transcript.trim() === ''}>
              {loading === 'analyze' ? 'AI が解析中...' : 'AI で解析する'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setStep('record')
                setTranscript('')
              }}
              disabled={loading !== null}
            >
              録音し直す
            </Button>
          </div>
        </Card>
      ) : null}

      {/* 3. 確認画面 */}
      {step === 'review' && analysis ? (
        <div className="space-y-4">
          {rolledBack ? (
            <Banner tone="success">
              スプレッドシートを更新前の状態に戻しました。修正して再度反映してください。
            </Banner>
          ) : null}
          <Banner tone="info">
            AI の解析結果です。内容を確認・修正し、下部のボタンでスプレッドシートへ反映してください。
          </Banner>

          {blocks.map((block) => (
            <ReviewBlockCard
              key={block.id}
              block={block}
              projects={analysis.projects}
              editableMappings={editable}
              onChange={(next) =>
                setBlocks((prev) => prev.map((item) => (item.id === next.id ? next : item)))
              }
            />
          ))}

          <div className="sticky bottom-0 -mx-4 border-t border-[#dfe1e6] bg-white px-4 py-3">
            <Button onClick={handleApply} disabled={loading !== null} fullWidth>
              {loading === 'apply' ? '反映中...' : '選択した内容をスプレッドシートへ反映'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* 4. 完了 */}
      {step === 'done' && applyResult ? (
        <div className="space-y-4">
          <Card>
            <SectionTitle>{applyResult.appliedCount}件の更新が完了しました</SectionTitle>
            {applyResult.failedCount > 0 || applyResult.conflictCount > 0 ? (
              <Banner tone="warning">
                {`失敗 ${applyResult.failedCount}件 / 競合 ${applyResult.conflictCount}件があります。内容を確認してください。`}
              </Banner>
            ) : null}
          </Card>

          <Card>
            <SectionTitle>更新内容</SectionTitle>
            <ul className="divide-y divide-[#dfe1e6]">
              {applyResult.results.map((result, index) => (
                <li key={index} className="py-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#172b4d]">
                      {result.projectLabel}
                    </span>
                    <Badge tone={logStatusTone(result.status)}>
                      {LOG_STATUS_LABEL[result.status]}
                    </Badge>
                  </div>
                  <Label>{result.columnName ?? result.columnLetter}</Label>
                  <p className="text-sm text-[#42526e]">
                    {displayValue(result.oldValue)} → {displayValue(result.newValue)}
                  </p>
                  {result.message ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-[#bf2600]">
                      {result.message}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>

          <div className="flex flex-col gap-2">
            <a href={applyResult.sheetUrl} target="_blank" rel="noopener noreferrer">
              <Button variant="secondary" fullWidth>
                スプレッドシートを開く ↗
              </Button>
            </a>
            <Button variant="danger" onClick={handleRollbackAndEdit} disabled={loading !== null}>
              {loading === 'rollback' ? '処理中...' : '元に戻して修正する'}
            </Button>
            {rollbackFailed ? (
              <Link href={`/history/${applyResult.batchId}`}>
                <Button variant="secondary" fullWidth>
                  履歴で確認
                </Button>
              </Link>
            ) : null}
            <Link href="/">
              <Button variant="secondary" fullWidth>
                ダッシュボードへ戻る
              </Button>
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** 調査用: 録音の情報と再生プレーヤー */
function RecordingDebugPanel({ recording }: { recording: DebugRecording }) {
  const { info } = recording
  const rows: [string, string][] = [
    ['指定した形式', info.requestedMimeType ?? '(指定なし)'],
    ['実際の録音形式', info.recorderMimeType || '(空)'],
    ['対応形式一覧', info.supportedTypes.join(', ') || '(なし)'],
    ['Blob 形式', recording.blobType || '(空)'],
    ['Blob サイズ', `${recording.blobSize.toLocaleString()} bytes`],
    ['送信ファイル名', recording.fileName],
    ['録音秒数', `${info.durationSec} 秒`],
    ['データ受信回数', String(info.chunkCount)],
    ['最大音量 (0〜1)', info.peakLevel === null ? '(未計測)' : info.peakLevel.toFixed(3)],
    ['マイク名', info.trackLabel || '(空)'],
    ['マイク状態', `muted=${info.trackMuted} / ${info.trackReadyState}`],
    [
      'サーバー受信',
      recording.received
        ? `${recording.received.name} / ${recording.received.type || '(空)'} / ${recording.received.size.toLocaleString()} bytes`
        : '(文字起こし成功時に表示)',
    ],
    ['UserAgent', typeof navigator === 'undefined' ? '' : navigator.userAgent],
  ]

  return (
    <Card>
      <SectionTitle>録音の調査情報</SectionTitle>
      <p className="mb-2 text-sm text-[#5e6c84]">
        再生して声が入っているか確認し、この画面のスクリーンショットを共有してください。
      </p>
      <audio controls src={recording.audioUrl} className="mb-3 w-full" />
      <dl className="space-y-1 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-[#5e6c84]">{label}</dt>
            <dd className="min-w-0 break-all text-[#172b4d]">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
