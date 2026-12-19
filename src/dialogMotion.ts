const animations = new WeakMap<HTMLElement, Animation>()

function canAnimate(dialog: HTMLElement) {
  return typeof dialog.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function slideDialogIn(dialog: HTMLElement, duration = 280) {
  if (!canAnimate(dialog)) return
  animations.get(dialog)?.cancel()
  const animation = dialog.animate(
    [{ transform: `translateY(${window.innerHeight}px)` }, { transform: 'translateY(0)' }],
    { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  )
  animations.set(dialog, animation)
}

// Slides the dialog down off-screen; the caller unmounts or closes it in onFinish.
// Returns false when the dialog is already closing so callers can ignore repeat requests.
export function slideDialogOut(dialog: HTMLElement, onFinish: () => void, duration = 220) {
  if (dialog.classList.contains('is-closing')) return false
  dialog.classList.add('is-closing')
  if (!canAnimate(dialog)) {
    onFinish()
    return true
  }
  const start = getComputedStyle(dialog).transform
  animations.get(dialog)?.cancel()
  const animation = dialog.animate(
    [{ transform: start === 'none' ? 'translateY(0)' : start }, { transform: `translateY(${window.innerHeight}px)` }],
    { duration, easing: 'ease-in', fill: 'forwards' },
  )
  animations.set(dialog, animation)
  animation.onfinish = onFinish
  return true
}

export function closeDialogElement(dialog: HTMLDialogElement | null | undefined) {
  if (!dialog?.open) return
  if (typeof dialog.close === 'function') dialog.close()
  else dialog.removeAttribute('open')
}
