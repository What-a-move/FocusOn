export class DemoPokiTimer {
  private timer: ReturnType<typeof setTimeout> | undefined
  private runningSessionId: string | null = null

  constructor(private readonly show: (sessionId: string) => void) {}

  update(runningSessionId: string | null, isNewActiveSession: boolean): void {
    if (this.runningSessionId === runningSessionId) return
    this.cancel()
    this.runningSessionId = runningSessionId
    if (!runningSessionId || !isNewActiveSession) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.show(runningSessionId)
    }, 10_000)
  }

  cancel(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
