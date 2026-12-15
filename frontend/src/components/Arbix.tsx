import './Arbix.css'

// Блок «Сканер Arbix» на главной: слева название, описание и «Открыть», справа компактный
// скриншот спредов (PNG без фона, тень рисуется CSS-ом по контуру картинки).
export default function Arbix({ onClick }: { onClick?: () => void }) {
  return (
    <button className="arbix card" onClick={onClick}>
      <div className="arbix-info">
        <img className="arbix-logo" src="/arbix-logo.png" alt="Arbix" />
        <div className="arbix-sub">Платформа для системной прибыли на разнице цен без ручной работы</div>
        <span className="arbix-cta">Открыть <span className="arbix-cta-arrow">›</span></span>
      </div>
      <div className="arbix-shot">
        <img src="/arbix-dashboard.webp" alt="Сканер Arbix: спреды" />
      </div>
    </button>
  )
}
