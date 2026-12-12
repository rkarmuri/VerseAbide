import { useEffect, useRef } from 'react'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'

export function useReferenceDialog(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closingRef = useRef(false)

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return
    closingRef.current = false
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else {
      dialog.setAttribute('open', '')
      dialog.querySelector<HTMLElement>('[autofocus]')?.focus()
    }
    slideDialogIn(dialog)
    return () => {
      closeDialogElement(dialog)
    }
  }, [open])

  function close(afterClose?: () => void) {
    if (closingRef.current) return
    closingRef.current = true
    const dialog = dialogRef.current
    const finish = () => {
      closeDialogElement(dialog)
      onClose()
      afterClose?.()
    }
    if (dialog?.open) slideDialogOut(dialog, finish)
    else finish()
  }

  return { dialogRef, close }
}
