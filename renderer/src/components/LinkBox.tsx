import React, { useState } from 'react'
import type { DownloadProgress } from '@shared/types'
import Icon from './Icon'

interface Props {
  busy: boolean
  progress: DownloadProgress | null
  error: string | null
  onAdd: (url: string) => void
  onCancel: () => void
}

const looksLikeLink = (text: string) => /^\s*https?:\/\/\S+/i.test(text)

// Paste a link from almost any video, social or music site (anything yt-dlp reads); pasting or Enter
// opens the link dialog, which edits it or converts it straight to a file.
// Downloads are temporary; see App's forgetDownloads and main/tempDownloads.
export default function LinkBox({ busy, progress, error, onAdd, onCancel }: Props) {
  const [value, setValue] = useState('')
  const submit = () => { if (looksLikeLink(value) && !busy) { onAdd(value.trim()); setValue('') } }
  return <div className={`link-box${error ? ' has-error' : ''}`}>
    <label className="link-box-row">
      <Icon name="link" size={13} />
      <input
        className="link-box-input"
        value={value}
        onChange={event => setValue(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submit() } }}
        onPaste={event => { const text = event.clipboardData.getData('text'); if (looksLikeLink(text) && !busy) { event.preventDefault(); setValue(''); onAdd(text.trim()) } }}
        placeholder="Paste a link"
        aria-label="Video or audio link"
        title="YouTube, TikTok, X, Instagram, SoundCloud and 1,000+ more sites"
        disabled={busy}
        spellCheck={false}
      />
    </label>
    {progress && <div className="link-box-progress" role="status">
      <div className="link-box-bar"><div style={{ width: `${progress.percent ?? 100}%` }} className={progress.percent === null ? 'is-indeterminate' : ''} /></div>
      <span>{progress.percent !== null ? `${Math.round(progress.percent)}%` : progress.message}</span>
      <button className="icon-button" onClick={onCancel} aria-label="Cancel download" title="Cancel download"><Icon name="x" size={12} /></button>
    </div>}
    {error && !progress && <div className="link-box-error" role="alert">{error}</div>}
  </div>
}
