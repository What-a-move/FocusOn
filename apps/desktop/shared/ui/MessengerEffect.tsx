/** 학습용 메신저 칩 아래 한 줄: 지금 고른 메신저의 시간이 어떻게 세지는지. 4개 이상이면 이름 대신 개수로 줄인다. */
export function MessengerEffect({ labels }: { labels: string[] }) {
  return <p className="fo-messenger-effect" aria-live="polite">
    {labels.length
      ? <><b>{labels.length > 3 ? `고른 메신저 ${labels.length}개` : labels.join(' · ')}</b>에서 쓴 시간은 딴짓에서 빼요</>
      : '메신저에서 쓴 시간은 딴짓으로 세요'}
  </p>
}
