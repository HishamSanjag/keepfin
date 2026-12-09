import {Button} from '../ui/controls'

type Adjust = {brightness: number; contrast: number; saturation: number}

/** Brightness, contrast and saturation of the picture, 50-150 %. */
export function AdjustPanel({adjust, flat, onChange, onDone}: {adjust: Adjust; flat: Adjust; onChange: (next: Adjust) => void; onDone: () => void}) {
  const changed = (Object.keys(flat) as (keyof Adjust)[]).some((key) => adjust[key] !== flat[key])
  return (
    <div className="adjust-panel" role="group" aria-label="Picture adjustments">
      {(['brightness', 'contrast', 'saturation'] as const).map((key) => (
        <label key={key}>
          <span>{key[0].toUpperCase() + key.slice(1)}</span>
          <input type="range" className="range" min={50} max={150} value={adjust[key]} style={{['--fill' as string]: `${adjust[key] - 50}%`}} aria-valuetext={`${adjust[key]}%`} onChange={(event) => onChange({...adjust, [key]: Number(event.target.value)})} />
          <span className="tabular">{adjust[key]}%</span>
        </label>
      ))}
      <div className="adjust-actions">
        <Button size="sm" variant="ghost" disabled={!changed} onClick={() => onChange(flat)}>Reset</Button>
        <Button size="sm" onClick={onDone}>Done</Button>
      </div>
    </div>
  )
}
