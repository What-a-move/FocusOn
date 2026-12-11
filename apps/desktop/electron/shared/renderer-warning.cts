export const RENDERER_WARNING_CHANNEL = 'desktop:renderer:warn'

const CODES = [
  'EXTENSION_PATH_COPY_FAILED',
  'SESSION_PRESET_ACCESS_FAILED',
  'SERVICE_GUIDE_ACCESS_FAILED',
  'SESSION_REPORT_STORAGE_FAILED',
] as const

export type RendererWarningCode = typeof CODES[number]

export function isRendererWarningCode(value: unknown): value is RendererWarningCode {
  return CODES.some((code) => code === value)
}
