import { Dropdown, Tooltip } from 'antd'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useColorMode, type ColorModeChoice } from '../brand/colorMode'

const CHOICES: { key: ColorModeChoice; label: string; icon: typeof Sun }[] = [
  { key: 'light', label: 'Light', icon: Sun },
  { key: 'dark', label: 'Dark', icon: Moon },
  { key: 'system', label: 'System', icon: Monitor },
]

/** The top bar's light / dark switch: Light, Dark or System (the computer's setting), kept in this browser. */
export function ThemeMenu() {
  const { choice, setChoice, mode } = useColorMode()
  // the button shows the mode in force (a sun or a moon), whatever was picked
  const Icon = mode === 'dark' ? Moon : Sun
  const picked = CHOICES.find((c) => c.key === choice)!
  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      menu={{
        selectable: true,
        selectedKeys: [choice],
        items: CHOICES.map(({ key, label, icon: ItemIcon }) => ({ key, label, icon: <ItemIcon size={14} aria-hidden="true" /> })),
        onClick: ({ key }) => setChoice(key as ColorModeChoice),
      }}
    >
      <Tooltip title={`Theme: ${picked.label}`} placement="bottom">
        <button type="button" className="lms-icon-btn" aria-label={`Theme: ${picked.label}`} aria-haspopup="menu">
          <Icon size={16} aria-hidden="true" />
        </button>
      </Tooltip>
    </Dropdown>
  )
}
