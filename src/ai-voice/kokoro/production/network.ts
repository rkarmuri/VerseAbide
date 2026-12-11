export function disableNetwork(): void {
  const targets: { object: object; name: string; descriptor: PropertyDescriptor | undefined }[] = []
  const block = (object: object, name: string) => {
    targets.push({ object, name, descriptor: Object.getOwnPropertyDescriptor(object, name) })
    Object.defineProperty(object, name, {
      configurable: true,
      writable: true,
      value: function blockedNetwork() { throw new Error('Network access is disabled during Kokoro inference.') },
    })
  }
  try {
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']) {
      block(globalThis, name)
    }
    if ('sendBeacon' in navigator) block(navigator, 'sendBeacon')
  } catch (error) {
    for (const { object, name, descriptor } of targets.reverse()) {
      if (descriptor) Object.defineProperty(object, name, descriptor)
      else Reflect.deleteProperty(object, name)
    }
    throw error
  }
}
