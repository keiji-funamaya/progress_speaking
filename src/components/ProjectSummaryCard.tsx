'use client'

import { useState } from 'react'
import { Badge, Card } from '@/components/ui'
import { describeDue, displayValue, dueInfo, type DueInfo } from '@/lib/format'
import type { ColumnMapping, ProjectRow } from '@/lib/types'

/**
 * 録音画面で「スプシの中身を見ながら話す」ための案件カード（1 案件分・閲覧専用）。
 *
 *   上部: 一目で分かるための見出し（案件名・状況バッジ・期日バッジ）
 *   一覧: シートの全列を「列名: 値」でシートの列順に表示（値が空でも表示）
 *
 * 長い文章は 2 行まで表示し、「全文表示」で全文を開きます。
 */

/** 見出しや絞り込みに使う semantic type */
const SUMMARY_TYPES = [
  'project_name',
  'customer_name',
  'project_id',
  'status',
  'project_status',
  'next_action_date',
] as const

type SummaryType = (typeof SUMMARY_TYPES)[number]

export type SummaryColumns = Partial<Record<SummaryType, ColumnMapping>>

/** semantic type ごとに最初の列を割り当てます */
export function resolveSummaryColumns(mappings: ColumnMapping[]): SummaryColumns {
  const columns: SummaryColumns = {}
  SUMMARY_TYPES.forEach((type) => {
    const mapping = mappings.find((item) => item.semantic_type === type)
    if (mapping) {
      columns[type] = mapping
    }
  })
  return columns
}

/** 指定した semantic type の値を取り出します（列がない・空なら空文字） */
export function summaryValue(
  project: ProjectRow,
  columns: SummaryColumns,
  type: SummaryType,
): string {
  const mapping = columns[type]
  return mapping ? (project.values[mapping.column_index] ?? '').trim() : ''
}

/** 期日の状態に応じた文字色 */
function dueTextClass(due: DueInfo | null): string {
  if (due?.state === 'overdue') return 'font-semibold text-[#bf2600]'
  if (due?.state === 'soon') return 'font-semibold text-[#974f0c]'
  return 'text-[#42526e]'
}

export function ProjectSummaryCard({
  project,
  mappings,
  columns,
}: {
  project: ProjectRow
  mappings: ColumnMapping[]
  columns: SummaryColumns
}) {
  const [expanded, setExpanded] = useState(false)

  const value = (type: SummaryType) => summaryValue(project, columns, type)

  const title = value('project_name') || project.label
  const statuses = [value('status'), value('project_status')].filter((part) => part !== '')
  const due = dueInfo(value('next_action_date'))
  const dueColumnIndex = columns.next_action_date?.column_index

  // 全列をシートの列順で表示します（種類・値の有無に関係なく）
  const sortedMappings = [...mappings].sort((a, b) => a.column_index - b.column_index)

  return (
    <Card className="space-y-3">
      {/* 見出し: 案件名 + 状況 + 期日 */}
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug break-words text-[#172b4d]">
          {title}
        </h3>
        {statuses.length > 0 || (due && due.state !== 'later') ? (
          <div className="flex shrink-0 flex-col items-end gap-1">
            {statuses.map((status, index) => (
              <Badge key={index} tone="info">
                <span className="block max-w-[8rem] truncate">{status}</span>
              </Badge>
            ))}
            {due && due.state !== 'later' ? (
              <Badge tone={due.state === 'overdue' ? 'error' : 'warning'}>
                {describeDue(due)}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 全項目 */}
      {sortedMappings.length > 0 ? (
        <dl className="space-y-2 border-t border-[#ebecf0] pt-3">
          {sortedMappings.map((mapping) => (
            <div key={mapping.column_index}>
              <dt className="text-xs font-semibold text-[#5e6c84]">
                {mapping.column_name ?? mapping.column_letter}
              </dt>
              <dd
                className={[
                  'text-sm whitespace-pre-wrap break-words',
                  mapping.column_index === dueColumnIndex ? dueTextClass(due) : 'text-[#42526e]',
                  expanded ? '' : 'line-clamp-2',
                ].join(' ')}
              >
                {displayValue(project.values[mapping.column_index])}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {/* フッター: 開閉ボタン */}
      <div className="flex justify-end border-t border-[#ebecf0] pt-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="shrink-0 rounded-[3px] px-2 py-1 text-xs font-medium text-[#0052cc] hover:bg-[#e9f2ff]"
          aria-expanded={expanded}
        >
          {expanded ? '▲ 折りたたむ' : '▼ 全文表示'}
        </button>
      </div>
    </Card>
  )
}
