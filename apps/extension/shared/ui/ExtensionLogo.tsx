/** OS 테마(prefers-color-scheme)에 맞춰 FocusOn 로고를 한 번만 불러온다. */
export function ExtensionLogo() {
  return (
    <picture className="p-logo">
      <source media="(prefers-color-scheme: dark)" srcSet="/design/focuson-logo-dark.webp" />
      <img src="/design/focuson-logo.webp" alt="FocusOn" width={88} height={29} />
    </picture>
  )
}
