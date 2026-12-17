import React from 'react'

type IconName =
  | 'folder-plus'
  | 'window'
  | 'settings'
  | 'play'
  | 'pause'
  | 'skip-back'
  | 'skip-forward'
  | 'mark-in'
  | 'mark-out'
  | 'reset'
  | 'folder'
  | 'video'
  | 'volume-off'
  | 'music'
  | 'image'
  | 'export'
  | 'crop'
  | 'move'
  | 'x'
  | 'scissors'
  | 'trash'
  | 'plus'
  | 'text'
  | 'sun'
  | 'moon'
  | 'chevron-up'
  | 'chevron-down'
  | 'volume'
  | 'link'
  | 'zoom'
  | 'eye'
  | 'eye-off'

interface Props {
  name: IconName
  size?: number
}

const paths: Record<IconName, React.ReactNode> = {
  scissors: <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="m8.5 7.5 12 13M8.5 16.5 20.5 3.5" /></>,
  trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
  'chevron-up': <path d="m6 15 6-6 6 6" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  volume: <><path d="M4 10v4h4l5 4V6l-5 4Z" /><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11" /></>,
  zoom: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4M8.5 11h5M11 8.5v5" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  text: <path d="M5 6V4h14v2M12 4v16M9 20h6" />,
  move: <><path d="M12 3v18M3 12h18" /><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></>,
  'folder-plus': (
    <>
      <path d="M3 7.5h5l1.8 2H21v9.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M12 13v5" />
      <path d="M9.5 15.5h5" />
    </>
  ),
  window: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 9h18" />
      <path d="M8 5v4" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h10" />
      <path d="M18 7h2" />
      <circle cx="16" cy="7" r="2" />
      <path d="M4 12h3" />
      <path d="M11 12h9" />
      <circle cx="9" cy="12" r="2" />
      <path d="M4 17h12" />
      <path d="M20 17h0" />
      <circle cx="18" cy="17" r="2" />
    </>
  ),
  play: <path d="M8 5v14l11-7Z" />,
  pause: (
    <>
      <path d="M8 5v14" />
      <path d="M16 5v14" />
    </>
  ),
  'skip-back': (
    <>
      <path d="M11 7 5 12l6 5V7Z" />
      <path d="M19 7 13 12l6 5V7Z" />
    </>
  ),
  'skip-forward': (
    <>
      <path d="m5 7 6 5-6 5V7Z" />
      <path d="m13 7 6 5-6 5V7Z" />
    </>
  ),
  'mark-in': (
    <>
      <path d="M8 5v14" />
      <path d="M14 8h5" />
      <path d="M14 12h5" />
      <path d="M14 16h5" />
    </>
  ),
  'mark-out': (
    <>
      <path d="M16 5v14" />
      <path d="M5 8h5" />
      <path d="M5 12h5" />
      <path d="M5 16h5" />
    </>
  ),
  reset: (
    <>
      <path d="M5 8a8 8 0 1 1-1 6" />
      <path d="M5 4v4h4" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7.5h5l1.8 2H21v9.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="14" height="12" rx="2" />
      <path d="m17 10 4-2v8l-4-2" />
    </>
  ),
  'volume-off': (
    <>
      <path d="M4 10v4h4l5 4V6l-5 4Z" />
      <path d="m18 9 3 3-3 3" />
      <path d="m21 9-3 3 3 3" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="m8 14 3-3 6 7" />
      <path d="m14 14 2-2 5 5" />
      <circle cx="8" cy="9" r="1.5" />
    </>
  ),
  export: (
    <>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </>
  ),
  crop: (
    <>
      <path d="M6 3v13a2 2 0 0 0 2 2h13" />
      <path d="M3 6h13a2 2 0 0 1 2 2v13" />
      <path d="M10 6v10" />
      <path d="M6 10h10" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.4M6.6 6.6C3.6 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      <path d="m3 3 18 18" />
    </>
  ),
  x: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </>
  )
}

export default function Icon({ name, size = 18 }: Props) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  )
}
