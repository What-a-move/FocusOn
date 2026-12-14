import type { Metadata } from 'next'
import './globals.css'
import '../shared/styles/update-modal.css'
import { SessionPresetCleanup } from '../shared/ui/SessionPresetCleanup'
import { UpdateModal } from '../shared/ui/UpdateModal'

export const metadata: Metadata = {
  title: 'FocusOn',
  description: 'FocusOn macOS 학습 세션 앱',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ko">
      <body>
        {children}
        <UpdateModal />
        <SessionPresetCleanup />
      </body>
    </html>
  )
}
