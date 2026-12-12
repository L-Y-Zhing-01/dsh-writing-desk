import type { ToastKind } from '../app-context'
import { IconCheck, IconWarning } from '../icons'

export function Toast({ message, kind }: { message: string; kind: ToastKind }) {
  return (
    <div className={`wd-toast is-${kind}`} role="status" aria-live="polite">
      <span className="wd-toast-icon">
        {kind === 'bad' ? <IconWarning size={15} /> : <IconCheck size={15} />}
      </span>
      <span>{message}</span>
    </div>
  )
}