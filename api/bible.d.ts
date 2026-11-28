type BibleApiRequest = {
  method?: string
  url?: string
}

type BibleApiResponse = {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body: string): void
}

export function createBibleHandler(
  getApiKey: () => string | undefined,
  missingKeyMessage?: string,
): (request: BibleApiRequest, response: BibleApiResponse) => Promise<void>
