type EsvRequest = { method?: string; url?: string }
type EsvResponse = {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body: string): void
}

export function createEsvHandler(
  getKey: () => string | undefined,
): (request: EsvRequest, response: EsvResponse) => Promise<void>
