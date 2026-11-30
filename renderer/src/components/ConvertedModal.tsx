import React, { useEffect, useRef } from 'react'
import type { CompletionEvent } from '@shared/types'
import { formatBytes } from '../lib/sizeEstimator'
import Icon from './Icon'

// Where "show the file" goes, in the platform's own words.
export const revealLabel = (platform: string) => platform === 'darwin' ? 'Show in Finder' : platform === 'win32' ? 'Show in Explorer' : 'Show in folder'

// Shown when a link converted straight to a file is saved: the file, and a way to it.
export default function ConvertedModal({ result, onReveal, onClose }: { result: CompletionEvent; onReveal: () => void; onClose: () => void }) {
  const reveal = useRef<HTMLButtonElement>(null)
  useEffect(() => { reveal.current?.focus() }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const name = result.outputPath.split(/[\\/]/).pop() ?? result.outputPath
  const folder = result.outputPath.slice(0, result.outputPath.length - name.length).replace(/[\\/]$/, '')
  return <div className="settings-backdrop" onClick={onClose}>
    <div className="converted-modal" role="dialog" aria-label="Download saved" onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation() /* the timeline's shortcuts must not see these keys */}>
      <span className="converted-check" aria-hidden="true">✓</span>
      <b className="converted-title">Downloaded</b>
      <div className="converted-file" title={result.outputPath}>
        <span className="converted-name">{name}</span>
        <span className="converted-meta">{formatBytes(result.outputSizeBytes)} · {folder}</span>
      </div>
      <div className="converted-actions">
        <button className="btn-ghost" onClick={onClose}>Done</button>
        <button ref={reveal} className="btn-primary" onClick={() => { onReveal(); onClose() }}><Icon name="folder" size={14} /><span>{revealLabel(window.electronAPI.platform)}</span></button>
      </div>
    </div>
  </div>
}
