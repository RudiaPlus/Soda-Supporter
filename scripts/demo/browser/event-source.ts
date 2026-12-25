/** EventSource の代わり。ブラウザの中のサーバーの返事を読み、画面が使う分（addEventListener と close）だけ持つ */
export function eventSourceOver(call: (path: string) => Promise<Response>) {
  return class extends EventTarget {
    #reader: ReadableStreamDefaultReader<string> | undefined
    #closed = false

    constructor(path: string) {
      super()
      void this.#read(path)
    }

    async #read(path: string) {
      const { body } = await call(path)
      if (!body) return
      if (this.#closed) return void body.cancel()
      this.#reader = body
        .pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)
        .getReader()
      let rest = ''
      for (;;) {
        const { value, done } = await this.#reader.read()
        if (done) return
        const blocks = (rest + value).split('\n\n')
        rest = blocks.pop() ?? ''
        for (const block of blocks) {
          const field = (name: string) => block.match(new RegExp(`^${name}: ?(.*)$`, 'm'))?.[1]
          const data = field('data') ?? ''
          this.dispatchEvent(new MessageEvent(field('event') ?? 'message', { data }))
        }
      }
    }

    close() {
      this.#closed = true
      void this.#reader?.cancel()
    }
  }
}
