// The controls every page option uses, in the View menu and in the Customize panel: pictures for the ways to show things, and S, M, L.
import type {Choice, ItemSize} from '../../shared/core/pages'
import {Segmented} from '../ui/controls'
import {Icon} from '../ui/Icon'

const icons: Record<string, string> = {row: 'shelf', grid: 'grid', list: 'list', compact: 'rows', table: 'table', tiles: 'tiles'}

export function StyleChoice<T extends string>({label, value, choices, disabled, onChange}: {label: string; value: T; choices: readonly Choice<T>[]; disabled?: boolean; onChange: (value: T) => void}) {
  return (
    <div className="style-choice" role="group" aria-label={label}>
      {choices.map((choice) => (
        <button key={choice.id} type="button" aria-pressed={choice.id === value} disabled={disabled} className={choice.id === value ? 'on' : undefined} onClick={() => onChange(choice.id)}>
          <Icon name={icons[choice.id] ?? 'grid'} size={20} />
          <span>{choice.label}</span>
        </button>
      ))}
    </div>
  )
}

const sizes: {value: ItemSize; label: string; title: string}[] = [
  {value: 's', label: 'S', title: 'Small'},
  {value: 'm', label: 'M', title: 'Medium'},
  {value: 'l', label: 'L', title: 'Large'},
]

export const SizeChoice = ({label, value, disabled, onChange}: {label: string; value: ItemSize; disabled?: boolean; onChange: (value: ItemSize) => void}) => (
  <Segmented<ItemSize> label={label} size="sm" value={value} disabled={disabled} onChange={onChange} options={sizes} />
)
