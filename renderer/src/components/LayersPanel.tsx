import React from 'react'
import type { Clip, MediaAsset } from '@shared/types'
import type { Restack } from '../lib/edit'
import { assetName } from '../lib/media'
import Icon from './Icon'

// What is on screen at the playhead, top of the stack first, like a layers panel. Click a row to
// select it; the arrows move it above or below its neighbour (Ctrl+] / Ctrl+[ do the same).
export default function LayersPanel({ layers, media, selectedIds, onSelect, onRestack }: {
  layers: Clip[]; media: MediaAsset[]; selectedIds: string[]
  onSelect: (id: string) => void; onRestack: (id: string, move: Restack) => void
}) {
  return <div className="layer-list" role="list" aria-label="Layers">
    {layers.map((clip, index) => {
      const asset = media.find(item => item.id === clip.mediaId)
      const name = clip.kind === 'text' ? clip.text?.content.replace(/\s+/g, ' ').trim() || 'Text' : assetName(asset, 'Picture')
      // Text always draws above pictures, so each kind only moves among its own.
      const above = layers[index - 1], below = layers[index + 1]
      const canRaise = above?.kind === clip.kind, canLower = below?.kind === clip.kind
      return <div key={clip.id} role="listitem" data-id={clip.id} className={`layer-row${selectedIds.includes(clip.id) ? ' is-selected' : ''}`} onClick={() => onSelect(clip.id)} title={name}>
        <span className={`layer-row-thumb is-${clip.kind}`} style={clip.kind === 'video' && asset?.thumbnail ? { backgroundImage: `url("${asset.thumbnail}")` } : undefined}>{clip.kind === 'text' ? 'T' : null}</span>
        <span className="layer-row-name">{name}</span>
        <button className="layer-row-move" onClick={event => { event.stopPropagation(); onRestack(clip.id, 'forward') }} disabled={!canRaise} aria-label={`Bring ${name} forward`} title="Bring forward (Ctrl+])"><Icon name="chevron-up" size={13} /></button>
        <button className="layer-row-move" onClick={event => { event.stopPropagation(); onRestack(clip.id, 'backward') }} disabled={!canLower} aria-label={`Send ${name} backward`} title="Send backward (Ctrl+[)"><Icon name="chevron-down" size={13} /></button>
      </div>
    })}
  </div>
}
