type AsyncFn = (...args: never[]) => Promise<unknown>

function isMissingEndpoint(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message === 'API Error: 404' ||
    /404 Not Found/i.test(message) ||
    /Failed to fetch|NetworkError|network error/i.test(message)
  )
}

export function withDemoFallback<T extends object>(api: T, demo: T): T {
  return new Proxy(api, {
    get(target, property, receiver) {
      const apiValue = Reflect.get(target, property, receiver)
      const demoValue = Reflect.get(demo, property, demo)
      if (typeof apiValue !== 'function' || typeof demoValue !== 'function') {
        return apiValue
      }
      return async (...args: unknown[]) => {
        try {
          return await (apiValue as AsyncFn).apply(target, args as never[])
        } catch (error) {
          if (!isMissingEndpoint(error)) throw error
          return await (demoValue as AsyncFn).apply(demo, args as never[])
        }
      }
    },
  }) as T
}
