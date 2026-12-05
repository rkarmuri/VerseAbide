import { useEffect, useRef } from 'react'

export function useReferenceDialog(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const animationRef = useRef<Animation | null>(null)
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
    if (typeof dialog.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      animationRef.current = dialog.animate(
        [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 200, easing: 'ease-out', fill: 'both' },
      )
    }
    return () => {
      animationRef.current?.cancel()
      animationRef.current = null
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close()
        else dialog.removeAttribute('open')
      }
    }
  }, [open])

  function close(afterClose?: () => void) {
    if (closingRef.current) return
    closingRef.current = true
    const dialog = dialogRef.current
    const finish = () => {
      if (dialog?.open) {
        if (typeof dialog.close === 'function') dialog.close()
        else dialog.removeAttribute('open')
      }
      onClose()
      afterClose?.()
    }
    if (!dialog || typeof dialog.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    const { opacity, transform } = getComputedStyle(dialog)
    animationRef.current?.cancel()
    dialog.classList.add('is-closing')
    animationRef.current = dialog.animate(
      [{ opacity, transform }, { opacity: 0, transform: 'translateY(12px)' }],
      { duration: 180, easing: 'ease-in', fill: 'both' },
    )
    animationRef.current.onfinish = finish
  }

  return { dialogRef, close }
}
