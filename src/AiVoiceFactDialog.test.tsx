import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AiVoiceFactDialog from './AiVoiceFactDialog'
import { pickBibleFact } from './bibleFacts'

const data = {
  facts: [{ id: 'F1', fact: 'A fact.', references: ['Psalm 119'] }],
  highlights: [{ id: 'H1', highlight: 'A highlight.', references: ['John 1:1', 'John 1:14', 'John 3:16'] }],
}

describe('pickBibleFact', () => {
  it('picks across facts and highlights', () => {
    expect(pickBibleFact(data, () => 0)).toEqual({ id: 'F1', text: 'A fact.', reference: 'Psalm 119' })
    expect(pickBibleFact(data, () => 0.99)).toEqual({ id: 'H1', text: 'A highlight.', reference: 'John 1:1 · John 1:14' })
  })

  it('returns null for unusable data', () => {
    expect(pickBibleFact(null)).toBeNull()
    expect(pickBibleFact({ facts: [{ id: 'x' }] })).toBeNull()
  })
})

describe('AiVoiceFactDialog', () => {
  const fact = { id: 'F1', text: 'Psalm 119 is the longest chapter.', reference: 'Psalm 119' }

  it('shows the fact and runs setup only from the setup button', () => {
    const onSetup = vi.fn()
    const onDismiss = vi.fn()
    render(<AiVoiceFactDialog fact={fact} onSetup={onSetup} onDismiss={onDismiss} />)
    expect(screen.getByText(fact.text)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Set up AI Voice/ }))
    expect(onSetup).toHaveBeenCalledOnce()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it.each(['Not now', 'Continue to VerseAbide', 'Close'])('dismisses with %s', (name) => {
    const onSetup = vi.fn()
    const onDismiss = vi.fn()
    render(<AiVoiceFactDialog fact={fact} onSetup={onSetup} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name }))
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(onSetup).not.toHaveBeenCalled()
  })
})
