import { useState } from 'react'
import { resolveImage } from '@/lib/products'

const activeImages: Record<string, { src: string; label: string }> = {
  '01': { src: 'assets/modu-desk-active.jpg', label: 'MÓDULOS EXPANDIDOS' },
  '02': { src: 'assets/spider-flex-active.jpg', label: 'COLOR-SHIFT ATIVO' },
  '03': { src: 'assets/mcfly-active.jpg', label: 'AUTOAJUSTE LIGADO' },
}

export function ProductMorph({ id, image, name, eager }: { id: string; image: string; name: string; eager?: boolean }) {
  const active = activeImages[id]
  const [pos, setPos] = useState(50)
  if (!active) return <img src={image} alt={name} width={1024} height={1024} loading={eager ? undefined : 'lazy'} />
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  return (
    <div className="morph" onPointerMove={move} onPointerDown={move} style={{ '--pos': `${pos}%` } as React.CSSProperties}>
      <img src={image} alt={`${name} — modo normal`} width={1024} height={1024} loading={eager ? undefined : 'lazy'} />
      <img className="morph-active" src={resolveImage(active.src)} alt={`${name} — ${active.label.toLowerCase()}`} width={1024} height={1024} loading={eager ? undefined : 'lazy'} />
      <span className="morph-line" aria-hidden />
      <span className="morph-tag morph-tag-left">NORMAL</span>
      <span className="morph-tag morph-tag-right">{active.label}</span>
      <input className="morph-range" type="range" min={0} max={100} value={pos} onChange={e => setPos(Number(e.target.value))} aria-label={`Comparar ${name} antes e depois da transformação`} />
    </div>
  )
}
