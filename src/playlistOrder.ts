export function moveInOrder(ids: string[], id: string, targetIndex: number) {
  const next = ids.filter((item) => item !== id)
  next.splice(targetIndex, 0, id)
  return next
}
