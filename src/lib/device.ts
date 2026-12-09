'use client'

import { useEffect, useState } from 'react'

/**
 * 端末判定。
 *
 * スマホではキーボードの音声入力を使うため、録音（文字起こし API）を使いません。
 * iPadOS はデスクトップ版 Safari を名乗るため、タッチ操作の可否でも判定します。
 */

const MOBILE_USER_AGENT = /iPhone|iPad|iPod|Android|Mobile/i

/** 現在の端末がスマホ・タブレットかを判定します */
function detectMobile(): boolean {
  if (MOBILE_USER_AGENT.test(navigator.userAgent)) {
    return true
  }
  // iPadOS（Mac を名乗るがタッチ操作できる）
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

/**
 * スマホかどうかを返します。
 * サーバー描画時は判定できないため、判定が終わるまでは null を返します。
 */
export function useIsMobile(): boolean | null {
  const [isMobile, setIsMobile] = useState<boolean | null>(null)

  useEffect(() => {
    setIsMobile(detectMobile())
  }, [])

  return isMobile
}
